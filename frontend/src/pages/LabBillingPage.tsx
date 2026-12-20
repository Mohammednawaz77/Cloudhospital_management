import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Plus, Printer, RefreshCw, RotateCcw, Stethoscope, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';

type LabTest = {
  id: string;
  name: string;
  code: string;
  price: string | number;
  isActive: boolean;
  category?: { name: string } | null;
};

type Patient = {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string | null;
};

type PaymentMethod = { id: string; code: string; name: string };

type CreditNote = { id: string; creditNoteNumber: string; amount: string; reason: string; createdAt: string };
type Refund = { id: string; refundNumber: string; amount: string; reason: string; refundedAt: string };

type LabInvoice = {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  subtotal: string;
  discount: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  creditedAmount: string;
  status: string;
  issuedAt: string;
  patient: Patient;
  creditNotes: CreditNote[];
  refunds: Refund[];
};

type ListResponse = { items: LabInvoice[]; page: number; pageSize: number; total: number; totalPages: number };

type LineItem = { testId: string; description: string; quantity: number; unitPrice: number };

type ActionKind = 'credit' | 'void';

function money(n: number | string, symbol: string): string {
  return `${symbol}${Number(n || 0).toFixed(2)}`;
}

export function LabBillingPage() {
  const { hospital, hasPermission } = useAuth();
  const { success, error: toastError } = useToast();
  const symbol = hospital?.currencySymbol ?? '₹';

  const [patients, setPatients] = useState<Patient[]>([]);
  const [tests, setTests] = useState<LabTest[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [patientFilter, setPatientFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [items, setItems] = useState<LineItem[]>([{ testId: '', description: '', quantity: 1, unitPrice: 0 }]);
  const [patientId, setPatientId] = useState('');
  const [discount, setDiscount] = useState('0');
  const [taxPercent, setTaxPercent] = useState('0');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [amountPaid, setAmountPaid] = useState('0');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [invoices, setInvoices] = useState<ListResponse | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [listError, setListError] = useState<string | null>(null);

  const [action, setAction] = useState<{ kind: ActionKind; invoice: LabInvoice } | null>(null);
  const [actionAmount, setActionAmount] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const canRefund = hasPermission('billing:refund');
  const canCreate = hasPermission('billing:write');

  const activeTests = useMemo(
    () => tests.filter((t) => t.isActive !== false),
    [tests],
  );

  const filteredPatients = useMemo(() => {
    const q = patientFilter.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.patientCode.toLowerCase().includes(q) ||
        `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) ||
        (p.phone ?? '').toLowerCase().includes(q),
    );
  }, [patients, patientFilter]);

  const subtotal = useMemo(
    () => items.reduce((s, i) => s + i.quantity * i.unitPrice, 0),
    [items],
  );
  const discountValue = Math.max(0, Number(discount) || 0);
  const taxable = Math.max(0, subtotal - discountValue);
  const taxValue = Math.round((taxable * (Number(taxPercent) || 0)) / 100);
  const total = taxable + taxValue;
  const paidInput = Math.max(0, Number(amountPaid) || 0);
  const paid = Math.min(paidInput, total);
  const balance = total - paid;

  const loadList = useCallback(async (targetPage = page) => {
    setListError(null);
    try {
      const qs = new URLSearchParams({ page: String(targetPage), pageSize: '20' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      const data = await apiFetch<ListResponse>(`/billing/invoices/search?${qs.toString()}`);
      setInvoices(data);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Failed to load lab bills');
    }
  }, [page, search, status]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [pats, testsRes, mths] = await Promise.all([
          apiFetch<Patient[]>('/patients'),
          apiFetch<LabTest[]>('/laboratory/tests'),
          apiFetch<PaymentMethod[]>('/billing/payment-methods'),
        ]);
        if (cancelled) return;
        setPatients(pats);
        setTests(testsRes);
        setMethods(mths);
      } catch (err) {
        if (!cancelled) toastError(err instanceof Error ? err.message : 'Failed to load lab data');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setPage(1);
  }, [search, status]);

  useEffect(() => {
    void loadList(page);
  }, [loadList, page]);

  const chooseTest = (testId: string) => {
    const test = activeTests.find((t) => t.id === testId);
    setItems((prev) =>
      prev.map((i) =>
        i.testId === testId
          ? {
              ...i,
              testId,
              description: test ? `${test.name} (${test.code})` : i.description,
              unitPrice: test ? Number(test.price) || 0 : i.unitPrice,
            }
          : i,
      ),
    );
  };

  const updateItem = (index: number, patch: Partial<LineItem>) => {
    setItems((prev) => prev.map((i, idx) => (idx === index ? { ...i, ...patch } : i)));
  };

  const addItem = () => setItems((prev) => [...prev, { testId: '', description: '', quantity: 1, unitPrice: 0 }]);

  const removeItem = (index: number) =>
    setItems((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));

  const resetForm = () => {
    setItems([{ testId: '', description: '', quantity: 1, unitPrice: 0 }]);
    setPatientId('');
    setDiscount('0');
    setTaxPercent('0');
    setPaymentMethodId('');
    setAmountPaid('0');
    setReferenceNo('');
    setNotes('');
    setFormError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!patientId) {
      setFormError('Select a patient');
      return;
    }
    const validItems = items.filter((i) => i.testId && i.quantity > 0 && i.unitPrice >= 0);
    if (validItems.length === 0) {
      setFormError('Add at least one lab test');
      return;
    }
    if (total <= 0) {
      setFormError('Total must be greater than zero');
      return;
    }
    if (paidInput > total) {
      setFormError('Amount paid cannot exceed the total');
      return;
    }
    if (paidInput > 0 && !paymentMethodId) {
      setFormError('Select a payment method when recording an amount');
      return;
    }
    setBusy(true);
    try {
      const created = await apiFetch<LabInvoice>('/billing/lab-invoices', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          items: validItems.map((i) => ({
            description: i.description,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
          discount: discountValue,
          taxPercent: Number(taxPercent) || 0,
          paymentMethodId: paidInput > 0 ? paymentMethodId : undefined,
          amountPaid: paidInput,
          referenceNo: referenceNo.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      success(`Lab bill ${created.invoiceNumber} created`);
      resetForm();
      setShowForm(false);
      await loadList(1);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create lab bill');
    } finally {
      setBusy(false);
    }
  };

  const openAction = (kind: ActionKind, invoice: LabInvoice) => {
    const invBalance = Number(invoice.totalAmount) - Number(invoice.paidAmount) - Number(invoice.creditedAmount);
    setAction({ kind, invoice });
    setActionAmount(kind === 'credit' ? invBalance.toFixed(2) : '');
    setActionReason('');
    setActionError(null);
  };

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!action) return;
    setActionError(null);
    setBusy(true);
    try {
      if (action.kind === 'credit') {
        await apiFetch(`/billing/invoices/${action.invoice.id}/credit-note`, {
          method: 'POST',
          body: JSON.stringify({ amount: Number(actionAmount), reason: actionReason.trim() }),
        });
        success('Credit note issued');
      } else {
        await apiFetch(`/billing/invoices/${action.invoice.id}/void`, {
          method: 'POST',
          body: JSON.stringify({ reason: actionReason.trim() }),
        });
        success('Invoice voided');
      }
      setAction(null);
      await loadList(page);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const printInvoice = (invoice: LabInvoice, duplicate: boolean) => {
    window.open(`/api/v1/billing/invoices/${invoice.id}/print?duplicate=${duplicate ? 'true' : 'false'}`, '_blank', 'noopener,noreferrer');
  };

  const downloadPdf = (invoice: LabInvoice, duplicate: boolean) => {
    window.open(`/api/v1/billing/invoices/${invoice.id}/pdf?duplicate=${duplicate ? 'true' : 'false'}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Lab Billing</h1>
          <p className="text-sm text-slate-500">
            Walk-in lab bills with manual pricing, A4/thermal printing, PDF copies, credit notes and voiding.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setShowForm((v) => !v)} disabled={!canCreate}>
            {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm ? 'Close new bill' : 'New lab bill'}
          </Button>
          <Button variant="secondary" onClick={() => void loadList(page)}>
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border shadow-sm p-4 md:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-medical-600" />
            <h2 className="font-semibold text-slate-900">New lab bill</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Patient</label>
              <input
                value={patientFilter}
                onChange={(e) => setPatientFilter(e.target.value)}
                placeholder="Search name / code / phone"
                className="w-full rounded-lg border px-3 py-2 text-sm mb-1"
              />
              <select value={patientId} onChange={(e) => setPatientId(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm">
                <option value="">Select patient</option>
                {filteredPatients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.firstName} {p.lastName} ({p.patientCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Lab tests</label>
              <div className="rounded-lg border divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {activeTests.length === 0 && <div className="p-3 text-sm text-slate-400">No active lab tests in the catalogue.</div>}
                {activeTests.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const existing = items.find((i) => i.testId === t.id);
                      if (existing) {
                        updateItem(items.indexOf(existing), { quantity: existing.quantity + 1 });
                      } else {
                        setItems((prev) => [
                          ...prev,
                          { testId: t.id, description: `${t.name} (${t.code})`, quantity: 1, unitPrice: Number(t.price) || 0 },
                        ]);
                      }
                    }}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-medical-50"
                  >
                    <span className="font-medium">{t.name}</span>{' '}
                    <span className="text-slate-400 text-xs">({t.code})</span>{' '}
                    <span className="text-xs text-slate-500">
                      {t.category?.name ? `· ${t.category.name}` : ''} · {money(t.price, symbol)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-400">Click a test to add a line. Prices are manual — edit per line if needed.</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Payment method</label>
              <select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm">
                <option value="">No payment yet</option>
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <label className="block text-xs font-medium text-slate-600 mt-2 mb-1">Amount paid</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="rounded-lg border divide-y divide-slate-100">
            {items.map((item, index) => (
              <div key={index} className="grid grid-cols-12 gap-2 items-center p-2">
                <div className="col-span-12 sm:col-span-5">
                  <select
                    value={item.testId}
                    onChange={(e) => chooseTest(e.target.value)}
                    className="w-full rounded-lg border px-2 py-1.5 text-sm"
                  >
                    <option value="">Select test</option>
                    {activeTests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.quantity}
                    onChange={(e) => updateItem(index, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-full rounded-lg border px-2 py-1.5 text-sm"
                    aria-label="Quantity"
                  />
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.unitPrice}
                    onChange={(e) => updateItem(index, { unitPrice: Number(e.target.value) || 0 })}
                    className="w-full rounded-lg border px-2 py-1.5 text-sm"
                    aria-label="Unit price"
                  />
                </div>
                <div className="col-span-4 sm:col-span-1 text-right text-sm tnum">
                  {money(item.quantity * item.unitPrice, symbol)}
                </div>
                <div className="col-span-1 text-right">
                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    disabled={items.length === 1}
                    className="p-1 rounded text-red-600 hover:bg-red-50 disabled:opacity-30"
                    aria-label="Remove line"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={addItem} disabled={activeTests.length === 0}>
              <Plus className="w-4 h-4" /> Add test
            </Button>
            <div className="ml-auto grid grid-cols-2 md:grid-cols-4 gap-3 text-sm w-full md:w-auto">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Discount</span>
                <input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Tax %</span>
                <input type="number" min="0" max="100" step="0.01" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Reference</span>
                <input type="text" maxLength={80} value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Notes</span>
                <input type="text" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border px-2 py-1.5" />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm bg-slate-50 rounded-lg p-3">
            <div><span className="text-slate-500">Subtotal</span><div className="tnum font-semibold">{money(subtotal, symbol)}</div></div>
            <div><span className="text-slate-500">Discount</span><div className="tnum font-semibold text-red-700">- {money(discountValue, symbol)}</div></div>
            <div><span className="text-slate-500">Tax</span><div className="tnum font-semibold">{money(taxValue, symbol)}</div></div>
            <div><span className="text-slate-500">Total</span><div className="tnum font-bold">{money(total, symbol)}</div></div>
            <div><span className="text-slate-500">Amount paid</span><div className="tnum font-semibold text-emerald-700">{money(paid, symbol)}</div></div>
            <div className="col-span-2"><span className="text-slate-500">Balance</span><div className="tnum font-bold text-amber-700">{money(balance, symbol)}</div></div>
          </div>

          {formError && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{formError}</div>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => { setShowForm(false); resetForm(); }} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!canCreate}>
              <FileText className="w-4 h-4" /> Create lab bill
            </Button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
        <div className="p-4 border-b flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="font-semibold text-slate-900">Lab invoices</h2>
            <p className="text-xs text-slate-500">
              {invoices ? `${invoices.total} invoice${invoices.total === 1 ? '' : 's'} · page ${invoices.page}/${invoices.totalPages || 1}` : 'Loading…'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Invoice no / patient"
              className="rounded-lg border px-3 py-1.5 text-sm w-56"
            />
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm">
              <option value="">All statuses</option>
              <option value="ISSUED">ISSUED</option>
              <option value="PARTIAL">PARTIAL</option>
              <option value="PAID">PAID</option>
              <option value="VOID">VOID</option>
            </select>
          </div>
        </div>

        {listError && <div className="p-3 text-sm text-red-700 bg-red-50 border-b border-red-200">{listError}</div>}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 tnum">Total</th>
                <th className="px-4 py-3 tnum">Paid</th>
                <th className="px-4 py-3 tnum">Credits</th>
                <th className="px-4 py-3 tnum">Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices?.items.map((inv) => {
                const total = Number(inv.totalAmount);
                const paid = Number(inv.paidAmount);
                const credited = Number(inv.creditedAmount);
                const balance = total - paid - credited;
                return (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3">
                      {inv.patient.firstName} {inv.patient.lastName}
                      <span className="block text-xs text-slate-400">{inv.patient.patientCode}</span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{new Date(inv.issuedAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3 tnum">{money(total, symbol)}</td>
                    <td className="px-4 py-3 tnum text-emerald-700">{money(paid, symbol)}</td>
                    <td className="px-4 py-3 tnum text-amber-700">{money(credited, symbol)}</td>
                    <td className="px-4 py-3 tnum font-semibold">{money(balance, symbol)}</td>
                    <td className="px-4 py-3"><StatusBadge status={inv.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <button
                          onClick={() => printInvoice(inv, false)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium"
                          title="Print A4 invoice"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print
                        </button>
                        <button
                          onClick={() => downloadPdf(inv, false)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium"
                          title="Download PDF"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                        <button
                          onClick={() => printInvoice(inv, true)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium"
                          title="Print duplicate copy"
                        >
                          <FileText className="w-3.5 h-3.5" /> Dup
                        </button>
                        <button
                          onClick={() => downloadPdf(inv, true)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium"
                          title="Download duplicate PDF"
                        >
                          <Download className="w-3.5 h-3.5" /> Dup PDF
                        </button>
                        {canRefund && (
                          <button
                            onClick={() => openAction('credit', inv)}
                            disabled={balance <= 0}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 text-amber-800 text-xs font-medium disabled:opacity-40"
                            title="Issue credit note"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Credit
                          </button>
                        )}
                        {canRefund && paid === 0 && credited === 0 && inv.status !== 'VOID' && (
                          <button
                            onClick={() => openAction('void', inv)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 text-xs font-medium"
                            title="Void unpaid invoice"
                          >
                            Void
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {invoices?.items.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">No lab invoices match the filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 border-t flex items-center justify-between text-sm">
          <span className="text-slate-500">Page {invoices?.page ?? 1} of {invoices?.totalPages ?? 1}</span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={!invoices || invoices.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
            <Button variant="secondary" disabled={!invoices || invoices.page >= invoices.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </div>

      {action && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) setAction(null);
          }}
          title={action.kind === 'credit' ? 'Issue credit note' : `Void ${action.invoice.invoiceNumber}`}
          description={`${action.invoice.patient.firstName} ${action.invoice.patient.lastName} · balance ${money(Number(action.invoice.totalAmount) - Number(action.invoice.paidAmount) - Number(action.invoice.creditedAmount), symbol)}`}
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setAction(null)} disabled={busy}>Cancel</Button>
              <Button
                type="submit"
                form="lab-bill-action-form"
                variant={action.kind === 'void' ? 'danger' : 'primary'}
                loading={busy}
              >
                {action.kind === 'credit' ? 'Issue credit note' : 'Void invoice'}
              </Button>
            </>
          }
        >
          <form id="lab-bill-action-form" onSubmit={handleAction} className="space-y-3">
            {action.kind === 'credit' ? (
              <label className="block text-sm">
                <span className="text-xs font-medium text-slate-600">Credit amount</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={actionAmount}
                  onChange={(e) => setActionAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                  required
                />
              </label>
            ) : (
              <p className="text-sm text-slate-600">
                This invoice has no payments or credit notes and can be voided. The invoice number will not be reused.
              </p>
            )}
            <label className="block text-sm">
              <span className="text-xs font-medium text-slate-600">Reason</span>
              <textarea
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                rows={3}
                minLength={2}
                className="mt-1 w-full rounded-lg border px-3 py-2"
                placeholder={action.kind === 'credit' ? 'Reason for the credit note' : 'Reason for voiding'}
                required
              />
            </label>
            {actionError && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{actionError}</div>}
          </form>
        </Dialog>
      )}
    </div>
  );
}