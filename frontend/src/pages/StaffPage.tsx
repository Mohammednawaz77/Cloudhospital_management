import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../services/api';

export function StaffPage() {
  const [staff, setStaff] = useState<Array<{ id: string; employeeCode: string; firstName: string; lastName: string; jobTitle: string; phone: string; status: string; department: { name: string } | null }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', jobTitle: '', departmentId: '', phone: '', email: '' });

  const loadAll = async () => {
    const [s, d] = await Promise.all([
      apiFetch<typeof staff>('/staff'),
      apiFetch<typeof departments>('/departments'),
    ]);
    setStaff(s);
    setDepartments(d);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/staff', {
      method: 'POST',
      body: JSON.stringify({ ...form, departmentId: form.departmentId || undefined }),
    });
    setShowForm(false);
    setForm({ firstName: '', lastName: '', jobTitle: '', departmentId: '', phone: '', email: '' });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Staff Management</h1>
          <p className="text-sm text-slate-500">Hospital employees, departments, and job roles</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
          <Plus className="w-4 h-4" /> Add Staff
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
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
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Staff</button>
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Emp ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Job Title</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Status</th>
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
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-xs bg-emerald-50 text-emerald-700">{s.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
