import React, { useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { apiFetch } from '../services/api';
import { ConfirmDialog } from '../components/ui/Dialog';
import { StatusBadge } from '../components/ui/StatusBadge';

interface StaffRow {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  phone: string;
  email: string | null;
  status: string;
  department: { id: string; name: string } | null;
  doctor?: { id: string } | null;
}

const EMPTY = { firstName: '', lastName: '', jobTitle: '', departmentId: '', phone: '', email: '' };

export function StaffPage() {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [removeTarget, setRemoveTarget] = useState<StaffRow | null>(null);
  const [removing, setRemoving] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [s, d] = await Promise.all([
        apiFetch<StaffRow[]>('/staff'),
        apiFetch<typeof departments>('/departments'),
      ]);
      setStaff(s);
      setDepartments(d);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load staff');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm(EMPTY);
    setShowForm(true);
  };

  const openEdit = (s: StaffRow) => {
    setEditingId(s.id);
    setForm({
      firstName: s.firstName,
      lastName: s.lastName,
      jobTitle: s.jobTitle,
      departmentId: s.department?.id || '',
      phone: s.phone,
      email: s.email || '',
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = JSON.stringify({ ...form, departmentId: form.departmentId || undefined });
      if (editingId) {
        await apiFetch(`/staff/${editingId}`, { method: 'PATCH', body });
      } else {
        await apiFetch('/staff', { method: 'POST', body });
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save staff');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = (s: StaffRow) => setRemoveTarget(s);

  const doRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    setError(null);
    try {
      await apiFetch(`/staff/${removeTarget.id}`, { method: 'DELETE' });
      setRemoveTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove staff');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Staff Management</h1>
          <p className="text-sm text-slate-500">Hospital employees, departments, and job roles</p>
        </div>
        <button onClick={openAdd} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
          <Plus className="w-4 h-4" /> Add Staff
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
          <input required placeholder="First Name *" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Last Name *" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Job Title *" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <input required placeholder="Phone *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <div className="md:col-span-3 flex gap-2">
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
              {saving ? 'Saving...' : editingId ? 'Update Staff' : 'Save Staff'}
            </button>
            <button type="button" onClick={() => { setShowForm(false); setEditingId(null); }} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading staff...</div>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Emp ID</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Job Title</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{s.employeeCode}</td>
                  <td className="px-4 py-3 font-medium">{s.firstName} {s.lastName}</td>
                  <td className="px-4 py-3">{s.jobTitle}</td>
                  <td className="px-4 py-3 text-slate-500">{s.department?.name || '-'}</td>
                  <td className="px-4 py-3">{s.phone}</td>
                  <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button onClick={() => openEdit(s)} className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100">
                        <Pencil className="w-3.5 h-3.5 inline" /> Edit
                      </button>
                      <button onClick={() => handleRemove(s)} className="px-2.5 py-1 rounded-md border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50">
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(o) => {
          if (!o && !removing) setRemoveTarget(null);
        }}
        title="Remove staff member?"
        message={
          removeTarget
            ? `Remove ${removeTarget.firstName} ${removeTarget.lastName}${removeTarget.doctor ? ' (and their doctor profile)' : ''}?`
            : ''
        }
        confirmLabel="Remove"
        danger
        busy={removing}
        onConfirm={() => void doRemove()}
      />
    </div>
  );
}