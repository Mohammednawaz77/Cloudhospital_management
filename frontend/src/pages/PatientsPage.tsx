import React, { useEffect, useState } from 'react';
import { Eye, Plus, Search, AlertTriangle, Edit3, ShieldAlert } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { BreakGlassDialog, canUseBreakGlass } from '../components/ui/BreakGlassDialog';

interface Patient {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  gender: string;
  ageYears: number | null;
  bloodGroup: string | null;
  phone: string;
  email: string | null;
  city: string | null;
  createdAt: string;
}

type HistoryTab = 'appointments' | 'opd' | 'ipd' | 'prescriptions' | 'labs' | 'billing';

const EMPTY_FORM = {
  firstName: '',
  lastName: '',
  gender: 'Male',
  ageYears: '',
  dateOfBirth: '',
  bloodGroup: '',
  phone: '',
  alternatePhone: '',
  email: '',
  address: '',
  city: '',
  emergencyContact: '',
  emergencyPhone: '',
  allergies: '',
  medicalHistory: '',
};

export function PatientsPage() {
  const { user, hasPermission } = useAuth();
  const isSuperAdmin = user?.roles.includes('SUPER_ADMIN') ?? false;
  const canRegister = hasPermission('patients:write') && !isSuperAdmin;
  const canEdit = hasPermission('patients:write');
  const canBreakGlass = canUseBreakGlass(user?.roles);
  const [breakGlassOpen, setBreakGlassOpen] = useState(false);

  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, any> | null>(null);
  const [activeTab, setActiveTab] = useState<HistoryTab>('appointments');
  const [error, setError] = useState<string | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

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
    const payload = {
      ...form,
      ageYears: form.ageYears ? Number(form.ageYears) : undefined,
      dateOfBirth: form.dateOfBirth || undefined,
      email: form.email || undefined,
      confirmDuplicate,
    };
    try {
      if (editingId) {
        await apiFetch(`/patients/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        await viewProfile(editingId);
      } else {
        await apiFetch('/patients', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadPatients();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDupWarning(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to save patient');
      }
    }
  };

  const viewProfile = async (id: string) => {
    setError(null);
    try {
      const profile = await apiFetch<Record<string, any>>(`/patients/${id}`);
      setSelected(profile);
      setActiveTab('appointments');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patient profile');
    }
  };

  const startEdit = (p: Record<string, any>) => {
    setEditingId(p.id);
    setForm({
      firstName: p.firstName || '',
      lastName: p.lastName || '',
      gender: p.gender || 'Male',
      ageYears: p.ageYears != null ? String(p.ageYears) : '',
      dateOfBirth: p.dateOfBirth ? String(p.dateOfBirth).slice(0, 10) : '',
      bloodGroup: p.bloodGroup || '',
      phone: p.phone || '',
      alternatePhone: p.alternatePhone || '',
      email: p.email || '',
      address: p.address || '',
      city: p.city || '',
      emergencyContact: p.emergencyContact || '',
      emergencyPhone: p.emergencyPhone || '',
      allergies: p.allergies || '',
      medicalHistory: p.medicalHistory || '',
    });
    setShowForm(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patient Management</h1>
          <p className="text-sm text-slate-500">
            Search, register, and inspect complete patient clinical & billing history
          </p>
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
              placeholder="Search ID, name, phone, email..."
              className="pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm bg-white w-64"
            />
          </div>
          {canRegister && (
            <button
              onClick={() => {
                setEditingId(null);
                setForm(EMPTY_FORM);
                setShowForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> Register Patient
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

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
          <div className="md:col-span-3 font-semibold text-slate-800">
            {editingId ? 'Update Patient Demographics' : 'New Patient Registration'}
          </div>
          <input required placeholder="First Name *" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input required placeholder="Last Name *" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>
          <input type="number" placeholder="Age (Years)" value={form.ageYears} onChange={(e) => setForm({ ...form, ageYears: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input type="date" title="Date of Birth" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Blood Group (e.g. O+)" value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input required placeholder="Phone *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Alternate Phone" value={form.alternatePhone} onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Emergency Contact Name" value={form.emergencyContact} onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Emergency Contact Phone" value={form.emergencyPhone} onChange={(e) => setForm({ ...form, emergencyPhone: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Allergies" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <input placeholder="Medical History" value={form.medicalHistory} onChange={(e) => setForm({ ...form, medicalHistory: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
          <div className="md:col-span-3 flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
              {editingId ? 'Save Changes' : 'Save Patient'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {selected && (
        <div className="bg-white rounded-xl border border-medical-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {selected.firstName} {selected.lastName}{' '}
                <span className="font-mono text-sm text-medical-700">({selected.patientCode})</span>
              </h2>
              <p className="text-xs text-slate-500">
                {selected.address || 'No address'} {selected.city ? `• ${selected.city}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canBreakGlass && (
                <button
                  onClick={() => setBreakGlassOpen(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
                  title="Audited 15-minute emergency access to this patient"
                >
                  <ShieldAlert className="w-3.5 h-3.5" /> Emergency Access
                </button>
              )}
              {canEdit && (
                <button
                  onClick={() => startEdit(selected)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Demographics
                </button>
              )}
              <button
                onClick={() => setSelected(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border">
            <div><span className="font-semibold">Phone:</span> {selected.phone}</div>
            <div><span className="font-semibold">Gender / Age:</span> {selected.gender} / {selected.ageYears ?? 'N/A'}</div>
            <div><span className="font-semibold">Blood Group:</span> {selected.bloodGroup || '-'}</div>
            <div><span className="font-semibold">Emergency:</span> {selected.emergencyContact ? `${selected.emergencyContact} (${selected.emergencyPhone || '-'})` : '-'}</div>
            {selected.allergies && <div className="col-span-2"><span className="font-semibold text-red-700">Allergies:</span> {selected.allergies}</div>}
            {selected.medicalHistory && <div className="col-span-2"><span className="font-semibold">History:</span> {selected.medicalHistory}</div>}
          </div>

          <div className="flex flex-wrap gap-1.5 border-b pb-2 text-xs">
            {(
              [
                ['appointments', `Appointments (${selected.appointments?.length ?? 0})`],
                ['opd', `OPD & Consultations (${selected.consultations?.length ?? 0})`],
                ['ipd', `IPD Admissions (${selected.admissions?.length ?? 0})`],
                ['prescriptions', `Prescriptions (${selected.prescriptions?.length ?? 0})`],
                ['labs', `Lab Orders (${selected.labOrders?.length ?? 0})`],
                ['billing', `Billing (${selected.invoices?.length ?? 0})`],
              ] as Array<[HistoryTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`px-3 py-1.5 rounded-md font-medium ${
                  activeTab === key
                    ? 'bg-medical-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="text-xs space-y-2 max-h-64 overflow-y-auto">
            {activeTab === 'appointments' &&
              (selected.appointments?.length ? (
                selected.appointments.map((a: any) => (
                  <div key={a.id} className="p-2.5 rounded border flex justify-between">
                    <div>
                      <span className="font-mono font-semibold text-medical-700 mr-2">{a.appointmentCode}</span>
                      Dr. {a.doctor?.staff?.firstName} {a.doctor?.staff?.lastName} ({a.department?.name})
                    </div>
                    <div className="text-slate-500">{new Date(a.scheduledAt).toLocaleString()} • {a.status}</div>
                  </div>
                ))
              ) : (
                <div className="text-slate-400 py-3">No appointments recorded.</div>
              ))}

            {activeTab === 'opd' &&
              (selected.consultations ? (
                selected.consultations.length ? (
                  selected.consultations.map((c: any) => (
                    <div key={c.id} className="p-2.5 rounded border">
                      <div className="font-semibold">
                        {new Date(c.consultationDate).toLocaleString()} — Dr. {c.doctor?.staff?.firstName} {c.doctor?.staff?.lastName}
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        Complaint: {c.chiefComplaint} {c.diagnosis ? `• Diagnosis: ${c.diagnosis}` : ''}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-400 py-3">No OPD consultations recorded.</div>
                )
              ) : (
                <div className="text-slate-400 py-3">Clinical consultation details are restricted for your role.</div>
              ))}

            {activeTab === 'ipd' &&
              (selected.admissions?.length ? (
                selected.admissions.map((adm: any) => (
                  <div key={adm.id} className="p-2.5 rounded border">
                    <div className="flex justify-between font-semibold">
                      <span>{adm.admissionNumber} — {adm.admissionReason}</span>
                      <span>{adm.status}</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Admitted: {new Date(adm.admittedAt).toLocaleString()}
                      {adm.dischargedAt ? ` • Discharged: ${new Date(adm.dischargedAt).toLocaleString()}` : ''}
                    </div>
                    {adm.dischargeSummary && (
                      <div className="mt-1 text-slate-700 bg-slate-50 p-1.5 rounded">
                        Discharge Summary: {adm.dischargeSummary}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="text-slate-400 py-3">No IPD admissions recorded.</div>
              ))}

            {activeTab === 'prescriptions' &&
              (selected.prescriptions ? (
                selected.prescriptions.length ? (
                  selected.prescriptions.map((rx: any) => (
                    <div key={rx.id} className="p-2.5 rounded border">
                      <div className="font-semibold">
                        {new Date(rx.createdAt).toLocaleString()} ({rx.status})
                      </div>
                      <ul className="list-disc ml-4 mt-1 text-slate-600">
                        {rx.items?.map((it: any) => (
                          <li key={it.id}>{it.medicineName} — {it.dosage} ({it.frequency}, {it.duration})</li>
                        ))}
                      </ul>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-400 py-3">No prescriptions recorded.</div>
                )
              ) : (
                <div className="text-slate-400 py-3">Prescriptions are restricted for your role.</div>
              ))}

            {activeTab === 'labs' &&
              (selected.labOrders ? (
                selected.labOrders.length ? (
                  selected.labOrders.map((lo: any) => (
                    <div key={lo.id} className="p-2.5 rounded border flex justify-between">
                      <div>
                        <span className="font-mono font-semibold mr-2">{lo.orderNumber}</span>
                        {lo.items?.map((i: any) => i.labTest?.name).join(', ')}
                      </div>
                      <span className="text-slate-500">{lo.status}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-400 py-3">No lab orders recorded.</div>
                )
              ) : (
                <div className="text-slate-400 py-3">Lab orders are restricted for your role.</div>
              ))}

            {activeTab === 'billing' &&
              (selected.invoices ? (
                selected.invoices.length ? (
                  selected.invoices.map((inv: any) => (
                    <div key={inv.id} className="p-2.5 rounded border flex justify-between">
                      <div>
                        <span className="font-mono font-semibold mr-2">{inv.invoiceNumber}</span>
                        ({inv.invoiceType}) Total: {inv.totalAmount} • Paid: {inv.paidAmount}
                      </div>
                      <span className="font-medium">{inv.status}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-400 py-3">No invoices recorded.</div>
                )
              ) : (
                <div className="text-slate-400 py-3">Billing history is restricted for your role.</div>
              ))}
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

      {selected && canBreakGlass && (
        <BreakGlassDialog
          open={breakGlassOpen}
          onOpenChange={setBreakGlassOpen}
          preset={{
            entityType: 'patient',
            entityId: String(selected.id),
            label: `${selected.firstName} ${selected.lastName} (${selected.patientCode})`,
          }}
        />
      )}
    </div>
  );
}
