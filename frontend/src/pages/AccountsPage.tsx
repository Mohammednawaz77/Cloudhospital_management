import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

export function AccountsPage() {
  const { hospital } = useAuth();
  const [expenses, setExpenses] = useState<Array<{ id: string; expenseCode: string; category: string; description: string; amount: string; incurredAt: string }>>([]);
  const [form, setForm] = useState({ category: 'Utilities', description: '', amount: '', incurredAt: new Date().toISOString().slice(0, 10) });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    try {
      setExpenses(await apiFetch<typeof expenses>('/billing/expenses'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load expenses');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await apiFetch('/billing/expenses', {
        method: 'POST',
        body: JSON.stringify({ ...form, amount: Number(form.amount) }),
      });
      setForm({ category: 'Utilities', description: '', amount: '', incurredAt: new Date().toISOString().slice(0, 10) });
      setMessage('Expense recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record expense');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Accounts & Expenses</h1>
        <p className="text-sm text-slate-500">Record and track hospital operational expenses</p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      )}
      {message && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>
      )}

      <form onSubmit={handleCreate} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3">
        <input required placeholder="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
        <input required placeholder="Description *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="md:col-span-2 px-3 py-2 rounded-lg border text-sm" />
        <input required type="number" step="0.01" placeholder="Amount *" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold disabled:opacity-60">
          <Plus className="w-4 h-4" /> {busy ? 'Adding…' : 'Add Expense'}
        </button>
      </form>

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {expenses.map((ex) => (
              <tr key={ex.id}>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{ex.expenseCode}</td>
                <td className="px-4 py-3 text-xs">{new Date(ex.incurredAt).toLocaleDateString()}</td>
                <td className="px-4 py-3">{ex.category}</td>
                <td className="px-4 py-3">{ex.description}</td>
                <td className="px-4 py-3 font-semibold">{hospital.currencySymbol}{ex.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
