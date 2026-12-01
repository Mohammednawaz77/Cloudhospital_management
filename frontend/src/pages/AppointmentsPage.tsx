import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Plus, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';

interface Appointment {
  id: string;
  appointmentCode: string;
  scheduledAt: string;
  status: string;
  reason: string | null;
  patient: { patientCode: string; firstName: string; lastName: string; phone: string };
  doctor: { staff: { firstName: string; lastName: string } };
  department: { name: string };
}

export function AppointmentsPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; departmentId: string; staff: { firstName: string; lastName: string }; specialization: string }>>([]);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({ patientId: '', doctorId: '', scheduledAt: '', reason: '' });

  const loadAll = async () => {
    try {
      const [appts, pats, docs] = await Promise.all([
        apiFetch<Appointment[]>('/appointments'),
        apiFetch<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>('/patients'),
        apiFetch<Array<{ id: string; departmentId: string; staff: { firstName: string; lastName: string }; specialization: string }>>('/doctors'),
      ]);
      setAppointments(appts);
      setPatients(pats);
      setDoctors(docs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load appointments');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const doc = doctors.find((d) => d.id === form.doctorId);
    if (!doc) return;
    try {
      await apiFetch('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: form.patientId,
          doctorId: form.doctorId,
          departmentId: doc.departmentId,
          scheduledAt: form.scheduledAt || new Date().toISOString(),
          reason: form.reason,
        }),
      });
      setShowForm(false);
      setForm({ patientId: '', doctorId: '', scheduledAt: '', reason: '' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to book appointment');
    }
  };

  const updateStatus = async (id: string, status: string) => {
    await apiFetch(`/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Appointments</h1>
          <p className="text-sm text-slate-500">Schedule, check-in, and manage patient appointments</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
          <Plus className="w-4 h-4" /> Book Appointment
        </button>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {showForm && (
        <form onSubmit={handleBook} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-4">
          <select required value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient *</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
          <select required value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Doctor *</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>Dr. {d.staff.firstName} {d.staff.lastName} ({d.specialization})</option>)}
          </select>
          <input required type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Reason / Visit Type" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <div className="md:col-span-4 flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Confirm Booking</button>
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Doctor & Dept</th>
              <th className="px-4 py-3">Scheduled</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {appointments.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{a.appointmentCode}</td>
                <td className="px-4 py-3 font-medium">{a.patient.firstName} {a.patient.lastName} <span className="text-xs text-slate-400">({a.patient.patientCode})</span></td>
                <td className="px-4 py-3">Dr. {a.doctor.staff.firstName} {a.doctor.staff.lastName} <span className="text-xs text-slate-500">• {a.department.name}</span></td>
                <td className="px-4 py-3 text-xs text-slate-600 flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {new Date(a.scheduledAt).toLocaleString()}</td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">{a.status}</span></td>
                <td className="px-4 py-3 text-right space-x-1">
                  {a.status === 'SCHEDULED' && (
                    <>
                      <button onClick={() => updateStatus(a.id, 'CHECKED_IN')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Check In
                      </button>
                      <button onClick={() => updateStatus(a.id, 'CANCELLED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100">
                        <XCircle className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
