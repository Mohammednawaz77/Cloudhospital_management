import React, { useEffect, useState } from 'react';
import { ClipboardList, UserPlus } from 'lucide-react';
import { apiFetch } from '../services/api';

export function ReceptionPage() {
  const [queue, setQueue] = useState<Array<{ id: string; encounterCode: string; status: string; startedAt: string; patient: { patientCode: string; firstName: string; lastName: string; phone: string } }>>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [selectedPatient, setSelectedPatient] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const loadData = async () => {
    const [q, p] = await Promise.all([
      apiFetch<typeof queue>('/opd/queue'),
      apiFetch<typeof patients>('/patients'),
    ]);
    setQueue(q);
    setPatients(p);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) return;
    await apiFetch('/opd/encounters', {
      method: 'POST',
      body: JSON.stringify({ patientId: selectedPatient }),
    });
    setSelectedPatient('');
    setMessage('Patient added to OPD queue.');
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Reception & OPD Queue</h1>
        <p className="text-sm text-slate-500">Quick walk-in OPD check-in and active patient queue</p>
      </div>

      {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

      <form onSubmit={handleWalkIn} className="bg-white rounded-xl border p-5 shadow-sm flex flex-col sm:flex-row gap-3 items-end">
        <div className="flex-1 w-full">
          <label className="block text-xs font-medium text-slate-600 mb-1">Walk-In Patient Check-In</label>
          <select required value={selectedPatient} onChange={(e) => setSelectedPatient(e.target.value)} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Registered Patient...</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
        </div>
        <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
          <UserPlus className="w-4 h-4" /> Check In to OPD
        </button>
      </form>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-medical-600" /> Active OPD Queue ({queue.length})
        </div>
        <div className="divide-y divide-slate-100">
          {queue.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">No patients waiting in OPD queue.</div>
          ) : (
            queue.map((item) => (
              <div key={item.id} className="px-5 py-3 flex items-center justify-between text-sm">
                <div>
                  <span className="font-mono text-xs font-semibold text-medical-700 mr-2">{item.encounterCode}</span>
                  <span className="font-medium text-slate-900">{item.patient.firstName} {item.patient.lastName}</span>
                  <span className="text-xs text-slate-500 ml-2">({item.patient.patientCode} • {item.patient.phone})</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">{item.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
