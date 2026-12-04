import React, { useEffect, useState } from 'react';
import { Plus, Printer, RotateCcw, ShoppingCart } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { PharmacyInvoicePrintSheet, PharmacyPrintSale } from '../components/PharmacyInvoicePrintSheet';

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

export function PharmacyPage() {
  const { hospital, hasPermission } = useAuth();
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [sales, setSales] = useState<PharmacySale[]>([]);
  const [prescriptions, setPrescriptions] = useState<ActivePrescription[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [showAddMed, setShowAddMed] = useState(false);
  const [medForm, setMedForm] = useState({ code: '', brandName: '', genericName: '', category: 'Analgesic', dosageForm: 'Tablet', strength: '500mg', taxPercent: '5' });
  const [saleForm, setSaleForm] = useState({ patientId: '', customerName: '', medicineId: '', quantity: '1' });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [printSale, setPrintSale] = useState<PharmacyPrintSale | null>(null);

  const loadAll = async () => {
    try {
      const [m, s, rx, p] = await Promise.all([
        apiFetch<Medicine[]>('/pharmacy/medicines'),
        apiFetch<PharmacySale[]>('/pharmacy/sales'),
        apiFetch<ActivePrescription[]>('/pharmacy/prescriptions'),
        apiFetch<typeof patients>('/patients'),
      ]);
      setMedicines(m);
      setSales(s);
      setPrescriptions(rx);
      setPatients(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pharmacy data');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateMed = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/pharmacy/medicines', {
        method: 'POST',
        body: JSON.stringify({ ...medForm, taxPercent: Number(medForm.taxPercent) }),
      });
      setShowAddMed(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create medicine');
    }
  };

  const handleSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      await apiFetch('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({
          patientId: saleForm.patientId || undefined,
          customerName: saleForm.customerName || undefined,
          items: [{ medicineId: saleForm.medicineId, quantity: Number(saleForm.quantity) }],
        }),
      });
      setSaleForm({ patientId: '', customerName: '', medicineId: '', quantity: '1' });
      setMessage('Medicines dispensed, stock updated, and invoice recorded.');
      await loadAll();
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
    const dispensable = rx.items
      .filter((i) => Boolean(i.medicineId))
      .map((i) => ({ medicineId: i.medicineId!, quantity: i.quantity }));

    if (dispensable.length === 0) {
      setError('Prescribed medicines are not linked to catalog items. Use the quick dispense form.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({
          patientId: rx.patient.id,
          prescriptionId: rx.id,
          items: dispensable,
        }),
      });
      setMessage(`Prescription dispensed for ${rx.patient.firstName} ${rx.patient.lastName}.`);
      await loadAll();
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
      await apiFetch(`/pharmacy/sales/${saleId}/return`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMessage('Sale returned and batch stock restored.');
      await loadAll();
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
          <p className="text-sm text-slate-500">
            Authorized prescriptions, FEFO batch dispensing, returns, and pharmacy invoices
          </p>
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
          <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">
            Active Doctor Prescriptions ({prescriptions.length})
          </div>
          <div className="divide-y divide-slate-100">
            {prescriptions.map((rx) => (
              <div key={rx.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <div className="font-medium text-slate-900">
                    {rx.patient.firstName} {rx.patient.lastName}{' '}
                    <span className="text-xs text-slate-500">({rx.patient.patientCode})</span>
                    <span className="text-xs text-slate-400 ml-2">
                      • Prescribed by Dr. {rx.consultation.doctor.staff.firstName} {rx.consultation.doctor.staff.lastName}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {rx.items.map((i) => `${i.medicineName} (${i.dosage}, ${i.frequency}, Qty: ${i.quantity})`).join(' • ')}
                  </div>
                </div>
                {hasPermission('pharmacy:sell') && (
                  <button
                    onClick={() => dispensePrescription(rx)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" /> Dispense Prescription
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {hasPermission('pharmacy:sell') && (
        <form onSubmit={handleSale} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <select value={saleForm.patientId} onChange={(e) => setSaleForm({ ...saleForm, patientId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Walk-in Customer</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
          <input placeholder="Walk-in Name (if any)" value={saleForm.customerName} onChange={(e) => setSaleForm({ ...saleForm, customerName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <select required value={saleForm.medicineId} onChange={(e) => setSaleForm({ ...saleForm, medicineId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Medicine *</option>
            {medicines.map((m) => <option key={m.id} value={m.id}>{m.brandName} (Stock: {m.totalStock})</option>)}
          </select>
          <input required type="number" min="1" value={saleForm.quantity} onChange={(e) => setSaleForm({ ...saleForm, quantity: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold">
            <ShoppingCart className="w-4 h-4" /> {saving ? 'Dispensing...' : 'Dispense & Bill'}
          </button>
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
                <td className="px-4 py-3 font-semibold">{hospital.currencySymbol}{s.totalAmount}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${s.status === 'RETURNED' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                    {s.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right space-x-1">
                  <button
                    onClick={() => handlePrint(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100"
                  >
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
