import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, BedDouble, Download, HeartPulse, Plus } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { PromptDialog } from '../components/ui/Dialog';

interface Ward {
  id: string;
  name: string;
  wardType: string;
  dailyRate: string;
  beds: Array<{
    id: string;
    bedNumber: string;
    roomNumber: string | null;
    bedCategory: string | null;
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

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

export function IpdPage() {
  const { user, hasPermission } = useAuth();
  const canWrite = hasPermission('ipd:write');
  const canDischarge = user?.roles.some((r) => ['DOCTOR', 'SUPER_ADMIN', 'HOSPITAL_MANAGER'].includes(r)) ?? false;

  const [wards, setWards] = useState<Ward[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; staff: { firstName: string; lastName: string } }>>([]);
  const [showAdmit, setShowAdmit] = useState(false);
  const [careAdm, setCareAdm] = useState<Record<string, any> | null>(null);
  const [transferAdmId, setTransferAdmId] = useState<string | null>(null);
  const [transferBedId, setTransferBedId] = useState('');
  const [dischargeTargetId, setDischargeTargetId] = useState<string | null>(null);
  const [discharging, setDischarging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [setupMsg, setSetupMsg] = useState<string | null>(null);
  const [wardForm, setWardForm] = useState({ code: '', name: '', wardType: 'GENERAL', floor: '', dailyRate: '' });
  const [bedForm, setBedForm] = useState<Record<string, { bedNumber: string; roomNumber: string; bedCategory: string }>>({});

  const [form, setForm] = useState({ patientId: '', attendingDocId: '', bedId: '', admissionReason: '' });
  const [vitalForm, setVitalForm] = useState({ temperature: '', bloodPressure: '', pulseRate: '', spo2: '' });
  const [nurseNote, setNurseNote] = useState({ shift: 'Morning', note: '' });
  const [marForm, setMarForm] = useState({ medicineName: '', dosage: '', route: 'Oral' });

  const loadAll = async () => {
    try {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load IPD data');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const availableBeds = wards.flatMap((w) =>
    w.beds
      .filter((b) => b.status === 'AVAILABLE')
      .map((b) => ({ id: b.id, label: `${w.name}${b.roomNumber ? ` (${b.roomNumber})` : ''} — Bed ${b.bedNumber}` })),
  );

  const handleCreateWard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupMsg(null);
    try {
      await apiFetch('/ipd/wards', {
        method: 'POST',
        body: JSON.stringify({
          code: wardForm.code,
          name: wardForm.name,
          wardType: wardForm.wardType,
          floor: wardForm.floor || undefined,
          dailyRate: wardForm.dailyRate ? Number(wardForm.dailyRate) : 0,
        }),
      });
      setWardForm({ code: '', name: '', wardType: 'GENERAL', floor: '', dailyRate: '' });
      setSetupMsg('Ward created. Add beds to it below.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create ward');
    }
  };

  const handleCreateBed = async (e: React.FormEvent, wardId: string) => {
    e.preventDefault();
    setError(null);
    setSetupMsg(null);
    const bf = bedForm[wardId] || { bedNumber: '', roomNumber: '', bedCategory: '' };
    try {
      await apiFetch('/ipd/beds', {
        method: 'POST',
        body: JSON.stringify({
          wardId,
          bedNumber: bf.bedNumber,
          roomNumber: bf.roomNumber || undefined,
          bedCategory: bf.bedCategory || undefined,
        }),
      });
      setBedForm((prev) => ({ ...prev, [wardId]: { bedNumber: '', roomNumber: '', bedCategory: '' } }));
      setSetupMsg('Bed added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add bed');
    }
  };

  const handleBedStatus = async (bedId: string, status: string) => {
    setError(null);
    setSetupMsg(null);
    try {
      await apiFetch(`/ipd/beds/${bedId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setSetupMsg('Bed status updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update bed status');
    }
  };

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

  const openCareDrawer = async (admId: string) => {
    setError(null);
    try {
      const details = await apiFetch<Record<string, any>>(`/ipd/admissions/${admId}`);
      setCareAdm(details);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admission care records');
    }
  };

  const handleSaveVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!careAdm) return;
    await apiFetch(`/ipd/admissions/${careAdm.id}/vitals`, {
      method: 'POST',
      body: JSON.stringify({
        temperature: vitalForm.temperature || undefined,
        bloodPressure: vitalForm.bloodPressure || undefined,
        pulseRate: vitalForm.pulseRate ? Number(vitalForm.pulseRate) : undefined,
        spo2: vitalForm.spo2 ? Number(vitalForm.spo2) : undefined,
      }),
    });
    setVitalForm({ temperature: '', bloodPressure: '', pulseRate: '', spo2: '' });
    await openCareDrawer(careAdm.id);
  };

  const handleSaveNurseNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!careAdm) return;
    await apiFetch(`/ipd/admissions/${careAdm.id}/nursing-notes`, {
      method: 'POST',
      body: JSON.stringify(nurseNote),
    });
    setNurseNote({ shift: 'Morning', note: '' });
    await openCareDrawer(careAdm.id);
  };

  const handleSaveMar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!careAdm) return;
    await apiFetch(`/ipd/admissions/${careAdm.id}/mar`, {
      method: 'POST',
      body: JSON.stringify(marForm),
    });
    setMarForm({ medicineName: '', dosage: '', route: 'Oral' });
    await openCareDrawer(careAdm.id);
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferAdmId || !transferBedId) return;
    setError(null);
    try {
      await apiFetch(`/ipd/admissions/${transferAdmId}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ newBedId: transferBedId }),
      });
      setTransferAdmId(null);
      setTransferBedId('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bed transfer failed');
    }
  };

