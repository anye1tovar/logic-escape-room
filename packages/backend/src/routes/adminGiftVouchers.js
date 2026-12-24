const express = require('express');
const db = require('../db/initDb');
const router = express.Router();

const voucherQuery = `SELECT v.*, a.name AS account_name,
  (v.amount - COALESCE((SELECT SUM(p.amount) FROM visit_payments p
    WHERE p.gift_voucher_id = v.id AND p.status = 'CONFIRMED'), 0))::INTEGER AS balance
  FROM gift_vouchers v JOIN financial_accounts a ON a.id = v.financial_account_id`;

router.get('/', async (req, res) => {
  try {
    const result = await db.query(`${voucherQuery} ORDER BY v.sold_at DESC, v.id DESC`);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/lookup', async (req, res) => {
  try {
    const code = String(req.query.code || '').trim();
    if (!code) return res.status(400).json({ error: 'Ingresa el código del bono' });
    const result = await db.query(`${voucherQuery} WHERE lower(trim(v.code)) = lower($1)`, [code]);
    const voucher = result.rows[0];
    if (!voucher || voucher.status !== 'ACTIVE' || voucher.balance <= 0)
      return res.status(404).json({ error: 'Bono no encontrado o sin saldo disponible' });
    res.json({
      id: voucher.id,
      code: voucher.code,
      amount: voucher.amount,
      balance: voucher.balance,
      buyer_name: voucher.buyer_name,
      buyer_contact: voucher.buyer_contact,
      notes: voucher.notes,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/history', async (req, res) => {
  try {
    const result = await db.query(`SELECT p.id, p.visit_account_id, p.amount, p.paid_at, p.status, p.void_reason
      FROM visit_payments p WHERE p.gift_voucher_id = $1 ORDER BY p.paid_at DESC, p.id DESC`, [req.params.id]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', async (req, res) => {
  const code = String(req.body.code || '').trim();
  const amount = Number(req.body.amount);
  const accountId = Number(req.body.financialAccountId);
  const soldAt = Number(req.body.soldAt || Date.now());
  if (!code || code.length > 100 || !Number.isSafeInteger(amount) || amount <= 0 || amount > 2147483647 ||
      !Number.isSafeInteger(accountId) || accountId <= 0 || !Number.isSafeInteger(soldAt) || soldAt <= 0)
    return res.status(400).json({ error: 'Código, valor, fecha y cuenta válidos son obligatorios' });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const account = await client.query('SELECT id FROM financial_accounts WHERE id = $1 AND active = TRUE AND available_for_customer_payments = TRUE FOR UPDATE', [accountId]);
    if (!account.rows.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Cuenta financiera no disponible' }); }
    const now = Date.now();
    const userId = Number(req.user?.id ?? req.user?.sub) || null;
    const result = await client.query(`INSERT INTO gift_vouchers
      (code, amount, buyer_name, buyer_contact, notes, sold_at, created_at, created_by, financial_account_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [code, amount, String(req.body.buyerName || '').trim() || null, String(req.body.buyerContact || '').trim() || null,
        String(req.body.notes || '').trim() || null, soldAt, now, userId, accountId]);
    const voucher = result.rows[0];
    const movement = await client.query(`INSERT INTO financial_movements
      (financial_account_id, type, amount, occurred_at, description, source_type, source_id, created_by, created_at, status)
      VALUES ($1,'INCOME',$2,$3,$4,'GIFT_VOUCHER',$5,$6,$7,'ACTIVE') RETURNING id`,
      [accountId, amount, soldAt, `Venta bono ${code}`, String(voucher.id), userId, now]);
    await client.query('UPDATE gift_vouchers SET financial_movement_id = $1 WHERE id = $2', [movement.rows[0].id, voucher.id]);
    await client.query('COMMIT');
    res.status(201).json(voucher);
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.code === '23505' ? 409 : 500).json({ error: err.code === '23505' ? 'Ya existe un bono con ese código' : err.message });
  } finally { client.release(); }
});

router.post('/:id/void', async (req, res) => {
  if (String(req.user?.role || '').toLowerCase() !== 'admin') return res.status(403).json({ error: 'Solo un administrador puede anular una venta' });
  const reason = String(req.body.reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'El motivo es obligatorio' });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('SELECT * FROM gift_vouchers WHERE id = $1 FOR UPDATE', [req.params.id]);
    const voucher = result.rows[0];
    if (!voucher || voucher.status !== 'ACTIVE') { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Bono activo no encontrado' }); }
    const uses = await client.query("SELECT 1 FROM visit_payments WHERE gift_voucher_id = $1 AND status = 'CONFIRMED' LIMIT 1", [voucher.id]);
    if (uses.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Anula primero las redenciones activas del bono' }); }
    await client.query("UPDATE gift_vouchers SET status = 'VOIDED', voided_at = $1, voided_by = $2, void_reason = $3 WHERE id = $4", [Date.now(), Number(req.user?.id ?? req.user?.sub) || null, reason, voucher.id]);
    await client.query("UPDATE financial_movements SET status = 'VOIDED', description = COALESCE(description, '') || $1 WHERE id = $2", [` | Anulado: ${reason}`, voucher.financial_movement_id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) { await client.query('ROLLBACK'); res.status(500).json({ error: err.message }); }
  finally { client.release(); }
});

module.exports = router;
