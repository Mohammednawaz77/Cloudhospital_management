import React, { useEffect, useState } from 'react';
import { BedDouble, Download, Plus } from 'lucide-react';
import { apiFetch } from '../services/api';

interface Ward {
  id: string;
  name: string;
  wardType: string;
  dailyRate: string;
  beds: Array<{
    id: string;
    bedNumber: string;
    status: string;
    allocations: Array<{ admission: { admissionNumber: string; patient: { firstName: string; lastName: string; patientCode: string } } }>;
  }>;
}

interface Admission {
  id: string;
  admissionNumber: string;
  status: string;
  admittedAt: string;
  dischargedAt: string | null;
  admissionReason: string;
  patient: { firstName: string; lastName: string; patientCode: string };
  attendingDoc: { staff: { firstName: string; lastName: string } };
  bedAllocations: Array<{ bed: { bedNumber: string; ward: { name: string } } }>;
}

export function IpdPage() {
  const [wards, setWards] = useState<Ward[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; staff: { firstName: string; lastName: string } }>>([]);
  const [showAdmit, setShowAdmit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ patientId: '', attendingDocId: '', bedId: '', admissionReason: '' });

  const loadAll = async () => {
    const [w, a, p, d] = await Promise.all([
      apiFetch<Ward[]>('/ipd/wards'),
      apiFetch<Admission[]>('/ipd/admissions'),
      apiFetch<typeof patients>('/patients'),
      apiFetch<typeof doctors>('/doctors'),
    ]);
    setWards(w);
    setAdmissions(a);
    setPatients(p);
    setDoctors(d);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const availableBeds = wards.flatMap((w) =>
    w.beds.filter((b) => b.status === 'AVAILABLE').map((b) => ({ id: b.id, label: `${w.name} — Bed ${b.bedNumber}` })),
  );

  const handleAdmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/ipd/admissions', { method: 'POST', body: JSON.stringify(form) });
      setShowAdmit(false);
      setForm({ patientId: '', attendingDocId: '', bedId: '', admissionReason: '' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admission failed');
    }
  };

  const handleDischarge = async (id: string) => {
    const summary = window.prompt('Enter discharge summary & follow-up instructions:');
    if (!summary) return;
    await apiFetch(`/ipd/admissions/${id}/discharge`, {
      method: 'POST',
      body: JSON.stringify({ dischargeSummary: summary }),
    });
    await loadAll();
  };

  const handleAddNote = async (id: string) => {
    const content = window.prompt('Enter doctor round / nursing note:');
    if (!content) return;
    await apiFetch(`/ipd/admissions/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ noteType: 'NURSING_NOTE', content }),
    });
    alert('Clinical note saved.');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">IPD & Ward Management</h1>
          <p className="text-sm text-slate-500">Live bed availability, admissions, rounds, and discharge summaries</p>
        </div>
        <button onClick={() => setShowAdmit((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
          <Plus className="w-4 h-4" /> Admit Patient
        </button>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {showAdmit && (
        <form onSubmit={handleAdmit} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-4">
          <select required value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient *</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
          <select required value={form.attendingDocId} onChange={(e) => setForm({ ...form, attendingDocId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Attending Doctor *</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>Dr. {d.staff.firstName} {d.staff.lastName}</option>)}
          </select>
          <select required value={form.bedId} onChange={(e) => setForm({ ...form, bedId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Available Bed *</option>
            {availableBeds.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
          <input required placeholder="Admission Reason / Diagnosis *" value={form.admissionReason} onChange={(e) => setForm({ ...form, admissionReason: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <div className="md:col-span-2 flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Confirm Admission</button>
            <button type="button" onClick={() => setShowAdmit(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {wards.map((w) => (
          <div key={w.id} className="bg-white rounded-xl border p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-900">{w.name} <span className="text-xs text-slate-500">({w.wardType})</span></div>
              <span className="text-xs text-slate-500">Rate: ₹{w.dailyRate}/day</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {w.beds.map((b) => {
                const occ = b.allocations[0]?.admission;
                return (
                  <div key={b.id} className={`p-2.5 rounded-lg border text-xs ${b.status === 'AVAILABLE' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                    <div className="font-semibold flex items-center gap-1"><BedDouble className="w-3.5 h-3.5" /> {b.bedNumber}</div>
                    <div className="truncate mt-0.5">{occ ? `${occ.patient.firstName} ${occ.patient.lastName}` : 'Available'}</div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Admission No</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Ward / Bed</th>
              <th className="px-4 py-3">Doctor</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {admissions.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{a.admissionNumber}</td>
                <td className="px-4 py-3 font-medium">{a.patient.firstName} {a.patient.lastName} ({a.patient.patientCode})</td>
                <td className="px-4 py-3 text-xs">{a.bedAllocations[0] ? `${a.bedAllocations[0].bed.ward.name} / ${a.bedAllocations[0].bed.bedNumber}` : 'Released'}</td>
                <td className="px-4 py-3">Dr. {a.attendingDoc.staff.firstName} {a.attendingDoc.staff.lastName}</td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-xs bg-slate-100">{a.status}</span></td>
                <td className="px-4 py-3 text-right space-x-1">
                  {a.status === 'ADMITTED' && (
                    <>
                      <button onClick={() => handleAddNote(a.id)} className="px-2 py-1 rounded border text-xs hover:bg-slate-50">+ Note</button>
                      <button onClick={() => handleDischarge(a.id)} className="px-2 py-1 rounded bg-amber-50 text-amber-800 text-xs font-medium hover:bg-amber-100">Discharge</button>
                    </>
                  )}
                  <a href={`/api/v1/ipd/admissions/${a.id}/discharge-summary.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100">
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
