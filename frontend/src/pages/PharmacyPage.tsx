import React, { useEffect, useState } from 'react';
import { Plus, Printer, RotateCcw, ShoppingCart, Trash2, UserX } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { PharmacyInvoicePrintSheet, PharmacyPrintSale } from '../components/PharmacyInvoicePrintSheet';
import { Autocomplete } from '../components/Autocomplete';

interface Medicine {
  id: string;
  code: string;
  brandName: string;
  genericName: string;
  category: string;
  dosageForm: string;
  strength: string | null;
  taxPercent: string;
  totalStock: number;
  batches: Array<{ sellingPrice: string; quantityOnHand: number; expiryDate: string }>;
}

interface PharmacySale {
  id: string;
  saleNumber: string;
  totalAmount: string;
  status: string;
  soldAt: string;
  customerName: string | null;
  patient: { patientCode: string; firstName: string; lastName: string } | null;
  items: Array<{ quantity: number; unitPrice?: string; lineTotal?: string; medicine: { brandName: string; code: string } }>;
}

interface ActivePrescription {
  id: string;
  createdAt: string;
  notes: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string };
  consultation: { doctor: { staff: { firstName: string; lastName: string } } };
  items: Array<{
    id: string;
    medicineId: string | null;
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
    quantity: number;
  }>;
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
}

interface DispenseLine {
  key: string;
  medicineId: string;
  brandName: string;
  stock: number;
  unitPrice: number;
  quantity: string;
}

