import React, { useEffect, useState } from 'react';
import { Eye, Plus, Search, AlertTriangle } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';

interface Patient {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  gender: string;
  ageYears: number | null;
  bloodGroup: string | null;
  phone: string;
  city: string | null;
  createdAt: string;
}

export function PatientsPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    gender: 'Male',
    ageYears: '',
    bloodGroup: '',
    phone: '',
    city: '',
    address: '',
    allergies: '',
    medicalHistory: '',
  });

  const loadPatients = async (q = search) => {
    setLoading(true);
    try {
      const data = await apiFetch<Patient[]>(`/patients?search=${encodeURIComponent(q)}`);
      setPatients(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patients');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPatients();
  }, []);

  const submitPatient = async (confirmDuplicate = false) => {
    setError(null);
    setDupWarning(null);
    try {
      await apiFetch('/patients', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          ageYears: form.ageYears ? Number(form.ageYears) : undefined,
          confirmDuplicate,
        }),
      });
      setShowForm(false);
      setForm({ firstName: '', lastName: '', gender: 'Male', ageYears: '', bloodGroup: '', phone: '', city: '', address: '', allergies: '', medicalHistory: '' });
      await loadPatients();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDupWarning(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to register patient');
      }
    }
  };

  const viewProfile = async (id: string) => {
    const profile = await apiFetch<Record<string, unknown>>(`/patients/${id}`);
    setSelected(profile);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patient Management</h1>
          <p className="text-sm text-slate-500">Register, search, and view complete patient clinical & billing history</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                loadPatients(e.target.value);
              }}
              placeholder="Search ID, name, phone..."
              className="pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm bg-white w-60"
            />
          </div>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" /> Register Patient
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
      {dupWarning && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>{dupWarning}</span>
          </div>
          <button
            onClick={() => submitPatient(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold shrink-0"
          >
            Confirm & Register Anyway
          </button>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPatient(false);
          }}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <input required placeholder="First Name *" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input required placeholder="Last Name *" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>
          <input type="number" placeholder="Age (Years)" value={form.ageYears} onChange={(e) => setForm({ ...form, ageYears: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input required placeholder="Phone *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Blood Group (e.g. O+)" value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Allergies" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Medical History" value={form.medicalHistory} onChange={(e) => setForm({ ...form, medicalHistory: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <div className="md:col-span-3 flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Patient</button>
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
          </div>
        </form>
      )}

      {selected && (
        <div className="bg-white rounded-xl border border-medical-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">
              {String(selected.firstName)} {String(selected.lastName)} ({String(selected.patientCode)})
            </h2>
            <button onClick={() => setSelected(null)} className="text-xs text-slate-500 hover:text-slate-800">Close</button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-slate-600">
            <div><span className="font-semibold">Phone:</span> {String(selected.phone)}</div>
            <div><span className="font-semibold">Gender/Age:</span> {String(selected.gender)} / {String(selected.ageYears ?? 'N/A')}</div>
            <div><span className="font-semibold">Blood Group:</span> {String(selected.bloodGroup || '-')}</div>
            <div><span className="font-semibold">Allergies:</span> {String(selected.allergies || 'None')}</div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 border">Appointments: {(selected.appointments as unknown[])?.length ?? 0}</div>
            <div className="p-2.5 rounded-lg bg-slate-50 border">Consultations: {(selected.consultations as unknown[])?.length ?? 0}</div>
            <div className="p-2.5 rounded-lg bg-slate-50 border">Admissions: {(selected.admissions as unknown[])?.length ?? 0}</div>
            <div className="p-2.5 rounded-lg bg-slate-50 border">Lab Orders: {(selected.labOrders as unknown[])?.length ?? 0}</div>
            <div className="p-2.5 rounded-lg bg-slate-50 border">Invoices: {(selected.invoices as unknown[])?.length ?? 0}</div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Patient ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Gender / Age</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">City</th>
              <th className="px-4 py-3 text-right">Profile</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading patients...</td></tr>
            ) : patients.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No patients found.</td></tr>
            ) : (
              patients.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{p.patientCode}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{p.firstName} {p.lastName}</td>
                  <td className="px-4 py-3 text-slate-600">{p.gender} • {p.ageYears ?? '-'} yrs</td>
                  <td className="px-4 py-3 text-slate-600">{p.phone}</td>
                  <td className="px-4 py-3 text-slate-500">{p.city || '-'}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => viewProfile(p.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium hover:bg-slate-100">
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
