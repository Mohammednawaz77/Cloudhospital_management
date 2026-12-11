import React, { useEffect, useState } from 'react';
import { CreditCard, Download, Plus, RotateCcw } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';

interface Invoice {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  totalAmount: string;
  paidAmount: string;
  status: string;
  issuedAt: string;
  patient: { patientCode: string; firstName: string; lastName: string };
  payments: Array<{ id: string; receiptNumber: string; amount: string; paymentMethod: { name: string } }>;
}

export function BillingPage() {
  const { hospital, hasPermission } = useAuth();
  const { success } = useToast();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [methods, setMethods] = useState<Array<{ id: string; name: string }>>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ patientId: '', invoiceType: 'OPD', description: 'OPD Consultation Fee', quantity: '1', unitPrice: '500', discount: '0' });
  const [error, setError] = useState<string | null>(null);
  // Phase 5: money actions in a dialog (was window.prompt x4). Same API
  // payloads as before; pay still uses the first configured method.
  const [action, setAction] = useState<{ kind: 'pay' | 'refund' | 'void'; invoice: Invoice } | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const openAction = (kind: 'pay' | 'refund' | 'void', invoice: Invoice) => {
    setAction({ kind, invoice });
    setAmount(kind === 'pay' ? (Number(invoice.totalAmount) - Number(invoice.paidAmount)).toFixed(2) : '');
    setReason('');
    setActionError(null);
  };

  const loadAll = async () => {
    const [invs, pats, mths] = await Promise.all([
      apiFetch<Invoice[]>('/billing/invoices'),
      apiFetch<typeof patients>('/patients'),
      apiFetch<typeof methods>('/billing/payment-methods'),
    ]);
    setInvoices(invs);
    setPatients(pats);
    setMethods(mths);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({
          patientId: form.patientId,
          invoiceType: form.invoiceType,
          discount: Number(form.discount || 0),
          items: [{ description: form.description, itemType: form.invoiceType, quantity: Number(form.quantity || 1), unitPrice: Number(form.unitPrice) }],
        }),
      }, `billing-invoice:${form.patientId}:${form.invoiceType}:${form.description}:${form.quantity}:${form.unitPrice}:${form.discount}`);
      setShowCreate(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invoice');
    }
  };

  const submitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!action || busy) return;
    const inv = action.invoice;
    setBusy(true);
    setActionError(null);
    try {
      if (action.kind === 'pay') {
        const methodId = methods[0]?.id;
        if (!methodId) {
          setActionError('No payment method configured');
          return;
        }
        await apiFetch('/billing/payments', {
          method: 'POST',
          body: JSON.stringify({ invoiceId: inv.id, paymentMethodId: methodId, amount: Number(amount) }),
        }, `billing-pay:${inv.id}:${amount}:${methodId}`);
        success(`Payment recorded for ${inv.invoiceNumber}`);
      } else if (action.kind === 'refund') {
        await apiFetch('/billing/refunds', {
          method: 'POST',
          body: JSON.stringify({ invoiceId: inv.id, amount: Number(amount), reason: reason.trim() }),
        }, `billing-refund:${inv.id}:${amount}:${reason.trim()}`);
        success(`Refund recorded for ${inv.invoiceNumber}`);
      } else {
        await apiFetch(`/billing/invoices/${inv.id}/void`, {
          method: 'POST',
          body: JSON.stringify({ reason: reason.trim() }),
        }, `billing-void:${inv.id}:${reason.trim()}`);
        success(`${inv.invoiceNumber} voided`);
      }
      setAction(null);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const canSubmitAction =
    action?.kind === 'void'
      ? reason.trim().length > 0
      : Number(amount) > 0 && (action?.kind === 'pay' || reason.trim().length > 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Billing & Payments</h1>
          <p className="text-sm text-slate-500">Invoices, partial payments, refunds, and downloadable PDF receipts</p>
        </div>
        {hasPermission('billing:write') && (
          <Button onClick={() => setShowCreate((v) => !v)}>
            <Plus className="w-4 h-4" /> New Invoice
          </Button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <select required value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient *</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
          <select value={form.invoiceType} onChange={(e) => setForm({ ...form, invoiceType: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="OPD">OPD</option>
            <option value="IPD">IPD</option>
            <option value="LAB">LAB</option>
            <option value="PHARMACY">PHARMACY</option>
          </select>
          <input required placeholder="Service Description *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" min="1" step="1" placeholder="Qty *" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" min="0" placeholder="Amount *" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input type="number" min="0" step="0.01" placeholder="Discount" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold md:col-span-3 xl:col-span-6">Generate Invoice</button>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Invoice No</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Total / Paid / Balance</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions & PDFs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{inv.invoiceNumber}</td>
                <td className="px-4 py-3 font-medium">{inv.patient.firstName} {inv.patient.lastName}</td>
                <td className="px-4 py-3 text-xs">{inv.invoiceType}</td>
                <td className="px-4 py-3 tnum">
                  {hospital.currencySymbol}{inv.totalAmount} /{' '}
                  <span className="text-emerald-700 font-semibold">{hospital.currencySymbol}{inv.paidAmount}</span> /{' '}
                  <span className="text-amber-700 font-semibold">
                    {hospital.currencySymbol}{(Number(inv.totalAmount) - Number(inv.paidAmount)).toFixed(2)}
                  </span>
                </td>
                <td className="px-4 py-3"><StatusBadge status={inv.status} /></td>
                <td className="px-4 py-3 text-right space-x-1">
                  {inv.status !== 'PAID' && inv.status !== 'VOID' && hasPermission('billing:write') && (
                    <button onClick={() => openAction('pay', inv)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-xs font-medium">
                      <CreditCard className="w-3.5 h-3.5" /> Pay
                    </button>
                  )}
                  {Number(inv.paidAmount) > 0 && hasPermission('billing:refund') && (
                    <button onClick={() => openAction('refund', inv)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 text-xs font-medium">
                      <RotateCcw className="w-3.5 h-3.5" /> Refund
                    </button>
                  )}
                  {Number(inv.paidAmount) === 0 && inv.status !== 'VOID' && hasPermission('billing:refund') && (
                    <button onClick={() => openAction('void', inv)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium">
                      Void
                    </button>
                  )}
                  <a href={`/api/v1/billing/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium">
                    <Download className="w-3.5 h-3.5" /> Invoice
                  </a>
                  {inv.payments[0] && (
                    <a href={`/api/v1/billing/payments/${inv.payments[0].id}/receipt.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium">
                      <Download className="w-3.5 h-3.5" /> Receipt
                    </a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {action && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) setAction(null);
          }}
          title={
            action.kind === 'pay'
              ? 'Record payment'
              : action.kind === 'refund'
                ? 'Record refund'
                : `Void ${action.invoice.invoiceNumber}`
          }
          description={`${action.invoice.invoiceNumber} · ${action.invoice.patient.firstName} ${action.invoice.patient.lastName}`}
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setAction(null)} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="billing-action-form"
                variant={action.kind === 'void' ? 'danger' : 'primary'}
                loading={busy}
                disabled={!canSubmitAction}
              >
                {action.kind === 'pay' ? 'Record payment' : action.kind === 'refund' ? 'Record refund' : 'Void invoice'}
              </Button>
            </>
          }
        >
          <form id="billing-action-form" onSubmit={submitAction} className="space-y-4">
            {actionError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{actionError}</div>
            )}
            {action.kind !== 'void' && (
              <div>
                <label htmlFor="billing-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {action.kind === 'pay'
                    ? `Amount (Balance: ${hospital.currencySymbol}${(Number(action.invoice.totalAmount) - Number(action.invoice.paidAmount)).toFixed(2)})`
                    : `Refund amount (Paid: ${hospital.currencySymbol}${action.invoice.paidAmount})`}{' '}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  id="billing-amount"
                  autoFocus
                  type="number"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm tnum focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
                />
                {action.kind === 'pay' && methods[0] && (
                  <p className="text-xs text-slate-500 mt-1.5">Via {methods[0].name}</p>
                )}
              </div>
            )}
            {action.kind !== 'pay' && (
              <div>
                <label htmlFor="billing-reason" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {action.kind === 'refund' ? 'Refund reason' : 'Void reason'} <span className="text-red-500">*</span>
                </label>
                <input
                  id="billing-reason"
                  autoFocus={action.kind === 'void'}
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={action.kind === 'refund' ? 'Reason for refund' : 'Reason for voiding this invoice'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
                />
              </div>
            )}
          </form>
        </Dialog>
      )}
    </div>
  );
}
