import React, { useEffect, useState } from 'react';
import { CreditCard, Download, Plus, RotateCcw } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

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
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [methods, setMethods] = useState<Array<{ id: string; name: string }>>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ patientId: '', invoiceType: 'OPD', description: 'OPD Consultation Fee', unitPrice: '500', discount: '0' });
  const [error, setError] = useState<string | null>(null);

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
          items: [{ description: form.description, itemType: form.invoiceType, quantity: 1, unitPrice: Number(form.unitPrice) }],
        }),
      });
      setShowCreate(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invoice');
    }
  };

  const handlePay = async (inv: Invoice) => {
    const remaining = Number(inv.totalAmount) - Number(inv.paidAmount);
    const amtStr = window.prompt(`Enter payment amount (Balance: ${remaining.toFixed(2)}):`, remaining.toFixed(2));
    if (!amtStr) return;
    const methodId = methods[0]?.id;
    if (!methodId) return;
    try {
      await apiFetch('/billing/payments', {
        method: 'POST',
        body: JSON.stringify({ invoiceId: inv.id, paymentMethodId: methodId, amount: Number(amtStr) }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed');
    }
  };

  const handleRefund = async (inv: Invoice) => {
    const amtStr = window.prompt(`Enter refund amount (Paid: ${inv.paidAmount}):`);
    if (!amtStr) return;
    const reason = window.prompt('Refund reason:');
    if (!reason) return;
    try {
      await apiFetch('/billing/refunds', {
        method: 'POST',
        body: JSON.stringify({ invoiceId: inv.id, amount: Number(amtStr), reason }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refund failed');
    }
  };

  const handleVoid = async (inv: Invoice) => {
    const reason = window.prompt(`Enter reason to void ${inv.invoiceNumber}:`);
    if (!reason) return;
    try {
      await apiFetch(`/billing/invoices/${inv.id}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Void failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Billing & Payments</h1>
          <p className="text-sm text-slate-500">Invoices, partial payments, refunds, and downloadable PDF receipts</p>
        </div>
        {hasPermission('billing:write') && (
          <button onClick={() => setShowCreate((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            <Plus className="w-4 h-4" /> New Invoice
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3">
          <select required value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient *</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
          <select value={form.invoiceType} onChange={(e) => setForm({ ...form, invoiceType: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="OPD">OPD</option>
            <option value="IPD">IPD</option>
            <option value="LAB">LAB</option>
          </select>
          <input required placeholder="Service Description *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" min="0" placeholder="Amount *" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Generate Invoice</button>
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
                <td className="px-4 py-3">
                  {hospital.currencySymbol}{inv.totalAmount} /{' '}
                  <span className="text-emerald-700 font-semibold">{hospital.currencySymbol}{inv.paidAmount}</span> /{' '}
                  <span className="text-amber-700 font-semibold">
                    {hospital.currencySymbol}{(Number(inv.totalAmount) - Number(inv.paidAmount)).toFixed(2)}
                  </span>
                </td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-xs bg-slate-100">{inv.status}</span></td>
                <td className="px-4 py-3 text-right space-x-1">
                  {inv.status !== 'PAID' && inv.status !== 'VOID' && hasPermission('billing:write') && (
                    <button onClick={() => handlePay(inv)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-xs font-medium">
                      <CreditCard className="w-3.5 h-3.5" /> Pay
                    </button>
                  )}
                  {Number(inv.paidAmount) > 0 && hasPermission('billing:refund') && (
                    <button onClick={() => handleRefund(inv)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 text-xs font-medium">
                      <RotateCcw className="w-3.5 h-3.5" /> Refund
                    </button>
                  )}
                  {Number(inv.paidAmount) === 0 && inv.status !== 'VOID' && hasPermission('billing:refund') && (
                    <button onClick={() => handleVoid(inv)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium">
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
    </div>
  );
}
