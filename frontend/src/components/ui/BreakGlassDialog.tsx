import React, { useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { Button } from './Button';
import { Dialog } from './Dialog';

export interface BreakGlassPreset {
  entityType: 'patient' | 'lab_order' | 'invoice' | 'pharmacy_sale' | 'appointment' | 'admission' | 'prescription';
  entityId: string;
  label: string;
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
}

interface BreakGlassDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset?: BreakGlassPreset | null;
  onGranted?: (expiresAt: string) => void;
}

export function canUseBreakGlass(roles: string[] | undefined): boolean {
  return Boolean(
    roles?.includes('DOCTOR') ||
      roles?.includes('SUPER_ADMIN') ||
      roles?.includes('HOSPITAL_MANAGER'),
  );
}

export function BreakGlassDialog({ open, onOpenChange, preset = null, onGranted }: BreakGlassDialogProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [grantedUntil, setGrantedUntil] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<PatientOption[]>([]);
  const [patientId, setPatientId] = useState('');

  useEffect(() => {
    if (!open) return;
    setReason('');
    setError(null);
    setGrantedUntil(null);
    setSearch('');
    setOptions([]);
    setPatientId(preset?.entityId || '');
  }, [open, preset]);

  useEffect(() => {
    if (!open || preset) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch<PatientOption[]>(
          `/patients?search=${encodeURIComponent(search)}&limit=20`,
        );
        if (!cancelled) setOptions(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setOptions([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, preset, search]);

  const entityId = preset ? preset.entityId : patientId;
  const canSubmit = entityId.length > 0 && reason.trim().length >= 10 && !busy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ granted: true; expiresAt: string }>('/audit-logs/break-glass', {
        method: 'POST',
        body: JSON.stringify({
          entityType: preset?.entityType || 'patient',
          entityId,
          reason: reason.trim(),
        }),
      });
      setGrantedUntil(res.expiresAt);
      onGranted?.(res.expiresAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant emergency access');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!busy) onOpenChange(o);
      }}
      title="Emergency (Break-Glass) Access"
      description="Grants 15-minute access to a single record outside your normal scope. A reason is mandatory and every use is audited."
      footer={
        grantedUntil ? (
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" form="break-glass-form" variant="danger" disabled={!canSubmit} loading={busy}>
              Grant 15-min access
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            Use only for genuine clinical urgency when you cannot access this record through your normal
            permissions. The access grant and subsequent views are recorded in the audit log.
          </span>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
        )}

        {grantedUntil ? (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              Access granted until <strong>{new Date(grantedUntil).toLocaleString()}</strong>. You can now open the
              record; this access will be used automatically and audited.
            </span>
          </div>
        ) : (
          <form id="break-glass-form" onSubmit={handleSubmit} className="space-y-4">
            {preset ? (
              <div>
                <span className="block text-sm font-medium text-slate-700 mb-1.5">Record</span>
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800">
                  {preset.label}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div>
                  <label htmlFor="break-glass-search" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Search patient
                  </label>
                  <input
                    id="break-glass-search"
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Name, code or phone…"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-red-400"
                  />
                </div>
                <div>
                  <label htmlFor="break-glass-patient" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Patient *
                  </label>
                  <select
                    id="break-glass-patient"
                    required
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">Select patient…</option>
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.firstName} {p.lastName} ({p.patientCode})
                      </option>
                    ))}
                  </select>
                  {options.length === 0 && (
                    <p className="text-xs text-slate-400 mt-1">No patients matched yet — type to search.</p>
                  )}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="break-glass-reason" className="block text-sm font-medium text-slate-700 mb-1.5">
                Reason for emergency access <span className="text-red-500">*</span>
              </label>
              <textarea
                id="break-glass-reason"
                required
                autoFocus
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Urgent review needed, covering doctor has no access to this patient record (min. 10 characters)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-red-400"
              />
              <p className="text-xs text-slate-400 mt-1">{reason.trim().length} / 10 minimum characters</p>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
