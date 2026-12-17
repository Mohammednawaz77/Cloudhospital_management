import React, { useEffect, useState } from 'react';
import { PackagePlus } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

export function InventoryPage() {
  const { hasPermission } = useAuth();
  const [batches, setBatches] = useState<Array<{ id: string; batchNumber: string; expiryDate: string; quantityOnHand: number; purchasePrice: string; sellingPrice: string; medicine: { code: string; brandName: string; reorderLevel: number } }>>([]);
  const [movements, setMovements] = useState<Array<{ id: string; movementType: string; quantityDelta: number; balanceAfter: number; notes: string | null; createdAt: string; medicine: { brandName: string }; batch: { batchNumber: string } }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [medicines, setMedicines] = useState<Array<{ id: string; brandName: string }>>([]);
  const [showReceive, setShowReceive] = useState(false);
  const [form, setForm] = useState({ supplierId: '', medicineId: '', batchNumber: '', expiryDate: '', quantity: '50', purchasePrice: '10', sellingPrice: '15' });
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    const [b, m, s, meds] = await Promise.all([
      apiFetch<typeof batches>('/inventory/batches'),
      apiFetch<typeof movements>('/inventory/movements'),
      apiFetch<typeof suppliers>('/inventory/suppliers'),
      apiFetch<typeof medicines>('/pharmacy/medicines'),
    ]);
    setBatches(b);
    setMovements(m);
    setSuppliers(s);
    setMedicines(meds);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/inventory/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: form.supplierId,
          items: [{
            medicineId: form.medicineId,
            batchNumber: form.batchNumber,
            expiryDate: form.expiryDate,
            quantity: Number(form.quantity),
            purchasePrice: Number(form.purchasePrice),
            sellingPrice: Number(form.sellingPrice),
          }],
        }),
      });
      setShowReceive(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to receive purchase');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Inventory & Stock Ledger</h1>
          <p className="text-sm text-slate-500">Batch-level stock, expiry tracking, and immutable movement ledger</p>
        </div>
        {hasPermission('inventory:write') && (
          <button onClick={() => setShowReceive((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            <PackagePlus className="w-4 h-4" /> Receive Purchase Stock
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {showReceive && (
        <form onSubmit={handleReceive} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3">
          <select required value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Supplier *</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select required value={form.medicineId} onChange={(e) => setForm({ ...form, medicineId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Medicine *</option>
            {medicines.map((m) => <option key={m.id} value={m.id}>{m.brandName}</option>)}
          </select>
          <input required placeholder="Batch Number *" value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" min="1" placeholder="Qty" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" step="0.01" placeholder="Purchase Price" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" step="0.01" placeholder="Selling Price" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Record Purchase</button>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Batch Stock Levels (FEFO Order)</div>
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Medicine</th>
              <th className="px-4 py-3">Batch</th>
              <th className="px-4 py-3">Expiry</th>
              <th className="px-4 py-3">On Hand</th>
              <th className="px-4 py-3">Selling Price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {batches.map((b) => (
              <tr key={b.id}>
                <td className="px-4 py-3 font-medium">{b.medicine.brandName} <span className="text-xs text-slate-400">({b.medicine.code})</span></td>
                <td className="px-4 py-3 font-mono text-xs">{b.batchNumber}</td>
                <td className="px-4 py-3 text-xs">{new Date(b.expiryDate).toLocaleDateString()}</td>
                <td className="px-4 py-3 font-semibold">{b.quantityOnHand}</td>
                <td className="px-4 py-3">₹{b.sellingPrice}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Stock Movement Ledger</div>
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Medicine / Batch</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Delta</th>
              <th className="px-4 py-3">Balance After</th>
              <th className="px-4 py-3">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {movements.map((mv) => (
              <tr key={mv.id}>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(mv.createdAt).toLocaleString()}</td>
                <td className="px-4 py-3">{mv.medicine.brandName} ({mv.batch.batchNumber})</td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-mono">{mv.movementType}</span></td>
                <td className={`px-4 py-3 font-semibold ${mv.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'}`}>{mv.quantityDelta > 0 ? `+${mv.quantityDelta}` : mv.quantityDelta}</td>
                <td className="px-4 py-3 font-semibold">{mv.balanceAfter}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{mv.notes || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
