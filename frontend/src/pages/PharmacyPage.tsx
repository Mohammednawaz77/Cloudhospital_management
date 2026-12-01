import React, { useEffect, useState } from 'react';
import { Download, Plus, ShoppingCart } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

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
  soldAt: string;
  customerName: string | null;
  patient: { patientCode: string; firstName: string; lastName: string } | null;
  items: Array<{ quantity: number; medicine: { brandName: string } }>;
}

export function PharmacyPage() {
  const { hospital, hasPermission } = useAuth();
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [sales, setSales] = useState<PharmacySale[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [showAddMed, setShowAddMed] = useState(false);
  const [medForm, setMedForm] = useState({ code: '', brandName: '', genericName: '', category: 'Analgesic', dosageForm: 'Tablet', strength: '500mg', taxPercent: '5' });
  const [saleForm, setSaleForm] = useState({ patientId: '', customerName: '', medicineId: '', quantity: '1' });
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    const [m, s, p] = await Promise.all([
      apiFetch<Medicine[]>('/pharmacy/medicines'),
      apiFetch<PharmacySale[]>('/pharmacy/sales'),
      apiFetch<typeof patients>('/patients'),
    ]);
    setMedicines(m);
    setSales(s);
    setPatients(p);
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
    setError(null);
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
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sale failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pharmacy & Dispensing</h1>
          <p className="text-sm text-slate-500">Medicine catalog, FEFO batch dispensing, and downloadable sales invoices</p>
        </div>
        {hasPermission('pharmacy:sell') && (
          <button onClick={() => setShowAddMed((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            <Plus className="w-4 h-4" /> Add Medicine
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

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
          <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
            <ShoppingCart className="w-4 h-4" /> Dispense & Bill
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
              <th className="px-4 py-3 text-right">Invoice PDF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sales.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{s.saleNumber}</td>
                <td className="px-4 py-3">{s.patient ? `${s.patient.firstName} ${s.patient.lastName}` : (s.customerName || 'Walk-in')}</td>
                <td className="px-4 py-3 text-xs">{s.items.map((i) => `${i.medicine.brandName} ×${i.quantity}`).join(', ')}</td>
                <td className="px-4 py-3 font-semibold">{hospital.currencySymbol}{s.totalAmount}</td>
                <td className="px-4 py-3 text-right">
                  <a href={`/api/v1/pharmacy/sales/${s.id}/invoice.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium">
                    <Download className="w-3.5 h-3.5" /> PDF
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
