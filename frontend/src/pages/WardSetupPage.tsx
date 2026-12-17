import React, { useEffect, useState } from 'react';
import { BedDouble, Plus } from 'lucide-react';
import { apiFetch } from '../services/api';

interface Ward {
  id: string;
  name: string;
  wardType: string;
  dailyRate: string;
  beds: Array<{ id: string; bedNumber: string; status: string }>;
}

const WARD_TYPES = ['GENERAL', 'PRIVATE', 'SEMI_PRIVATE', 'ICU', 'SPECIAL', 'EMERGENCY', 'FEMALE', 'MALE'];

const bedColor = (status: string) => {
  if (status === 'OCCUPIED') return 'bg-red-50 border-red-200 text-red-800';
  if (status === 'RESERVED') return 'bg-amber-50 border-amber-200 text-amber-800';
  if (status === 'MAINTENANCE') return 'bg-slate-100 border-slate-300 text-slate-600';
  return 'bg-emerald-50 border-emerald-200 text-emerald-800';
};

export function WardSetupPage() {
  const [wards, setWards] = useState<Ward[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [wardForm, setWardForm] = useState({ code: '', name: '', wardType: 'GENERAL', floor: '', dailyRate: '' });
  const [bedForm, setBedForm] = useState<Record<string, { bedNumber: string; roomNumber: string; bedCategory: string }>>({});

  const loadWards = async () => {
    try {
      setWards(await apiFetch<Ward[]>('/ipd/wards'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load wards');
    }
  };

  useEffect(() => {
    loadWards();
  }, []);

  const handleCreateWard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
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
      setMsg('Ward created. Add beds to it below.');
      await loadWards();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create ward');
    }
  };

  const handleCreateBed = async (e: React.FormEvent, wardId: string) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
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
      setMsg('Bed added.');
      await loadWards();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add bed');
    }
  };

  const handleBedStatus = async (bedId: string, status: string) => {
    setError(null);
    setMsg(null);
    try {
      await apiFetch(`/ipd/beds/${bedId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setMsg('Bed status updated.');
      await loadWards();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update bed status');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Ward &amp; Bed Setup</h1>
        <p className="text-sm text-slate-500">
          Create wards (Special, Emergency, Female, Male, General, ICU…) and add beds. Reception allots these beds to patients.
        </p>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{msg}</div>}

      <div className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
        <div className="font-semibold text-slate-800 flex items-center gap-2">
          <Plus className="w-4 h-4 text-medical-600" /> Add Ward
        </div>
        <form onSubmit={handleCreateWard} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <input required placeholder="Code (e.g. WARD-SPC) *" value={wardForm.code} onChange={(e) => setWardForm({ ...wardForm, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Ward Name *" value={wardForm.name} onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <select value={wardForm.wardType} onChange={(e) => setWardForm({ ...wardForm, wardType: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            {WARD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input placeholder="Floor (optional)" value={wardForm.floor} onChange={(e) => setWardForm({ ...wardForm, floor: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input type="number" min="0" placeholder="Daily Rate" value={wardForm.dailyRate} onChange={(e) => setWardForm({ ...wardForm, dailyRate: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Add Ward</button>
        </form>
      </div>

      <div className="space-y-3">
        {wards.map((w) => {
          const bf = bedForm[w.id] || { bedNumber: '', roomNumber: '', bedCategory: '' };
          return (
            <div key={w.id} className="bg-white rounded-xl border p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <BedDouble className="w-4 h-4 text-medical-600" /> {w.name}
                </div>
                <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">{w.wardType} • {w.beds.length} beds</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {w.beds.length === 0 && <span className="text-xs text-slate-400">No beds yet.</span>}
                {w.beds.map((b) => (
                  <span key={b.id} className={`px-2 py-0.5 rounded text-xs border inline-flex items-center gap-1 ${bedColor(b.status)}`}>
                    {b.bedNumber}
                    {b.status === 'OCCUPIED' ? (
                      <span className="text-[10px]">(Occupied)</span>
                    ) : (
                      <select value={b.status} onChange={(e) => handleBedStatus(b.id, e.target.value)} className="text-[10px] bg-transparent border-none outline-none cursor-pointer">
                        <option value="AVAILABLE">Available</option>
                        <option value="RESERVED">Reserved</option>
                        <option value="MAINTENANCE">Maintenance</option>
                      </select>
                    )}
                  </span>
                ))}
              </div>
              <form onSubmit={(e) => handleCreateBed(e, w.id)} className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end pt-2 border-t">
                <input required placeholder="Bed No *" value={bf.bedNumber} onChange={(e) => setBedForm((prev) => ({ ...prev, [w.id]: { ...bf, bedNumber: e.target.value } }))} className="px-2.5 py-1.5 rounded border text-xs" />
                <input placeholder="Room (optional)" value={bf.roomNumber} onChange={(e) => setBedForm((prev) => ({ ...prev, [w.id]: { ...bf, roomNumber: e.target.value } }))} className="px-2.5 py-1.5 rounded border text-xs" />
                <input placeholder="Category (e.g. Special)" value={bf.bedCategory} onChange={(e) => setBedForm((prev) => ({ ...prev, [w.id]: { ...bf, bedCategory: e.target.value } }))} className="px-2.5 py-1.5 rounded border text-xs" />
                <button type="submit" className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-semibold">Add Bed</button>
              </form>
            </div>
          );
        })}
      </div>
    </div>
  );
}