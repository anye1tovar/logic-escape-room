import { useEffect, useState } from 'react';
import { Alert, Button, Chip, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { adminRequest } from '../../../api/adminClient';
import '../adminCrud.scss';
import './AdminEvents.scss';

type EventRow = { id: number; name: string; event_date: string; active: boolean; balance: number };
type Account = { id: number; name: string; active: boolean };
type Detail = {
  event: EventRow; settlement: { received: number; consumed: number; spent: number; balance: number };
  incomes: { id: number; concept: string; account_name: string; occurred_at: number; amount: number; status: string }[];
  payments: { id: number; visit_account_id: number; display_name: string; amount: number; status: string; items: {name: string; amount: number}[] }[];
  expenses: { id: number; description: string; total_amount: number; status: string; category: string; accounts: {name:string;amount:number}[] }[];
};
const currency = (n: number | string) => `$${Number(n).toLocaleString('es-CO')}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

function ResultsTable({ columns, children, empty }: { columns: string[]; children: ReactNode; empty: boolean }) {
  return <TableContainer sx={{ overflowX: 'auto' }}><Table className="admin-crud__table admin-crud__table--comfortable" size="small">
    <TableHead><TableRow>{columns.map(column => <TableCell key={column}>{column}</TableCell>)}</TableRow></TableHead>
    <TableBody>{empty ? <TableRow><TableCell colSpan={columns.length} className="admin-crud__muted">No hay registros para mostrar.</TableCell></TableRow> : children}</TableBody>
  </Table></TableContainer>;
}

export default function AdminEvents() {
  const [events,setEvents] = useState<EventRow[]>([]), [accounts,setAccounts] = useState<Account[]>([]);
  const [detail,setDetail] = useState<Detail | null>(null), [error,setError] = useState('');
  const [name,setName] = useState(''), [eventDate,setEventDate] = useState(today()), [notes,setNotes] = useState('');
  const [account,setAccount] = useState(''), [incomeDate,setIncomeDate] = useState(today()), [value,setValue] = useState(''), [concept,setConcept] = useState('');
  const [busy,setBusy] = useState(false);
  async function load(selected?: number) {
    const [eventRows,accountRows] = await Promise.all([adminRequest<EventRow[]>('/api/admin/events'),adminRequest<Account[]>('/api/admin/financial-accounts/operation-accounts')]);
    setEvents(eventRows); setAccounts(accountRows.filter(a => a.active));
    if (selected) setDetail(await adminRequest<Detail>(`/api/admin/events/${selected}`));
  }
  useEffect(() => { void load().catch(() => setError('No se pudieron cargar los eventos.')); }, []);
  async function perform(action: () => Promise<void>) { setBusy(true); setError(''); try { await action(); } catch(e) { setError(e instanceof Error ? e.message : 'No se pudo completar la operación'); } finally { setBusy(false); } }
  return <div className="admin-crud">
    <header className="admin-crud__header"><div><Typography component="h1" className="admin-crud__title">Eventos</Typography><Typography className="admin-crud__subtitle">Administra los eventos y consulta su liquidación.</Typography></div></header>
    {error && <Alert severity="error">{error}</Alert>}
    <Paper className="admin-crud__panel admin-crud__panel--accent"><div className="admin-crud__panel-inner admin-crud__grid"><Typography component="h2" className="admin-crud__section-title">Crear evento</Typography><div className="admin-crud__row">
      <TextField size="small" fullWidth label="Nombre" value={name} onChange={e => setName(e.target.value)} />
      <TextField size="small" fullWidth label="Fecha" type="date" value={eventDate} onChange={e => setEventDate(e.target.value)} InputLabelProps={{shrink:true}} />
      </div>
      <TextField size="small" fullWidth label="Observaciones" value={notes} onChange={e => setNotes(e.target.value)} />
      <div className="admin-crud__actions"><Button variant="contained" disabled={busy || !name.trim() || !eventDate} onClick={() => void perform(async () => { const created=await adminRequest<EventRow>('/api/admin/events',{method:'POST',body:{name,eventDate,notes}}); setName(''); setNotes(''); await load(created.id); })}>Crear evento</Button></div>
    </div></Paper>
    <Paper className="admin-crud__panel">
      <div className="admin-crud__panel-inner admin-crud__section-header"><Typography component="h2" className="admin-crud__section-title">Eventos registrados</Typography><Chip size="small" label={`${events.length} eventos`} /></div>
      <ResultsTable columns={['Evento', 'Fecha', 'Estado', 'Saldo', 'Acciones']} empty={events.length === 0}>
        {events.map(event => <TableRow key={event.id} hover selected={detail?.event.id === event.id}>
          <TableCell>{event.name}</TableCell><TableCell>{event.event_date}</TableCell><TableCell>{event.active ? 'Activo' : 'Cerrado'}</TableCell><TableCell>{currency(event.balance)}</TableCell>
          <TableCell><Button size="small" variant="outlined" disabled={busy} onClick={() => void perform(async () => { setDetail(await adminRequest<Detail>(`/api/admin/events/${event.id}`)); })}>Gestionar</Button></TableCell>
        </TableRow>)}
      </ResultsTable>
    </Paper>
    {detail && <Paper className="admin-crud__panel"><Stack spacing={2} className="admin-crud__panel-inner">
      <Typography component="h2" className="admin-crud__section-title">{detail.event.name}</Typography>
      <div className="event-summary" aria-label="Resumen financiero">
        <div className="event-summary__card event-summary__card--income"><Typography className="event-summary__label">Ingresos</Typography><Typography className="event-summary__value">{currency(detail.settlement.received)}</Typography></div>
        <div className="event-summary__card event-summary__card--cost"><Typography className="event-summary__label">Consumos de Logic</Typography><Typography className="event-summary__value">{currency(detail.settlement.consumed)}</Typography></div>
        <div className="event-summary__card event-summary__card--expense"><Typography className="event-summary__label">Egresos</Typography><Typography className="event-summary__value">{currency(detail.settlement.spent)}</Typography></div>
        <div className={`event-summary__card ${detail.settlement.balance < 0 ? 'event-summary__card--expense' : 'event-summary__card--balance'}`}><Typography className="event-summary__label">Saldo</Typography><Typography className="event-summary__value">{currency(detail.settlement.balance)}</Typography></div>
      </div>
      <div className="admin-crud__actions"><Button variant="outlined" disabled={busy} onClick={() => void perform(async () => { let reason=''; if (detail.event.active && detail.settlement.balance !== 0) { const answer=window.prompt(`El evento tiene un saldo de ${currency(detail.settlement.balance)}. Indica el motivo del cierre:`); if (!answer?.trim()) return; reason=answer; } await adminRequest(`/api/admin/events/${detail.event.id}`,{method:'PATCH',body:{active:!detail.event.active,reason}}); await load(detail.event.id); })}>{detail.event.active ? 'Cerrar evento' : 'Reabrir evento'}</Button></div>
      {detail.event.active && <div className="admin-crud__grid admin-crud__subsection">
        <Typography component="h3" className="admin-crud__section-title">Registrar inscripción o ingreso</Typography>
        <div className="admin-crud__row"><TextField size="small" fullWidth select label="Cuenta receptora" value={account} onChange={e => setAccount(e.target.value)}>{accounts.map(a => <MenuItem key={a.id} value={String(a.id)}>{a.name}</MenuItem>)}</TextField><TextField size="small" fullWidth label="Fecha" type="date" value={incomeDate} onChange={e => setIncomeDate(e.target.value)} InputLabelProps={{shrink:true}} /></div>
        <div className="admin-crud__row"><TextField size="small" fullWidth label="Valor" type="number" value={value} onChange={e => setValue(e.target.value)} /><TextField size="small" fullWidth label="Concepto o referencia" value={concept} onChange={e => setConcept(e.target.value)} /></div>
        <div className="admin-crud__actions"><Button variant="contained" disabled={busy || !account || !incomeDate || !concept.trim() || Number(value)<=0} onClick={() => void perform(async () => { await adminRequest(`/api/admin/events/${detail.event.id}/incomes`,{method:'POST',body:{financialAccountId:Number(account),amount:Number(value),occurredAt:new Date(`${incomeDate}T12:00:00`).getTime(),concept}}); setValue(''); setConcept(''); await load(detail.event.id); })}>Registrar ingreso</Button></div>
      </div>}
      <Typography component="h3" className="admin-crud__section-title">Ingresos individuales</Typography>
      <ResultsTable columns={['Fecha', 'Cuenta', 'Concepto', 'Valor', 'Estado', 'Acciones']} empty={detail.incomes.length === 0}>{detail.incomes.map(i => <TableRow key={i.id} hover><TableCell>{new Date(Number(i.occurred_at)).toLocaleDateString('es-CO')}</TableCell><TableCell>{i.account_name}</TableCell><TableCell>{i.concept}</TableCell><TableCell>{currency(i.amount)}</TableCell><TableCell>{i.status === 'ACTIVE' ? 'Activo' : 'Anulado'}</TableCell><TableCell>{i.status === 'ACTIVE' && <Button size="small" variant="outlined" disabled={busy} onClick={() => void perform(async () => { const reason=window.prompt('Motivo de anulación:'); if (!reason?.trim()) return; await adminRequest(`/api/admin/events/${detail.event.id}/incomes/${i.id}/void`,{method:'POST',body:{reason}}); await load(detail.event.id); })}>Anular</Button>}</TableCell></TableRow>)}</ResultsTable>
      <Typography component="h3" className="admin-crud__section-title">Consumos de Logic</Typography>
      <ResultsTable columns={['Cuenta', 'Nombre', 'Valor', 'Estado', 'Detalle']} empty={detail.payments.length === 0}>{detail.payments.map(p => <TableRow key={p.id} hover><TableCell>#{p.visit_account_id}</TableCell><TableCell>{p.display_name}</TableCell><TableCell>{currency(p.amount)}</TableCell><TableCell>{p.status === 'CONFIRMED' ? 'Confirmado' : 'Anulado'}</TableCell><TableCell>{p.items.map(i => `${i.name}: ${currency(i.amount)}`).join(', ')}</TableCell></TableRow>)}</ResultsTable>
      <Typography component="h3" className="admin-crud__section-title">Egresos</Typography>
      <ResultsTable columns={['Descripción', 'Valor', 'Tipo', 'Estado', 'Cuentas']} empty={detail.expenses.length === 0}>{detail.expenses.map(e => <TableRow key={e.id} hover><TableCell>{e.description}</TableCell><TableCell>{currency(e.total_amount)}</TableCell><TableCell>{e.category === 'EVENT_SETTLEMENT' ? 'Pago a organizador' : 'Gasto'}</TableCell><TableCell>{e.status === 'ACTIVE' ? 'Activo' : 'Anulado'}</TableCell><TableCell>{e.accounts.map(a => `${a.name}: ${currency(a.amount)}`).join(', ')}</TableCell></TableRow>)}</ResultsTable>
    </Stack></Paper>}
  </div>;
}
