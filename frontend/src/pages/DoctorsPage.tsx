import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Stethoscope } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { formatDoctorName } from '../utils/doctorName';

interface DoctorRow {
  id: string;
  registrationNumber: string;
  specialization: string;
  qualification: string;
  consultationFee: string;
  isAvailable: boolean;
  staff: { firstName: string; lastName: string; phone: string };
  department: { id: string; name: string };
}

interface StaffOption {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  status: string;
  doctor?: { id: string } | null;
}

interface DeptOption {
  id: string;
  name: string;
}

const EMPTY = { staffId: '', departmentId: '', registrationNumber: '', specialization: '', qualification: '', consultationFee: '' };

export function DoctorsPage() {
  const { hospital, hasPermission } = useAuth();
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [departments, setDepartments] = useState<DeptOption[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [d, s, dep] = await Promise.all([
        apiFetch<DoctorRow[]>('/doctors'),
        hasPermission('staff:manage') ? apiFetch<StaffOption[]>('/staff') : Promise.resolve([] as StaffOption[]),
        apiFetch<DeptOption[]>('/departments'),
      ]);
      setDoctors(d);
      setStaff(s);
      setDepartments(dep);
      if (dep.length > 0) {
        setForm((prev) => (prev.departmentId ? prev : { ...prev, departmentId: dep[0].id }));
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load doctors');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const availableStaff = staff.filter((s) => s.status === 'ACTIVE' && !s.doctor);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...EMPTY, departmentId: departments[0]?.id || '' });
    setShowForm(true);
  };

  const openEdit = (d: DoctorRow) => {
    setEditingId(d.id);
    setForm({
      staffId: '',
      departmentId: d.department.id,
      registrationNumber: d.registrationNumber || '',
      specialization: d.specialization,
      qualification: d.qualification,
      consultationFee: String(d.consultationFee),
    });
    setShowForm(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        await apiFetch(`/doctors/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            departmentId: form.departmentId,
            registrationNumber: form.registrationNumber || undefined,
            specialization: form.specialization,
            qualification: form.qualification,
            consultationFee: Number(form.consultationFee),
          }),
        });
      } else {
        await apiFetch('/doctors', {
          method: 'POST',
          body: JSON.stringify({
            staffId: form.staffId,
            departmentId: form.departmentId,
            registrationNumber: form.registrationNumber || undefined,
            specialization: form.specialization,
            qualification: form.qualification,
            consultationFee: Number(form.consultationFee),
          }),
        });
      }
      setShowForm(false);
      setEditingId(null);
      setForm({ ...EMPTY, departmentId: form.departmentId });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save doctor');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Doctors</h1>
          <p className="text-sm text-slate-500">Medical staff profiles, specializations, and consultation fees</p>
        </div>
        {hasPermission('doctors:manage') && (
          <button onClick={openAdd} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            <Plus className="w-4 h-4" /> Add Doctor
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
          {!editingId && (
            <select
              required
              value={form.staffId}
              onChange={(e) => setForm({ ...form, staffId: e.target.value })}
              className="px-3 py-2 rounded-lg border text-sm bg-white"
            >
              <option value="">Select Staff Member *</option>
              {availableStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.firstName} {s.lastName} ({s.employeeCode})
                </option>
              ))}
            </select>
          )}
          <select
            required
            value={form.departmentId}
            onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
            className="px-3 py-2 rounded-lg border text-sm bg-white"
          >
            <option value="">Select Department *</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <input
            placeholder="Registration No (optional)"
            value={form.registrationNumber}
            onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
            className="px-3 py-2 rounded-lg border text-sm"
          />
          <input
            required
            placeholder="Specialization *"
            value={form.specialization}
            onChange={(e) => setForm({ ...form, specialization: e.target.value })}
            className="px-3 py-2 rounded-lg border text-sm"
          />
          <input
            required
            placeholder="Qualification *"
            value={form.qualification}
            onChange={(e) => setForm({ ...form, qualification: e.target.value })}
            className="px-3 py-2 rounded-lg border text-sm"
          />
          <input
            required
            type="number"
            min="0"
            placeholder="Consultation Fee *"
            value={form.consultationFee}
            onChange={(e) => setForm({ ...form, consultationFee: e.target.value })}
            className="px-3 py-2 rounded-lg border text-sm"
          />
          {!editingId && availableStaff.length === 0 && (
            <div className="md:col-span-3 text-xs text-amber-600">
              No eligible staff found. Add a staff member first in Staff Management.
            </div>
          )}
          <div className="md:col-span-3 flex gap-2">
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
              {saving ? 'Saving...' : editingId ? 'Update Doctor' : 'Save Doctor'}
            </button>
            <button type="button" onClick={() => { setShowForm(false); setEditingId(null); }} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-400">Loading doctors...</div>
      ) : doctors.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">No doctors yet. Add a staff member, then add a doctor here.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctors.map((d) => (
            <div key={d.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-medical-50 text-medical-600 flex items-center justify-center">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-slate-900">{formatDoctorName(d.staff.firstName, d.staff.lastName)}</div>
                  <div className="text-xs text-medical-700 font-medium">{d.specialization} • {d.department.name}</div>
                </div>
              </div>
              <div className="text-xs text-slate-600 pt-2 space-y-1">
                <div><span className="font-semibold">Qualification:</span> {d.qualification}</div>
                <div><span className="font-semibold">Reg No:</span> {d.registrationNumber || '-'}</div>
                <div><span className="font-semibold">Consultation Fee:</span> {hospital.currencySymbol}{d.consultationFee}</div>
                <div><span className="font-semibold">Phone:</span> {d.staff.phone}</div>
              </div>
              {hasPermission('doctors:manage') && (
                <div className="pt-2">
                  <button onClick={() => openEdit(d)} className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100">
                    <Pencil className="w-3.5 h-3.5 inline" /> Edit
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}