const newKey = () => `d_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export function PharmacyPage() {
  const { hospital, hasPermission } = useAuth();
  const currency = hospital.currencySymbol || '₹';
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [sales, setSales] = useState<PharmacySale[]>([]);
  const [prescriptions, setPrescriptions] = useState<ActivePrescription[]>([]);
  const [showAddMed, setShowAddMed] = useState(false);
  const [medForm, setMedForm] = useState({ code: '', brandName: '', genericName: '', category: 'Analgesic', dosageForm: 'Tablet', strength: '500mg', taxPercent: '5' });

  const [walkIn, setWalkIn] = useState(true);
  const [patientId, setPatientId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [lines, setLines] = useState<DispenseLine[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [printSale, setPrintSale] = useState<PharmacyPrintSale | null>(null);

  const loadSales = async () => {
    try {
      const [s, rx] = await Promise.all([
        apiFetch<PharmacySale[]>('/pharmacy/sales'),
        apiFetch<ActivePrescription[]>('/pharmacy/prescriptions'),
      ]);
      setSales(s);
      setPrescriptions(rx);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pharmacy data');
    }
  };

  useEffect(() => {
    loadSales();
  }, []);

  const estimatedTotal = lines.reduce((s, l) => s + l.unitPrice * (Number(l.quantity) || 0), 0);

  const addMedicine = (m: Medicine) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.medicineId === m.id);
      if (existing) return prev;
      return [
        ...prev,
        {
          key: newKey(),
          medicineId: m.id,
          brandName: m.brandName,
          stock: m.totalStock,
          unitPrice: Number(m.batches[0]?.sellingPrice || 0),
          quantity: '1',
        },
      ];
    });
    setMedicines((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
  };

  const updateQty = (key: string, qty: string) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, quantity: qty } : l)));
  };

  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  const handleCreateMed = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/pharmacy/medicines', {
        method: 'POST',
        body: JSON.stringify({ ...medForm, taxPercent: Number(medForm.taxPercent) }),
      });
      setShowAddMed(false);
      setMedForm({ ...medForm, code: '', brandName: '', genericName: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create medicine');
    }
  };

  const handleSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setMessage(null);

    if (lines.length === 0) return setError('Add at least one medicine to dispense');
    for (const l of lines) {
      const q = Number(l.quantity);
      if (!q || q <= 0) return setError('Every item needs a valid quantity');
      if (q > l.stock) return setError(`Only ${l.stock} unit(s) of ${l.brandName} available`);
    }

    setSaving(true);
    try {
      const sale = await apiFetch<PharmacySale>('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({
          patientId: walkIn ? undefined : patientId || undefined,
          customerName: walkIn ? customerName || undefined : undefined,
          items: lines.map((l) => ({ medicineId: l.medicineId, quantity: Number(l.quantity) })),
        }),
      });
      setLines([]);
      setCustomerName('');
      setMessage(`Dispensed ${sale.saleNumber}. Total ${currency}${sale.totalAmount}. Stock updated.`);
      await loadSales();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sale failed');
    } finally {
      setSaving(false);
    }
  };

  const dispensePrescription = async (rx: ActivePrescription) => {
    if (saving) return;
    setError(null);
    setMessage(null);
    const dispensable = rx.items.filter((i) => Boolean(i.medicineId)).map((i) => ({ medicineId: i.medicineId!, quantity: i.quantity }));
    if (dispensable.length === 0) {
      setError('Prescribed medicines are not linked to catalog items. Use the quick dispense form.');
      return;
    }
    setSaving(true);
    try {
      const sale = await apiFetch<PharmacySale>('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({ patientId: rx.patient.id, prescriptionId: rx.id, items: dispensable }),
      });
      setMessage(`Prescription dispensed for ${rx.patient.firstName} ${rx.patient.lastName}. Total ${currency}${sale.totalAmount}.`);
      await loadSales();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispense prescription');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = (sale: PharmacyPrintSale) => {
    setPrintSale(sale);
    setTimeout(() => window.print(), 60);
  };

  const handleReturn = async (saleId: string) => {
    const reason = window.prompt('Enter reason for pharmacy return:');
    if (!reason) return;
    setError(null);
    try {
      await apiFetch(`/pharmacy/sales/${saleId}/return`, { method: 'POST', body: JSON.stringify({ reason }) });
      setMessage('Sale returned and batch stock restored.');
      await loadSales();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Return failed');
    }
  };

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Pharmacy & Dispensing</h1>
            <p className="text-sm text-slate-500">Search, dispense with FEFO batch stock, and print invoices</p>
          </div>
          {hasPermission('pharmacy:sell') && (
            <button onClick={() => setShowAddMed((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
              <Plus className="w-4 h-4" /> Add Medicine
            </button>
          )}
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

        {showAddMed && (
          <form onSubmit={handleCreateMed} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
            <input required placeholder="Code (e.g. MED-PARA) *" value={medForm.code} onChange={(e) => setMedForm({ ...medForm, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input required placeholder="Brand Name *" value={medForm.brandName} onChange={(e) => setMedForm({ ...medForm, brandName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input required placeholder="Generic Name *" value={medForm.genericName} onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input required placeholder="Category *" value={medForm.category} onChange={(e) => setMedForm({ ...medForm, category: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input required placeholder="Dosage Form *" value={medForm.dosageForm} onChange={(e) => setMedForm({ ...medForm, dosageForm: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input placeholder="Tax %" type="number" value={medForm.taxPercent} onChange={(e) => setMedForm({ ...medForm, taxPercent: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <div className="md:col-span-3 flex gap-2">
              <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Medicine</button>
              <button type="button" onClick={() => setShowAddMed(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
            </div>
          </form>
        )}

        {prescriptions.length > 0 && (
          <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Active Doctor Prescriptions ({prescriptions.length})</div>
            <div className="divide-y divide-slate-100">
              {prescriptions.map((rx) => (
                <div key={rx.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-medium text-slate-900">
                      {rx.patient.firstName} {rx.patient.lastName}{' '}
                      <span className="text-xs text-slate-500">({rx.patient.patientCode})</span>
                      <span className="text-xs text-slate-400 ml-2">• Dr. {rx.consultation.doctor.staff.firstName} {rx.consultation.doctor.staff.lastName}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {rx.items.map((i) => `${i.medicineName} (${i.dosage}, ${i.frequency}, Qty: ${i.quantity})`).join(' • ')}
                    </div>
                  </div>
                  {hasPermission('pharmacy:sell') && (
                    <button onClick={() => dispensePrescription(rx)} disabled={saving} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold">
                      <ShoppingCart className="w-3.5 h-3.5" /> Dispense Prescription
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {hasPermission('pharmacy:sell') && (
          <form onSubmit={handleSale} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-800">Quick Dispense</div>
              <button
                type="button"
                onClick={() => { setWalkIn((v) => !v); setPatientId(''); }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${walkIn ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-medical-50 text-medical-700 border-medical-100'}`}
              >
                <UserX className="w-3.5 h-3.5" /> {walkIn ? 'Walk-in Customer' : 'Registered Patient'}
              </button>
            </div>

            {walkIn ? (
              <input placeholder="Walk-in name (optional)" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full md:w-96 px-3 py-2 rounded-lg border text-sm" />
            ) : (
              <div className="max-w-md">
                <Autocomplete<PatientOption>
                  required
                  value={patientId}
                  onChange={setPatientId}
                  fetchItems={(q) => apiFetch<PatientOption[]>(`/patients?search=${encodeURIComponent(q)}&limit=20`)}
                  getId={(p) => p.id}
                  getLabel={(p) => `${p.firstName} ${p.lastName}`}
                  getSubLabel={(p) => `${p.patientCode} • ${p.phone}`}
                  placeholder="Search patient by name, ID or mobile..."
                />
              </div>
            )}

            <div className="max-w-md">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Add Medicine</label>
              <Autocomplete<Medicine>
                value=""
                onChange={(id) => {
                  const m = medicines.find((x) => x.id === id);
                  if (m) addMedicine(m);
                }}
                fetchItems={(q) => apiFetch<Medicine[]>(`/pharmacy/medicines?search=${encodeURIComponent(q)}`)}
                getId={(m) => m.id}
                getLabel={(m) => `${m.brandName} (${m.strength || m.dosageForm})`}
                getSubLabel={(m) => `Stock: ${m.totalStock}`}
                placeholder="Search medicine by name (e.g. para, ceti)..."
              />
            </div>

            {lines.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Medicine</th>
                      <th className="px-3 py-2">Stock</th>
                      <th className="px-3 py-2 w-28">Qty</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.map((l) => (
                      <tr key={l.key}>
                        <td className="px-3 py-2 font-medium text-slate-800">{l.brandName}</td>
                        <td className="px-3 py-2">{l.stock}</td>
                        <td className="px-3 py-2">
                          <input type="number" min="1" value={l.quantity} onChange={(e) => updateQty(l.key, e.target.value)} className="w-24 px-2 py-1 rounded border text-sm" />
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">{currency}{(l.unitPrice * (Number(l.quantity) || 0)).toFixed(2)}</td>
                        <td className="px-3 py-2 text-right">
                          <button type="button" onClick={() => removeLine(l.key)} className="text-red-600 text-xs font-medium inline-flex items-center gap-1">
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-3 py-2 bg-slate-50 border-t flex justify-end gap-6 text-sm">
                  <span className="text-slate-500">Estimated Total</span>
                  <span className="font-bold text-slate-900">{currency}{estimatedTotal.toFixed(2)}</span>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button type="submit" disabled={saving || lines.length === 0} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold">
                <ShoppingCart className="w-4 h-4" /> {saving ? 'Dispensing...' : 'Dispense & Bill'}
              </button>
            </div>
          </form>
        )}

        <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
          <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Recent Pharmacy Sales</div>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Sale No</th>
                <th className="px-4 py-3">Customer / Patient</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{s.saleNumber}</td>
                  <td className="px-4 py-3">{s.patient ? `${s.patient.firstName} ${s.patient.lastName}` : (s.customerName || 'Walk-in')}</td>
                  <td className="px-4 py-3 text-xs">{s.items.map((i) => `${i.medicine.brandName} ×${i.quantity}`).join(', ')}</td>
                  <td className="px-4 py-3 font-semibold">{currency}{s.totalAmount}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${s.status === 'RETURNED' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{s.status}</span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-1">
                    <button onClick={() => handlePrint(s)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100">
                      <Printer className="w-3.5 h-3.5" /> Print
                    </button>
                    {hasPermission('pharmacy:sell') && s.status !== 'RETURNED' && (
                      <button onClick={() => handleReturn(s.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-50 text-amber-700 text-xs font-medium hover:bg-amber-100">
                        <RotateCcw className="w-3.5 h-3.5" /> Return
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {printSale && <PharmacyInvoicePrintSheet hospital={hospital} sale={printSale} />}
    </>
  );
}