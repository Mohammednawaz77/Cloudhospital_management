import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Printer, Search, Receipt, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { BillPrintSheet, BillPrintData } from '../components/BillPrintSheet';
import { formatDoctorName } from '../utils/doctorName';

type BillingType = 'CONSULTATION' | 'BED' | 'OTHER';

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  ageYears: number | null;
  gender: string;
  city?: string;
}

interface DoctorOption {
  id: string;
  specialization: string;
  consultationFee: string | number;
  staff: { firstName: string; lastName: string };
}

interface PaymentMethod {
  id: string;
  name: string;
}

interface InvoiceItem {
  description: string;
  itemType: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  totalAmount: string;
  paidAmount: string;
  status: string;
  issuedAt: string;
  patient: PatientOption;
  items: InvoiceItem[];
  payments: Array<{ id: string; amount: string; paymentMethod: { name: string } }>;
}

interface ChargeItem {
  key: string;
  billType: BillingType;
  doctorId: string;
  description: string;
  amount: string;
}

const BILL_TYPE_LABEL: Record<BillingType, string> = {
  CONSULTATION: 'Consultation Fee',
  BED: 'Bed / Room Charges',
  OTHER: 'Other Hospital Charges',
};

const itemTypeOf = (t: BillingType) =>
  t === 'BED' ? 'BED_CHARGE' : t === 'CONSULTATION' ? 'CONSULTATION' : 'OTHER';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const newKey = () => `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export function ReceptionBillingPage() {
  const { hospital } = useAuth();
  const currency = hospital.currencySymbol || '₹';

  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<PatientOption | null>(null);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);

  const [items, setItems] = useState<ChargeItem[]>([
    { key: newKey(), billType: 'CONSULTATION', doctorId: '', description: '', amount: '' },
  ]);
  const [billingDate, setBillingDate] = useState(todayStr());
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [amountReceived, setAmountReceived] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [currentBill, setCurrentBill] = useState<BillPrintData | null>(null);
  const [history, setHistory] = useState<Invoice[]>([]);

  const loadBase = async () => {
    const [pats, docs, mths] = await Promise.allSettled([
      apiFetch<PatientOption[]>('/patients?limit=100'),
      apiFetch<DoctorOption[]>('/doctors'),
      apiFetch<PaymentMethod[]>('/billing/payment-methods'),
    ]);
    if (pats.status === 'fulfilled') setPatients(pats.value);
    if (docs.status === 'fulfilled') setDoctors(docs.value);
    if (mths.status === 'fulfilled') {
      setMethods(mths.value);
      if (mths.value.length > 0) setPaymentMethodId((cur) => cur || mths.value[0].id);
    }
  };

  useEffect(() => {
    loadBase();
  }, []);

  const loadHistory = async (patientId: string) => {
    try {
      const invs = await apiFetch<Invoice[]>(`/billing/invoices?patientId=${patientId}`);
      setHistory(invs);
    } catch {
      setHistory([]);
    }
  };

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.firstName.toLowerCase().includes(q) ||
        p.lastName.toLowerCase().includes(q) ||
        `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) ||
        p.patientCode.toLowerCase().includes(q) ||
        p.phone.includes(q),
    );
  }, [patients, search]);

  const handleSelectPatient = (p: PatientOption) => {
    setSelected(p);
    setSearch('');
    setMsg(null);
    setError(null);
    loadHistory(p.id);
  };

  const updateItem = (key: string, patch: Partial<ChargeItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  };

  const handleItemDoctorChange = (key: string, docId: string) => {
    const doc = doctors.find((d) => d.id === docId);
    updateItem(key, {
      doctorId: docId,
      description: doc
        ? `OPD Consultation - ${formatDoctorName(doc.staff.firstName, doc.staff.lastName)}`
        : '',
      amount: doc ? String(Number(doc.consultationFee)) : '',
    });
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      { key: newKey(), billType: 'OTHER', doctorId: '', description: '', amount: '' },
    ]);
  };

  const removeItem = (key: string) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((it) => it.key !== key)));
  };

  const total = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const received = Number(amountReceived) || 0;
  const balance = Math.max(0, total - received);
  const calcStatus: 'PAID' | 'PARTIALLY PAID' | 'UNPAID' =
    received <= 0 ? 'UNPAID' : received >= total - 0.001 ? 'PAID' : 'PARTIALLY PAID';

  const mapInvoice = (inv: Invoice): BillPrintData => {
    const t = Number(inv.totalAmount);
    const p = Number(inv.paidAmount);
    return {
      invoiceNumber: inv.invoiceNumber,
      date: inv.issuedAt,
      billType: inv.items.length > 1 ? 'Combined Bill' : inv.invoiceType,
      patient: inv.patient,
      doctorName: undefined,
      items: inv.items.map((i) => ({
        description: i.description,
        itemType: i.itemType,
        quantity: i.quantity,
        unitPrice: Number(i.unitPrice),
        lineTotal: Number(i.lineTotal),
      })),
      subtotal: t,
      totalAmount: t,
      paidAmount: p,
      balance: Math.max(0, t - p),
      status: inv.status,
      paymentMethod: inv.payments[0]?.paymentMethod?.name || 'Unpaid',
    };
  };

  const handleSaveAndPrint = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);

    if (!selected) return setError('Please select a patient');
    if (items.length === 0) return setError('Add at least one charge');
    for (const it of items) {
      if (Number(it.amount) <= 0) return setError('Every charge must have a valid amount');
      if (!it.description.trim()) return setError('Every charge needs a description');
      if (it.billType === 'CONSULTATION' && !it.doctorId)
        return setError('Select a doctor for each consultation charge');
    }
    if (received > total + 0.001) return setError('Amount received cannot exceed total amount');
    if (received > 0 && !paymentMethodId) return setError('Select a payment method');

    setSaving(true);
    try {
      const invoiceType = items.some((it) => it.billType === 'BED') ? 'IPD' : 'OPD';

      // ONE combined invoice with ALL items
      const inv = await apiFetch<Invoice>('/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selected.id,
          invoiceType,
          issuedAt: new Date(`${billingDate}T00:00:00`).toISOString(),
          items: items.map((it) => ({
            description: it.description.trim(),
            itemType: itemTypeOf(it.billType),
            quantity: 1,
            unitPrice: Number(it.amount),
          })),
        }),
      });

      // ONE payment for the amount received
      if (received > 0) {
        await apiFetch('/billing/payments', {
          method: 'POST',
          body: JSON.stringify({
            invoiceId: inv.id,
            paymentMethodId,
            amount: received,
          }),
        });
      }

      const methodName = methods.find((m) => m.id === paymentMethodId)?.name || 'Unpaid';
      const singleDoc =
        items.length === 1 && items[0].billType === 'CONSULTATION'
          ? (() => {
              const d = doctors.find((x) => x.id === items[0].doctorId);
              return d ? formatDoctorName(d.staff.firstName, d.staff.lastName) : undefined;
            })()
          : undefined;

      const bill: BillPrintData = {
        invoiceNumber: inv.invoiceNumber,
        date: `${billingDate}T00:00:00`,
        billType: items.length > 1 ? 'Combined Bill' : BILL_TYPE_LABEL[items[0].billType],
        patient: selected,
        doctorName: singleDoc,
        items: items.map((it) => ({
          description: it.description.trim(),
          itemType: itemTypeOf(it.billType),
          quantity: 1,
          unitPrice: Number(it.amount),
          lineTotal: Number(it.amount),
        })),
        subtotal: total,
        totalAmount: total,
        paidAmount: received,
        balance,
        status: received <= 0 ? 'ISSUED' : received >= total - 0.001 ? 'PAID' : 'PARTIAL',
        paymentMethod: received > 0 ? methodName : 'Unpaid',
      };

      setCurrentBill(bill);
      setMsg(`Combined bill ${inv.invoiceNumber} saved.`);
      setItems([{ key: newKey(), billType: 'CONSULTATION', doctorId: '', description: '', amount: '' }]);
      setAmountReceived('');
      await loadHistory(selected.id);
      setTimeout(() => window.print(), 120);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bill');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="space-y-6 max-w-4xl print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Billing</h1>
          <p className="text-sm text-slate-500">
            Combine consultation, bed/room and other charges into ONE bill and ONE receipt — without re-registering the patient.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
        )}
        {msg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{msg}</div>
        )}

        {/* PATIENT SEARCH */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="font-semibold text-slate-800 flex items-center gap-2">
            <Search className="w-4 h-4 text-medical-600" /> Select Patient
          </div>
          <div className="relative">
            <input
              placeholder="Search by name, mobile number or Patient ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          {selected ? (
            <div className="p-3 rounded-lg bg-medical-50 border border-medical-100 text-sm flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-800">
                  {selected.firstName} {selected.lastName}{' '}
                  <span className="font-mono text-xs text-medical-700">({selected.patientCode})</span>
                </div>
                <div className="text-xs text-slate-500">
                  {selected.phone} {selected.ageYears != null ? `• ${selected.ageYears} yrs` : ''}{' '}
                  {selected.gender ? `• ${selected.gender}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setHistory([]);
                }}
                className="text-xs text-medical-700 font-medium"
              >
                Change
              </button>
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-lg">
              {filteredPatients.length === 0 ? (
                <div className="p-4 text-center text-sm text-slate-400">No matching patients.</div>
              ) : (
                filteredPatients.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPatient(p)}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 text-sm flex items-center justify-between"
                  >
                    <span className="font-medium text-slate-800">
                      {p.firstName} {p.lastName}
                    </span>
                    <span className="text-xs text-slate-500">
                      {p.patientCode} • {p.phone}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* BILLING FORM */}
        <form onSubmit={handleSaveAndPrint} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-slate-800 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-medical-600" /> Bill Items
            </div>
            <button
              type="button"
              onClick={addItem}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-sm font-semibold border border-medical-100"
            >
              <Plus className="w-4 h-4" /> Add Another Charge
            </button>
          </div>

          <div className="space-y-3">
            {items.map((it, idx) => (
              <div key={it.key} className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase">Item {idx + 1}</span>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItem(it.key)}
                      className="inline-flex items-center gap-1 text-xs text-red-600 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Billing Type *</label>
                    <select
                      value={it.billType}
                      onChange={(e) => updateItem(it.key, { billType: e.target.value as BillingType, doctorId: '', description: '', amount: '' })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="CONSULTATION">Consultation Fee</option>
                      <option value="BED">Bed / Room Charges</option>
                      <option value="OTHER">Other Hospital Charges</option>
                    </select>
                  </div>

                  {it.billType === 'CONSULTATION' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Doctor *</label>
                      <select
                        required
                        value={it.doctorId}
                        onChange={(e) => handleItemDoctorChange(it.key, e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                      >
                        <option value="">Select Doctor...</option>
                        {doctors.map((d) => (
                          <option key={d.id} value={d.id}>
                            {formatDoctorName(d.staff.firstName, d.staff.lastName)} ({d.specialization})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className={it.billType === 'CONSULTATION' ? '' : 'sm:col-span-2'}>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Description {it.billType === 'BED' ? '(bed/room details)' : ''} *
                    </label>
                    <input
                      required
                      placeholder={
                        it.billType === 'BED'
                          ? 'e.g. General Ward — Bed 4, 2 days'
                          : it.billType === 'OTHER'
                            ? 'e.g. Dressing / Procedure charges'
                            : 'Consultation description'
                      }
                      value={it.description}
                      onChange={(e) => updateItem(it.key, { description: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Amount ({currency}) *</label>
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      value={it.amount}
                      onChange={(e) => updateItem(it.key, { amount: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Billing Date *</label>
              <input
                required
                type="date"
                value={billingDate}
                onChange={(e) => setBillingDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method *</label>
              <select
                required
                value={paymentMethodId}
                onChange={(e) => setPaymentMethodId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">Select Method...</option>
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* CALCULATION */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] uppercase text-slate-500 font-semibold">Total</div>
              <div className="text-lg font-bold text-slate-800">{currency}{total.toFixed(2)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] uppercase text-slate-500 font-semibold">Received</div>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amountReceived}
                onChange={(e) => setAmountReceived(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full px-2 py-1 rounded border border-slate-300 text-sm font-semibold"
              />
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] uppercase text-slate-500 font-semibold">Balance</div>
              <div className="text-lg font-bold text-amber-700">{currency}{balance.toFixed(2)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] uppercase text-slate-500 font-semibold">Status</div>
              <div className="text-lg font-bold">
                <span
                  className={`px-2 py-0.5 rounded-full text-sm ${
                    calcStatus === 'PAID'
                      ? 'bg-emerald-100 text-emerald-700'
                      : calcStatus === 'PARTIALLY PAID'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-red-100 text-red-700'
                  }`}
                >
                  {calcStatus}
                </span>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !selected}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-medical-600 hover:bg-medical-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm"
            >
              <Printer className="w-4 h-4" /> {saving ? 'Saving...' : 'Save & Print Bill'}
            </button>
          </div>
        </form>

        {/* BILLING HISTORY */}
        {selected && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm flex items-center gap-2">
              <Receipt className="w-4 h-4 text-medical-600" /> Previous Bills ({history.length})
            </div>
            {history.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">No previous bills for this patient.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Bill No</th>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Items</th>
                      <th className="px-4 py-2">Total / Paid / Balance</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2 text-right">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((inv) => {
                      const t = Number(inv.totalAmount);
                      const p = Number(inv.paidAmount);
                      return (
                        <tr key={inv.id}>
                          <td className="px-4 py-2 font-mono text-xs font-semibold text-medical-700">{inv.invoiceNumber}</td>
                          <td className="px-4 py-2">{new Date(inv.issuedAt).toLocaleDateString()}</td>
                          <td className="px-4 py-2 text-xs">{inv.items.length} item(s)</td>
                          <td className="px-4 py-2">
                            {currency}{t.toFixed(2)} /{' '}
                            <span className="text-emerald-700 font-semibold">{currency}{p.toFixed(2)}</span> /{' '}
                            <span className="text-amber-700 font-semibold">{currency}{(t - p).toFixed(2)}</span>
                          </td>
                          <td className="px-4 py-2">
                            <span className="px-2 py-0.5 rounded-full text-xs bg-slate-100">{inv.status}</span>
                          </td>
                          <td className="px-4 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentBill(mapInvoice(inv));
                                setTimeout(() => window.print(), 120);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium"
                            >
                              <Printer className="w-3.5 h-3.5" /> Print
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {currentBill && <BillPrintSheet hospital={hospital} bill={currentBill} />}
    </>
  );
}