  const handleDischarge = (id: string) => setDischargeTargetId(id);

  const doDischarge = async (summary: string) => {
    const id = dischargeTargetId;
    if (!id || discharging) return;
    setDischarging(true);
    setError(null);
    try {
      await apiFetch(`/ipd/admissions/${id}/discharge`, {
        method: 'POST',
        body: JSON.stringify({ dischargeSummary: summary }),
      });
      setDischargeTargetId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discharge failed');
    } finally {
      setDischarging(false);
    }
  };

  const bedColor = (status: string) => {
    if (status === 'OCCUPIED') return 'bg-red-50 border-red-200 text-red-800';
    if (status === 'RESERVED') return 'bg-amber-50 border-amber-200 text-amber-800';
    if (status === 'MAINTENANCE') return 'bg-slate-100 border-slate-300 text-slate-600';
    return 'bg-emerald-50 border-emerald-200 text-emerald-800';
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">IPD, Wards & Nursing Care</h1>
          <p className="text-sm text-slate-500">
            Bed allocation, transfers, vitals, nursing notes, MAR, and discharge summaries
          </p>
        </div>
        {canWrite && (
          <div className="flex gap-2">
            <button
              onClick={() => setShowSetup((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              <BedDouble className="w-4 h-4" /> Ward &amp; Bed Setup
            </button>
            <button
              onClick={() => setShowAdmit((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> Admit Patient
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
      {setupMsg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{setupMsg}</div>}

      {showSetup && canWrite && (
        <div className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
          <div className="font-semibold text-slate-800">Ward &amp; Bed Setup</div>
          <form onSubmit={handleCreateWard} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
            <input required placeholder="Code (e.g. WARD-SPC) *" value={wardForm.code} onChange={(e) => setWardForm({ ...wardForm, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input required placeholder="Ward Name *" value={wardForm.name} onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <select value={wardForm.wardType} onChange={(e) => setWardForm({ ...wardForm, wardType: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
              {['GENERAL', 'PRIVATE', 'SEMI_PRIVATE', 'ICU', 'SPECIAL', 'EMERGENCY', 'FEMALE', 'MALE'].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <input placeholder="Floor (optional)" value={wardForm.floor} onChange={(e) => setWardForm({ ...wardForm, floor: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input type="number" min="0" placeholder="Daily Rate" value={wardForm.dailyRate} onChange={(e) => setWardForm({ ...wardForm, dailyRate: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Add Ward</button>
          </form>

          <div className="space-y-3 pt-2 border-t">
            {wards.map((w) => {
              const bf = bedForm[w.id] || { bedNumber: '', roomNumber: '', bedCategory: '' };
              return (
                <div key={w.id} className="rounded-lg border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-medium text-slate-800">
                      {w.name} <span className="text-xs text-slate-500">({w.wardType}) • {w.beds.length} beds</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {w.beds.map((b) => (
                      <span key={b.id} className={`px-2 py-0.5 rounded text-xs border inline-flex items-center gap-1 ${bedColor(b.status)}`}>
                        {b.bedNumber}
                        {b.status === 'OCCUPIED' ? (
                          <span className="text-[10px]">(Occupied)</span>
                        ) : (
                          <select
                            value={b.status}
                            onChange={(e) => handleBedStatus(b.id, e.target.value)}
                            className="text-[10px] bg-transparent border-none outline-none cursor-pointer"
                          >
                            <option value="AVAILABLE">Available</option>
                            <option value="RESERVED">Reserved</option>
                            <option value="MAINTENANCE">Maintenance</option>
                          </select>
                        )}
                      </span>
                    ))}
                  </div>
                  <form onSubmit={(e) => handleCreateBed(e, w.id)} className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end">
                    <input required placeholder="Bed No *" value={bf.bedNumber} onChange={(e) => setBedForm((prev) => ({ ...prev, [w.id]: { ...bf, bedNumber: e.target.value } }))} className="px-2.5 py-1.5 rounded border text-xs" />
                    <input placeholder="Room (optional)" value={bf.roomNumber} onChange={(e) => setBedForm((prev) => ({ ...prev, [w.id]: { ...bf, roomNumber: e.target.value } }))} className="px-2.5 py-1.5 rounded border text-xs" />
                    <input placeholder="Category (e.g. General/Special)" value={bf.bedCategory} onChange={(e) => setBedForm((prev) => ({ ...prev, [w.id]: { ...bf, bedCategory: e.target.value } }))} className="px-2.5 py-1.5 rounded border text-xs" />
                    <button type="submit" className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-semibold">Add Bed</button>
                  </form>
                </div>
              );
            })}
          </div>
        </div>
      )}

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

      {transferAdmId && (
        <form onSubmit={handleTransfer} className="bg-white rounded-xl border border-amber-300 p-4 shadow-sm flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-slate-800">Transfer Bed:</span>
          <select required value={transferBedId} onChange={(e) => setTransferBedId(e.target.value)} className="px-3 py-1.5 rounded-lg border text-sm bg-white">
            <option value="">Select Target Available Bed...</option>
            {availableBeds.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold">Confirm Transfer</button>
          <button type="button" onClick={() => setTransferAdmId(null)} className="px-3 py-1.5 rounded-lg border text-xs">Cancel</button>
        </form>
      )}

      {careAdm && (
        <div className="bg-white rounded-xl border border-medical-300 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900">
                Nursing & Clinical Care — {careAdm.admissionNumber} ({careAdm.patient?.firstName} {careAdm.patient?.lastName})
              </h3>
              <p className="text-xs text-slate-500">Vitals, shift nursing notes, and Medication Administration Record (MAR)</p>
            </div>
            <button onClick={() => setCareAdm(null)} className="text-xs text-slate-500 hover:text-slate-800">Close</button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form onSubmit={handleSaveVitals} className="p-3 rounded-lg bg-slate-50 border space-y-2">
              <div className="font-semibold text-xs text-slate-700">Record Vitals</div>
              <input placeholder="Temp (e.g. 98.6°F)" value={vitalForm.temperature} onChange={(e) => setVitalForm({ ...vitalForm, temperature: e.target.value })} className="w-full px-2.5 py-1.5 rounded border text-xs bg-white" />
              <input placeholder="BP (e.g. 120/80)" value={vitalForm.bloodPressure} onChange={(e) => setVitalForm({ ...vitalForm, bloodPressure: e.target.value })} className="w-full px-2.5 py-1.5 rounded border text-xs bg-white" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" placeholder="Pulse" value={vitalForm.pulseRate} onChange={(e) => setVitalForm({ ...vitalForm, pulseRate: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs bg-white" />
                <input type="number" placeholder="SpO2 %" value={vitalForm.spo2} onChange={(e) => setVitalForm({ ...vitalForm, spo2: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs bg-white" />
              </div>
              <button type="submit" className="w-full py-1.5 rounded bg-medical-600 text-white text-xs font-semibold">Save Vitals</button>
              <div className="text-[11px] text-slate-600 space-y-1 max-h-24 overflow-y-auto pt-1">
                {(careAdm.vitalRecords || []).map((v: any) => (
                  <div key={v.id}>BP {v.bloodPressure || '-'} • T {v.temperature || '-'} • SpO2 {v.spo2 ?? '-'}%</div>
                ))}
              </div>
            </form>

            <form onSubmit={handleSaveNurseNote} className="p-3 rounded-lg bg-slate-50 border space-y-2">
              <div className="font-semibold text-xs text-slate-700">Shift Nursing Note</div>
              <select value={nurseNote.shift} onChange={(e) => setNurseNote({ ...nurseNote, shift: e.target.value })} className="w-full px-2.5 py-1.5 rounded border text-xs bg-white">
                <option value="Morning">Morning Shift</option>
                <option value="Evening">Evening Shift</option>
                <option value="Night">Night Shift</option>
              </select>
              <textarea required placeholder="Nursing observation / care note *" value={nurseNote.note} onChange={(e) => setNurseNote({ ...nurseNote, note: e.target.value })} className="w-full px-2.5 py-1.5 rounded border text-xs bg-white" rows={2} />
              <button type="submit" className="w-full py-1.5 rounded bg-medical-600 text-white text-xs font-semibold">Add Nursing Note</button>
              <div className="text-[11px] text-slate-600 space-y-1 max-h-24 overflow-y-auto pt-1">
                {(careAdm.nursingNotes || []).map((n: any) => (
                  <div key={n.id}><span className="font-semibold">[{n.shift}]</span> {n.note}</div>
                ))}
              </div>
            </form>

            <form onSubmit={handleSaveMar} className="p-3 rounded-lg bg-slate-50 border space-y-2">
              <div className="font-semibold text-xs text-slate-700">Medication Administration (MAR)</div>
              <input required placeholder="Medicine Name *" value={marForm.medicineName} onChange={(e) => setMarForm({ ...marForm, medicineName: e.target.value })} className="w-full px-2.5 py-1.5 rounded border text-xs bg-white" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Dosage *" value={marForm.dosage} onChange={(e) => setMarForm({ ...marForm, dosage: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs bg-white" />
                <input placeholder="Route (IV/Oral)" value={marForm.route} onChange={(e) => setMarForm({ ...marForm, route: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs bg-white" />
              </div>
              <button type="submit" className="w-full py-1.5 rounded bg-medical-600 text-white text-xs font-semibold">Record MAR</button>
              <div className="text-[11px] text-slate-600 space-y-1 max-h-24 overflow-y-auto pt-1">
                {(careAdm.marRecords || []).map((m: any) => (
                  <div key={m.id}>{m.medicineName} {m.dosage} ({m.route || '-'})</div>
                ))}
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {wards.map((w) => (
          <div key={w.id} className="bg-white rounded-xl border p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <BedDouble className="w-4 h-4 text-medical-600" /> {w.name}
              </div>
              <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">{w.wardType}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {w.beds.map((b) => (
                <div key={b.id} className={`p-2 rounded-lg border text-xs ${bedColor(b.status)}`}>
                  <div className="font-semibold">{b.bedNumber}</div>
                  <div className="text-[11px] truncate">
                    {b.status === 'OCCUPIED' && b.allocations[0]
                      ? b.allocations[0].admission.patient.firstName
                      : b.status}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Inpatient Admissions</div>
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
                <td className="px-4 py-3 text-xs">{a.bedAllocations[0] ? `${a.bedAllocations[0].bed.ward.name} / ${a.bedAllocations[0].bed.bedNumber}` : '-'}</td>
                <td className="px-4 py-3 text-xs">Dr. {a.attendingDoc.staff.firstName} {a.attendingDoc.staff.lastName}</td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100">{a.status}</span></td>
                <td className="px-4 py-3 text-right space-x-1">
                  <a href={`${API_BASE}/ipd/admissions/${a.id}/admission.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium">
                    <Download className="w-3.5 h-3.5" /> Admit PDF
                  </a>
                  {canWrite && a.status === 'ADMITTED' && (
                    <>
                      <button onClick={() => openCareDrawer(a.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-50 text-sky-700 text-xs font-medium">
                        <HeartPulse className="w-3.5 h-3.5" /> Care / Vitals
                      </button>
                      <button onClick={() => setTransferAdmId(a.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 text-amber-700 text-xs font-medium">
                        <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer
                      </button>
                      {canDischarge && (
                        <button onClick={() => handleDischarge(a.id)} className="px-2 py-1 rounded bg-red-50 text-red-700 text-xs font-medium">
                          Discharge
                        </button>
                      )}
                    </>
                  )}
                  {a.status === 'DISCHARGED' && (
                    <a href={`${API_BASE}/ipd/admissions/${a.id}/discharge-summary.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium">
                      <Download className="w-3.5 h-3.5" /> Summary PDF
                    </a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <PromptDialog
        open={dischargeTargetId !== null}
        onOpenChange={(o) => {
          if (!o && !discharging) setDischargeTargetId(null);
        }}
        title="Discharge patient"
        label="Discharge summary & follow-up instructions"
        multiline
        confirmLabel="Discharge"
        busy={discharging}
        onSubmit={(summary) => void doDischarge(summary)}
      />
    </div>
  );
}
