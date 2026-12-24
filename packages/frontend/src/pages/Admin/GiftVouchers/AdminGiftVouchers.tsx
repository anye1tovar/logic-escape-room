import { useCallback, useEffect, useState } from "react";
import { Alert, Button, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from "@mui/material";
import { adminRequest } from "../../../api/adminClient";
import "../adminCrud.scss";

type Voucher = { id: number; code: string; amount: number; balance: number; status: string; buyer_name: string | null; buyer_contact: string | null; sold_at: number; account_name: string; notes: string | null; void_reason: string | null };
type Account = { id: number; name: string };
type Use = { id: number; visit_account_id: number; amount: number; paid_at: number; status: string; void_reason: string | null };
const money = (value: number) => `$${Number(value).toLocaleString("es-CO")}`;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export default function AdminGiftVouchers() {
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(today);
  const [buyer, setBuyer] = useState("");
  const [contact, setContact] = useState("");
  const [notes, setNotes] = useState("");
  const [history, setHistory] = useState<{ code: string; items: Use[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try {
      const [rows, destinations] = await Promise.all([
        adminRequest<Voucher[]>("/api/admin/gift-vouchers"),
        adminRequest<Account[]>("/api/admin/visit-accounts/payment-accounts"),
      ]);
      setVouchers(rows); setAccounts(destinations);
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudieron cargar los bonos"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setBusy(true); setError(""); setMessage("");
    try {
      await adminRequest("/api/admin/gift-vouchers", { method: "POST", body: {
        code, amount: Number(amount), financialAccountId: Number(accountId),
        soldAt: new Date(`${date}T12:00:00-05:00`).getTime(), buyerName: buyer, buyerContact: contact, notes,
      } });
      setCode(""); setAmount(""); setBuyer(""); setContact(""); setNotes("");
      setMessage("Bono registrado correctamente."); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo registrar el bono"); }
    finally { setBusy(false); }
  }
  async function showHistory(voucher: Voucher) {
    try {
      const items = await adminRequest<Use[]>(`/api/admin/gift-vouchers/${voucher.id}/history`);
      setHistory({ code: voucher.code, items });
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo cargar el historial"); }
  }
  async function voidVoucher(voucher: Voucher) {
    const reason = window.prompt(`Motivo para anular el bono ${voucher.code}`);
    if (!reason?.trim()) return;
    setBusy(true); setError("");
    try {
      await adminRequest(`/api/admin/gift-vouchers/${voucher.id}/void`, { method: "POST", body: { reason } });
      setMessage("Venta del bono anulada."); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo anular el bono"); }
    finally { setBusy(false); }
  }
  const active = vouchers.filter(v => v.status === "ACTIVE");
  return <div className="admin-crud">
    <Typography variant="h4" component="h1">Bonos de regalo</Typography>
    <Paper sx={{ p: 2, mt: 2 }}><Stack spacing={2}>
      <Typography variant="h6">Registrar venta de bono</Typography>
      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
        <TextField label="Código del bono" value={code} onChange={e => setCode(e.target.value)} required fullWidth />
        <TextField label="Valor" type="number" value={amount} onChange={e => setAmount(e.target.value)} inputProps={{ min: 1, step: 1 }} required fullWidth />
        <TextField select label="Cuenta de destino" value={accountId} onChange={e => setAccountId(e.target.value)} required fullWidth>
          {accounts.map(a => <MenuItem key={a.id} value={String(a.id)}>{a.name}</MenuItem>)}
        </TextField>
        <TextField label="Fecha de venta" type="date" value={date} onChange={e => setDate(e.target.value)} InputLabelProps={{ shrink: true }} required fullWidth />
      </Stack>
      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
        <TextField label="Nombre del comprador (opcional)" value={buyer} onChange={e => setBuyer(e.target.value)} fullWidth />
        <TextField label="Teléfono o usuario de WhatsApp (opcional)" value={contact} onChange={e => setContact(e.target.value)} fullWidth />
        <TextField label="Notas (opcional)" value={notes} onChange={e => setNotes(e.target.value)} fullWidth />
      </Stack>
      <Button variant="contained" onClick={() => void save()} disabled={busy || !code.trim() || !accountId || !date || !Number.isInteger(Number(amount)) || Number(amount) <= 0}>Registrar bono</Button>
      {error && <Alert severity="error">{error}</Alert>}{message && <Alert severity="success">{message}</Alert>}
    </Stack></Paper>
    <Typography sx={{ mt: 3 }}>Bonos activos vendidos: {money(active.reduce((sum, v) => sum + Number(v.amount), 0))} · Redimidos: {money(active.reduce((sum, v) => sum + Number(v.amount) - Number(v.balance), 0))} · Pendientes: {money(active.reduce((sum, v) => sum + Number(v.balance), 0))}</Typography>
    <TableContainer component={Paper} sx={{ mt: 2 }}><Table size="small"><TableHead><TableRow>
      <TableCell>Código</TableCell><TableCell>Comprador</TableCell><TableCell>Contacto</TableCell><TableCell>Venta</TableCell><TableCell>Cuenta</TableCell><TableCell>Valor</TableCell><TableCell>Saldo</TableCell><TableCell>Estado</TableCell><TableCell>Notas</TableCell><TableCell>Acciones</TableCell>
    </TableRow></TableHead><TableBody>{vouchers.map(v => <TableRow key={v.id}>
      <TableCell>{v.code}</TableCell><TableCell>{v.buyer_name || "—"}</TableCell><TableCell>{v.buyer_contact || "—"}</TableCell>
      <TableCell>{new Date(Number(v.sold_at)).toLocaleDateString("es-CO", { timeZone: "America/Bogota" })}</TableCell><TableCell>{v.account_name}</TableCell><TableCell>{money(v.amount)}</TableCell><TableCell>{v.status === "ACTIVE" ? money(v.balance) : "—"}</TableCell><TableCell>{v.status === "VOIDED" ? `Anulado: ${v.void_reason || ""}` : Number(v.balance) ? "Disponible" : "Redimido"}</TableCell><TableCell>{v.notes || "—"}</TableCell>
      <TableCell><Button onClick={() => void showHistory(v)}>Historial</Button>{v.status === "ACTIVE" && <Button color="error" disabled={busy} onClick={() => void voidVoucher(v)}>Anular</Button>}</TableCell>
    </TableRow>)}</TableBody></Table></TableContainer>
    {history && <Paper sx={{ p: 2, mt: 2 }}><Typography variant="h6">Redenciones de {history.code}</Typography>
      {history.items.length === 0 ? <Typography>Sin redenciones.</Typography> : history.items.map(item => <Typography key={item.id}>Cuenta #{item.visit_account_id} · {money(item.amount)} · {new Date(Number(item.paid_at)).toLocaleDateString("es-CO", { timeZone: "America/Bogota" })} · {item.status === "VOIDED" ? `Anulada: ${item.void_reason}` : "Confirmada"}</Typography>)}
      <Button onClick={() => setHistory(null)}>Cerrar historial</Button></Paper>}
  </div>;
}
