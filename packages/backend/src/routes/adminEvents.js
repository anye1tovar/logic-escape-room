const express = require('express');
const db = require('../db/initDb');
const { lockEvent, balance } = require('../services/eventBalance');

const router = express.Router();
const fail = (res, error) => res.status(error.status || 500).json({ error: error.message });
const invalid = (message) => { const e = new Error(message); e.status = 400; return e; };
const id = (value) => { const n = Number(value); if (!Number.isSafeInteger(n) || n <= 0) throw invalid('Identificador inválido'); return n; };
const amount = (value) => { const n = Number(value); if (!Number.isSafeInteger(n) || n <= 0 || n > 2147483647) throw invalid('Valor inválido'); return n; };

router.get('/', async (req, res) => {
  try {
    const result = await db.query(`SELECT e.*,
      COALESCE((SELECT SUM(amount) FROM event_incomes WHERE event_id=e.id AND status='ACTIVE'),0) AS received,
      COALESCE((SELECT SUM(amount) FROM visit_payments WHERE event_id=e.id AND status='CONFIRMED'),0) AS consumed,
      COALESCE((SELECT SUM(total_amount) FROM expenses WHERE event_id=e.id AND status='ACTIVE'),0) AS spent
      FROM cultural_events e WHERE ($1::boolean = FALSE OR e.active = TRUE) ORDER BY e.event_date DESC, e.id DESC`, [req.query.active === 'true']);
    res.json(result.rows.map(r => ({ ...r, balance: Number(r.received) - Number(r.consumed) - Number(r.spent) })));
  } catch (e) { fail(res, e); }
});
router.post('/', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim(), date = String(req.body.eventDate || '').trim();
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid('Nombre y fecha son obligatorios');
    const result = await db.query('INSERT INTO cultural_events (name,event_date,notes,created_at,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *', [name,date,String(req.body.notes || '').trim() || null,Date.now(),Number(req.user?.sub) || null]);
    res.status(201).json(result.rows[0]);
  } catch(e) { fail(res,e); }
});
router.get('/:id', async (req, res) => {
  try {
    const eventId = id(req.params.id);
    const event = (await db.query('SELECT * FROM cultural_events WHERE id=$1', [eventId])).rows[0];
    if (!event) return res.status(404).json({error:'Evento no encontrado'});
    const [settlement, incomes, payments, expenses] = await Promise.all([
      balance(db, eventId),
      db.query('SELECT i.*, a.name AS account_name FROM event_incomes i JOIN financial_accounts a ON a.id=i.financial_account_id WHERE i.event_id=$1 ORDER BY i.occurred_at DESC,i.id DESC',[eventId]),
      db.query(`SELECT p.*, v.display_name,
        COALESCE((SELECT json_agg(json_build_object('name', COALESCE(i.product_name_snapshot, 'Saldo de visita'), 'amount', a.amount)) FROM payment_allocations a LEFT JOIN order_items i ON i.id=a.order_item_id WHERE a.payment_id=p.id), '[]'::json) AS items
        FROM visit_payments p JOIN visit_accounts v ON v.id=p.visit_account_id WHERE p.event_id=$1 ORDER BY p.paid_at DESC,p.id DESC`,[eventId]),
      db.query(`SELECT e.*, COALESCE((SELECT json_agg(json_build_object('name', f.name, 'amount', a.amount)) FROM expense_funding_allocations a LEFT JOIN financial_accounts f ON f.id=a.financial_account_id WHERE a.expense_id=e.id), '[]'::json) AS accounts FROM expenses e WHERE e.event_id=$1 ORDER BY e.occurred_at DESC,e.id DESC`,[eventId])
    ]);
    res.json({event,settlement,incomes:incomes.rows,payments:payments.rows,expenses:expenses.rows});
  } catch(e) { fail(res,e); }
});
router.patch('/:id', async (req,res) => {
  const client = await db.pool.connect();
  try {
    if (typeof req.body.active !== 'boolean') throw invalid('Estado inválido');
    await client.query('BEGIN');
    const event = await lockEvent(client,id(req.params.id));
    const settlement = await balance(client,event.id);
    if (!req.body.active && settlement.balance !== 0 && !String(req.body.reason || '').trim()) throw invalid('Indica el motivo para cerrar un evento con saldo pendiente');
    const result = await client.query('UPDATE cultural_events SET active=$1 WHERE id=$2 RETURNING *',[req.body.active,event.id]);
    await client.query("INSERT INTO audit_events (entity_type,entity_id,action,metadata,created_by,created_at) VALUES ('EVENT',$1,$2,$3,$4,$5)",[String(event.id),req.body.active?'REOPEN':'CLOSE',JSON.stringify({reason:req.body.reason || null,balance:settlement.balance}),Number(req.user?.sub) || null,Date.now()]);
    await client.query('COMMIT'); res.json(result.rows[0]);
  } catch(e) { await client.query('ROLLBACK'); fail(res,e); } finally { client.release(); }
});
router.post('/:id/incomes', async (req,res) => {
  const client = await db.pool.connect();
  try {
    const eventId=id(req.params.id), accountId=id(req.body.financialAccountId), value=amount(req.body.amount), concept=String(req.body.concept || '').trim(), date=Number(req.body.occurredAt);
    if (!concept || !Number.isSafeInteger(date) || date<=0) throw invalid('Fecha y concepto son obligatorios');
    await client.query('BEGIN');
    const event=await lockEvent(client,eventId);
    if (!event.active) { const e=new Error('El evento está cerrado'); e.status=409; throw e; }
    const account=(await client.query('SELECT id FROM financial_accounts WHERE id=$1 AND active=TRUE FOR UPDATE',[accountId])).rows[0];
    if (!account) throw invalid('Cuenta financiera inactiva o inexistente');
    const now=Date.now(), user=Number(req.user?.sub) || null;
    const movement=await client.query("INSERT INTO financial_movements (financial_account_id,type,amount,occurred_at,description,source_type,created_by,created_at,status) VALUES ($1,'INCOME',$2,$3,$4,'EVENT_INCOME',$5,$6,'ACTIVE') RETURNING id",[accountId,value,date,concept,user,now]);
    const income=await client.query("INSERT INTO event_incomes (event_id,financial_account_id,financial_movement_id,amount,occurred_at,concept,created_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",[eventId,accountId,movement.rows[0].id,value,date,concept,now,user]);
    await client.query('UPDATE financial_movements SET source_id=$1 WHERE id=$2',[String(income.rows[0].id),movement.rows[0].id]);
    await client.query('COMMIT'); res.status(201).json(income.rows[0]);
  } catch(e) { await client.query('ROLLBACK'); fail(res,e); } finally { client.release(); }
});
router.post('/:id/incomes/:incomeId/void', async (req,res) => {
  const client=await db.pool.connect();
  try {
    const eventId=id(req.params.id), incomeId=id(req.params.incomeId), reason=String(req.body.reason || '').trim();
    if (!reason) throw invalid('El motivo es obligatorio');
    await client.query('BEGIN'); await lockEvent(client,eventId);
    const income=(await client.query("SELECT * FROM event_incomes WHERE id=$1 AND event_id=$2 AND status='ACTIVE' FOR UPDATE",[incomeId,eventId])).rows[0];
    if (!income) throw invalid('Ingreso inexistente o anulado');
    const s=await balance(client,eventId); if (s.balance < income.amount) { const e=new Error('No se puede anular: el saldo del evento quedaría negativo'); e.status=409; throw e; }
    await client.query("UPDATE event_incomes SET status='VOIDED',voided_at=$1,voided_by=$2,void_reason=$3 WHERE id=$4",[Date.now(),Number(req.user?.sub) || null,reason,incomeId]);
    await client.query("UPDATE financial_movements SET status='VOIDED' WHERE id=$1",[income.financial_movement_id]);
    await client.query('COMMIT'); res.json({ok:true});
  } catch(e) { await client.query('ROLLBACK'); fail(res,e); } finally { client.release(); }
});
module.exports = router;
