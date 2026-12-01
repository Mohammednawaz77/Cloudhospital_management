import React, { useEffect, useState } from 'react';
import { Stethoscope } from 'lucide-react';
import { apiFetch } from '../services/api';

export function OpdPage() {
  const [queue, setQueue] = useState<Array<{ id: string; encounterCode: string; patientId: string; patient: { firstName: string; lastName: string; patientCode: string } }>>([]);
  const [consultations, setConsultations] = useState<Array<{ id: string; chiefComplaint: string; diagnosis: string | null; consultationDate: string; patient: { firstName: string; lastName: string; patientCode: string }; doctor: { staff: { firstName: string; lastName: string } }; prescriptions: Array<{ items: Array<{ medicineName: string; dosage: string; frequency: string; duration: string }> }> }>>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; staff: { firstName: string; lastName: string } }>>([]);
  const [labTests, setLabTests] = useState<Array<{ id: string; code: string; name: string }>>([]);

  const [selectedEnc, setSelectedEnc] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [observations, setObservations] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [rxMedicine, setRxMedicine] = useState('');
  const [rxDosage, setRxDosage] = useState('500mg');
  const [rxFreq, setRxFreq] = useState('1-0-1');
  const [rxDays, setRxDays] = useState('5 days');
  const [selectedLabIds, setSelectedLabIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const loadAll = async () => {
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
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const enc = queue.find((q) => q.id === selectedEnc);
    if (!enc) return;

    await apiFetch('/opd/consultations', {
      method: 'POST',
      body: JSON.stringify({
        encounterId: enc.id,
        patientId: enc.patientId,
        doctorId,
        chiefComplaint,
        observations,
        diagnosis,
        prescriptionItems: rxMedicine
          ? [{ medicineName: rxMedicine, dosage: rxDosage, frequency: rxFreq, duration: rxDays, quantity: 10 }]
          : [],
        labTestIds: selectedLabIds,
      }),
    });

    setSelectedEnc('');
    setChiefComplaint('');
    setObservations('');
    setDiagnosis('');
    setRxMedicine('');
    setSelectedLabIds([]);
    setMessage('Consultation, prescription, and lab requests saved to PostgreSQL.');
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">OPD Consultations</h1>
        <p className="text-sm text-slate-500">Clinical observations, diagnosis, prescriptions, and laboratory test requests</p>
      </div>

      {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
        <div className="font-semibold text-slate-800 flex items-center gap-2"><Stethoscope className="w-4 h-4 text-medical-600" /> New Consultation Record</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <select required value={selectedEnc} onChange={(e) => setSelectedEnc(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient from OPD Queue *</option>
            {queue.map((q) => <option key={q.id} value={q.id}>{q.encounterCode} — {q.patient.firstName} {q.patient.lastName} ({q.patient.patientCode})</option>)}
          </select>
          <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Doctor *</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>Dr. {d.staff.firstName} {d.staff.lastName}</option>)}
          </select>
          <input required placeholder="Chief Complaint *" value={chiefComplaint} onChange={(e) => setChiefComplaint(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Diagnosis" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
          <textarea placeholder="Clinical Observations" value={observations} onChange={(e) => setObservations(e.target.value)} className="md:col-span-2 px-3 py-2 rounded-lg border text-sm" rows={2} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t">
          <input placeholder="Prescription Medicine (optional)" value={rxMedicine} onChange={(e) => setRxMedicine(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Dosage" value={rxDosage} onChange={(e) => setRxDosage(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Frequency" value={rxFreq} onChange={(e) => setRxFreq(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Duration" value={rxDays} onChange={(e) => setRxDays(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" />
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

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Doctor</th>
              <th className="px-4 py-3">Complaint & Diagnosis</th>
              <th className="px-4 py-3">Prescription</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {consultations.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(c.consultationDate).toLocaleString()}</td>
                <td className="px-4 py-3 font-medium">{c.patient.firstName} {c.patient.lastName} ({c.patient.patientCode})</td>
                <td className="px-4 py-3">Dr. {c.doctor.staff.firstName} {c.doctor.staff.lastName}</td>
                <td className="px-4 py-3">{c.chiefComplaint} <span className="text-xs text-slate-500">• {c.diagnosis || '-'}</span></td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  {c.prescriptions.flatMap((p) => p.items).map((i, idx) => <div key={idx}>{i.medicineName} ({i.dosage}, {i.frequency})</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
