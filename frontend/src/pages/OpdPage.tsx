import React, { useEffect, useState } from 'react';
import { FileDown, Plus, Stethoscope, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

interface RxDraftItem {
  medicineId?: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  duration: string;
  quantity: number;
  instructions: string;
}

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

export function OpdPage() {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('opd:write');

  const [queue, setQueue] = useState<Array<{ id: string; encounterCode: string; patientId: string; patient: { firstName: string; lastName: string; patientCode: string } }>>([]);
  const [consultations, setConsultations] = useState<Array<{
    id: string;
    chiefComplaint: string;
    diagnosis: string | null;
    consultationDate: string;
    patient: { firstName: string; lastName: string; patientCode: string };
    doctor: { staff: { firstName: string; lastName: string } };
    prescriptions: Array<{ id: string; items: Array<{ medicineName: string; dosage: string; frequency: string; duration: string }> }>;
  }>>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; staff: { firstName: string; lastName: string } }>>([]);
  const [labTests, setLabTests] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [medicines, setMedicines] = useState<Array<{ id: string; brandName: string; genericName: string; strength: string | null }>>([]);

  const [selectedEnc, setSelectedEnc] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [observations, setObservations] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [vitals, setVitals] = useState({ bp: '', temp: '', pulse: '', spo2: '' });
  const [rxItems, setRxItems] = useState<RxDraftItem[]>([]);
  const [rxNotes, setRxNotes] = useState('');
  const [selectedLabIds, setSelectedLabIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [q, c, d, lt] = await Promise.all([
        apiFetch<typeof queue>('/opd/queue'),
        apiFetch<typeof consultations>('/opd/consultations'),
        apiFetch<typeof doctors>('/doctors'),
        apiFetch<typeof labTests>('/laboratory/tests'),
      ]);
      setQueue(q);
      setConsultations(c);
      setDoctors(d);
      setLabTests(lt);
      if (d.length > 0 && !doctorId) setDoctorId(d[0].id);

      if (hasPermission('pharmacy:read')) {
        const meds = await apiFetch<typeof medicines>('/pharmacy/medicines');
        setMedicines(meds);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load OPD data');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const addRxRow = () => {
    setRxItems((prev) => [
      ...prev,
      { medicineName: '', dosage: '500mg', frequency: '1-0-1', duration: '5 days', quantity: 10, instructions: 'After food' },
    ]);
  };

  const updateRxRow = (idx: number, patch: Partial<RxDraftItem>) => {
    setRxItems((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRxRow = (idx: number) => {
    setRxItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const enc = queue.find((q) => q.id === selectedEnc);
    if (!enc) return;

    const validRx = rxItems.filter((r) => r.medicineName.trim().length > 0);
    const vitalsPayload: Record<string, string> = {};
    if (vitals.bp) vitalsPayload.BP = vitals.bp;
    if (vitals.temp) vitalsPayload.Temp = vitals.temp;
    if (vitals.pulse) vitalsPayload.Pulse = vitals.pulse;
    if (vitals.spo2) vitalsPayload.SpO2 = vitals.spo2;

    try {
      await apiFetch('/opd/consultations', {
        method: 'POST',
        body: JSON.stringify({
          encounterId: enc.id,
          patientId: enc.patientId,
          doctorId,
          chiefComplaint,
          observations,
          vitalsJson: Object.keys(vitalsPayload).length > 0 ? vitalsPayload : undefined,
          diagnosis,
          treatmentPlan,
          followUpDate: followUpDate || undefined,
          prescriptionNotes: rxNotes || undefined,
          prescriptionItems: validRx,
          labTestIds: selectedLabIds,
        }),
      });

      setSelectedEnc('');
      setChiefComplaint('');
      setObservations('');
      setDiagnosis('');
      setTreatmentPlan('');
      setFollowUpDate('');
      setVitals({ bp: '', temp: '', pulse: '', spo2: '' });
      setRxItems([]);
      setRxNotes('');
      setSelectedLabIds([]);
      setMessage('Consultation, prescription, and lab requests saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save consultation');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">OPD Consultations</h1>
        <p className="text-sm text-slate-500">
          Vitals, clinical observations, diagnosis, multi-item prescriptions, and lab requests
        </p>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
      {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

      {canWrite && (
        <form onSubmit={handleSubmit} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
          <div className="font-semibold text-slate-800 flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-medical-600" /> New Consultation Record
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <select required value={selectedEnc} onChange={(e) => setSelectedEnc(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white">
              <option value="">Select Patient from OPD Queue *</option>
              {queue.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.encounterCode} — {q.patient.firstName} {q.patient.lastName} ({q.patient.patientCode})
                </option>
              ))}
            </select>
            <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white">
              <option value="">Select Doctor *</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  Dr. {d.staff.firstName} {d.staff.lastName}
                </option>
              ))}
            </select>
            <input required placeholder="Chief Complaint *" value={chiefComplaint} onChange={(e) => setChiefComplaint(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
            <input placeholder="Diagnosis" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
            <textarea placeholder="Clinical Observations" value={observations} onChange={(e) => setObservations(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" rows={2} />
            <textarea placeholder="Treatment Plan & Follow-up Advice" value={treatmentPlan} onChange={(e) => setTreatmentPlan(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" rows={2} />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2 border-t">
            <input placeholder="BP (e.g. 120/80)" value={vitals.bp} onChange={(e) => setVitals({ ...vitals, bp: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input placeholder="Temp (e.g. 98.6°F)" value={vitals.temp} onChange={(e) => setVitals({ ...vitals, temp: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input placeholder="Pulse (bpm)" value={vitals.pulse} onChange={(e) => setVitals({ ...vitals, pulse: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input placeholder="SpO2 (%)" value={vitals.spo2} onChange={(e) => setVitals({ ...vitals, spo2: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
            <input type="date" title="Follow-up Date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
          </div>

          <div className="pt-2 border-t space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Prescription Medicines</span>
              <button type="button" onClick={addRxRow} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-semibold hover:bg-medical-100">
                <Plus className="w-3.5 h-3.5" /> Add Medicine
              </button>
            </div>
            {rxItems.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 md:grid-cols-6 gap-2 items-center">
                <input
                  list="opd-med-catalog"
                  placeholder="Medicine Name *"
                  value={row.medicineName}
                  onChange={(e) => {
                    const matched = medicines.find((m) => m.brandName === e.target.value);
                    updateRxRow(idx, { medicineName: e.target.value, medicineId: matched?.id });
                  }}
                  className="px-2.5 py-1.5 rounded border text-xs md:col-span-2"
                />
                <input placeholder="Dosage" value={row.dosage} onChange={(e) => updateRxRow(idx, { dosage: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs" />
                <input placeholder="Freq (1-0-1)" value={row.frequency} onChange={(e) => updateRxRow(idx, { frequency: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs" />
                <input placeholder="Duration" value={row.duration} onChange={(e) => updateRxRow(idx, { duration: e.target.value })} className="px-2.5 py-1.5 rounded border text-xs" />
                <div className="flex items-center gap-1">
                  <input type="number" min="1" value={row.quantity} onChange={(e) => updateRxRow(idx, { quantity: Number(e.target.value) })} className="w-16 px-2 py-1.5 rounded border text-xs" />
                  <button type="button" onClick={() => removeRxRow(idx)} className="p-1.5 text-red-600 hover:bg-red-50 rounded">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
            <datalist id="opd-med-catalog">
              {medicines.map((m) => (
                <option key={m.id} value={m.brandName}>
                  {m.genericName} {m.strength || ''}
                </option>
              ))}
            </datalist>
            {rxItems.length > 0 && (
              <input
                placeholder="Prescription Notes (optional)"
                value={rxNotes}
                onChange={(e) => setRxNotes(e.target.value)}
                className="w-full px-3 py-1.5 rounded border text-xs"
              />
            )}
          </div>

          <div className="pt-2 border-t">
            <div className="text-xs font-medium text-slate-600 mb-2">Request Laboratory Tests (optional):</div>
            <div className="flex flex-wrap gap-2">
              {labTests.map((t) => (
                <label key={t.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={selectedLabIds.includes(t.id)}
                    onChange={(e) =>
                      setSelectedLabIds((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)))
                    }
                  />
                  {t.name} ({t.code})
                </label>
              ))}
            </div>
          </div>

          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            Save Consultation & Orders
          </button>
        </form>
      )}

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Doctor</th>
              <th className="px-4 py-3">Complaint & Diagnosis</th>
              <th className="px-4 py-3">Prescription & PDF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {consultations.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(c.consultationDate).toLocaleString()}</td>
                <td className="px-4 py-3 font-medium">{c.patient.firstName} {c.patient.lastName} ({c.patient.patientCode})</td>
                <td className="px-4 py-3">Dr. {c.doctor.staff.firstName} {c.doctor.staff.lastName}</td>
                <td className="px-4 py-3">{c.chiefComplaint} <span className="text-xs text-slate-500">• {c.diagnosis || '-'}</span></td>
                <td className="px-4 py-3 text-xs text-slate-600 space-y-1">
                  {c.prescriptions.map((rx) => (
                    <div key={rx.id} className="space-y-0.5">
                      {rx.items.map((i, idx) => (
                        <div key={idx}>{i.medicineName} ({i.dosage}, {i.frequency})</div>
                      ))}
                      <a
                        href={`${API_BASE}/opd/prescriptions/${rx.id}/pdf`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-medical-50 text-medical-700 font-medium hover:bg-medical-100"
                      >
                        <FileDown className="w-3 h-3" /> Prescription PDF
                      </a>
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
