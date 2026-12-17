import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../services/api';

export function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Array<{ id: string; code: string; name: string; contactPerson: string | null; phone: string; gstNumber: string | null; purchaseOrders: Array<{ id: string }> }>>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', contactPerson: '', phone: '', gstNumber: '' });

  const loadAll = async () => {
    setSuppliers(await apiFetch<typeof suppliers>('/inventory/suppliers'));
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/inventory/suppliers', { method: 'POST', body: JSON.stringify(form) });
    setShowForm(false);
    setForm({ code: '', name: '', contactPerson: '', phone: '', gstNumber: '' });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Suppliers</h1>
          <p className="text-sm text-slate-500">Medical & pharmaceutical vendors and purchase history</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
          <Plus className="w-4 h-4" /> Add Supplier
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
          <input required placeholder="Supplier Code *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Supplier Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Phone *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="GST Number" value={form.gstNumber} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Supplier</button>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">PO Count</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {suppliers.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{s.code}</td>
                <td className="px-4 py-3 font-medium">{s.name}</td>
                <td className="px-4 py-3">{s.contactPerson || '-'}</td>
                <td className="px-4 py-3">{s.phone}</td>
                <td className="px-4 py-3">{s.purchaseOrders.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
