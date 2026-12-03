import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, ClipboardList, Printer, UserPlus } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { ConsultationPrintSheet } from '../components/ConsultationPrintSheet';

interface DoctorOption {
  id: string;
  specialization: string;
  consultationFee: string | number;
  staff: { firstName: string; lastName: string };
  department: { name: string };
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  ageYears: number | null;
  gender: string;
}

export interface SavedVisitSheet {
  patient: {
    id: string;
    patientCode: string;
    firstName: string;
    lastName: string;
    ageYears: number | null;
    gender: string;
    phone: string;
  };
  appointment: {
    id: string;
    appointmentCode: string;
    scheduledAt: string;
  };
  doctor: {
    id: string;
    name: string;
    qualification: string;
    specialization: string;
    departmentName: string;
  };
  billing: {
    invoiceNumber: string;
    receiptNumber: string | null;
    consultationFee: number;
    amountPaid: number;
    balance: number;
    paymentStatus: string;
    paymentMethod: string;
  };
}

export function ReceptionPage() {
  const { hospital } = useAuth();
  const currency = hospital.currencySymbol || '₹';

  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<Array<{ id: string; name: string }>>([]);
  const [queue, setQueue] = useState<Array<{ id: string; encounterCode: string; status: string; patient: { patientCode: string; firstName: string; lastName: string; phone: string } }>>([]);

  const [showOptional, setShowOptional] = useState(false);
  const [existingPatientId, setExistingPatientId] = useState('');
  const [fullName, setFullName] = useState('');
  const [ageYears, setAgeYears] = useState('');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [consultationFee, setConsultationFee] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const [savedVisit, setSavedVisit] = useState<SavedVisitSheet | null>(null);

  const loadData = async () => {
    setError(null);
    const [docsRes, pmsRes, qRes] = await Promise.allSettled([
      apiFetch<DoctorOption[]>('/doctors'),
      apiFetch<Array<{ id: string; name: string }>>('/billing/payment-methods'),
      apiFetch<typeof queue>('/opd/reception-queue'),
    ]);

    if (docsRes.status === 'fulfilled') {
      setDoctors(docsRes.value);
    } else {
      setError(docsRes.reason instanceof Error ? docsRes.reason.message : 'Failed to load doctors');
    }

    if (pmsRes.status === 'fulfilled') {
      setPaymentMethods(pmsRes.value);
      if (pmsRes.value.length > 0 && !paymentMethodId) {
        setPaymentMethodId(pmsRes.value[0].id);
      }
    }

    if (qRes.status === 'fulfilled') {
      setQueue(qRes.value);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (mode === 'existing' && patients.length === 0) {
      apiFetch<PatientOption[]>('/patients?limit=50')
        .then(setPatients)
        .catch(() => {});
    }
  }, [mode, patients.length]);

  const handleDoctorChange = (nextDocId: string) => {
    setDoctorId(nextDocId);
    const doc = doctors.find((d) => d.id === nextDocId);
    if (doc) {
      const feeStr = String(Number(doc.consultationFee));
      setConsultationFee(feeStr);
      setAmountPaid(feeStr);
    }
  };

  const submitVisit = async (confirmDuplicate = false) => {
    if (submitting) return;
    setError(null);
    setDupWarning(null);
    setSubmitting(true);

    try {
      const parts = fullName.trim().split(/\s+/);
      const firstName = parts[0] || '';
      const lastName = parts.slice(1).join(' ');

      const payload =
        mode === 'existing'
          ? {
              patientId: existingPatientId,
              doctorId,
              consultationFee: consultationFee ? Number(consultationFee) : undefined,
              amountPaid: amountPaid !== '' ? Number(amountPaid) : undefined,
              paymentMethodId: paymentMethodId || undefined,
            }
          : {
              firstName,
              lastName,
              ageYears: ageYears ? Number(ageYears) : undefined,
              gender,
              phone: phone.trim(),
              address: address || undefined,
              city: city || undefined,
              confirmDuplicate,
              doctorId,
              consultationFee: consultationFee ? Number(consultationFee) : undefined,
              amountPaid: amountPaid !== '' ? Number(amountPaid) : undefined,
              paymentMethodId: paymentMethodId || undefined,
            };

      const res = await apiFetch<SavedVisitSheet>('/opd/reception-visit', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setSavedVisit(res);
      setFullName('');
      setAgeYears('');
      setPhone('');
      setAddress('');
      setCity('');
      setExistingPatientId('');
      apiFetch<typeof queue>('/opd/reception-queue')
        .then(setQueue)
        .catch(() => {});
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDupWarning(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to save patient visit');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="space-y-6 max-w-4xl print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Register Patient & Consultation</h1>
          <p className="text-sm text-slate-500">
            Enter patient details, select doctor, confirm fee, save, and print single-page sheet.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`px-3 py-1.5 rounded-md ${mode === 'new' ? 'bg-medical-600 text-white' : 'text-slate-600'}`}
          >
            New Patient
          </button>
          <button
            type="button"
            onClick={() => setMode('existing')}
            className={`px-3 py-1.5 rounded-md ${mode === 'existing' ? 'bg-medical-600 text-white' : 'text-slate-600'}`}
          >
            Existing Patient
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {dupWarning && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-sm flex items-center justify-between gap-3">
          <span>{dupWarning}</span>
          <button
            type="button"
            onClick={() => submitVisit(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold shrink-0"
          >
            Register Anyway
          </button>
        </div>
      )}

      {savedVisit && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-emerald-800 font-bold">
              <CheckCircle2 className="w-5 h-5" />
              Saved: {savedVisit.patient.firstName} {savedVisit.patient.lastName} ({savedVisit.patient.patientCode})
            </div>
            <div className="text-xs text-emerald-700">
              Doctor: <span className="font-semibold">{savedVisit.doctor.name}</span> • Fee:{' '}
              <span className="font-semibold">
                {currency}
                {savedVisit.billing.consultationFee.toFixed(2)}
              </span>{' '}
              ({savedVisit.billing.paymentStatus})
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-bold shadow-sm"
          >
            <Printer className="w-4 h-4" />
            PRINT
          </button>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitVisit(false);
        }}
        className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-5"
      >
        {mode === 'existing' ? (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Select Existing Patient *
            </label>
            <select
              required
              value={existingPatientId}
              onChange={(e) => setExistingPatientId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="">Search / Select Patient...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName} ({p.patientCode}) — {p.phone}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Patient Name *
              </label>
              <input
                required
                placeholder="Full Name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Age (Years) *
              </label>
              <input
                required
                type="number"
                min="0"
                max="130"
                placeholder="e.g. 34"
                value={ageYears}
                onChange={(e) => setAgeYears(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Gender *
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as 'Male' | 'Female' | 'Other')}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Mobile Number *
              </label>
              <input
                required
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Consulting Doctor *
            </label>
            <select
              required
              value={doctorId}
              onChange={(e) => handleDoctorChange(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="">Select Active Doctor...</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  Dr. {d.staff.firstName} {d.staff.lastName} ({d.department.name} • {d.specialization})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Consultation Fee ({currency}) *
            </label>
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={consultationFee}
              onChange={(e) => {
                setConsultationFee(e.target.value);
                setAmountPaid(e.target.value);
              }}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold"
            />
          </div>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowOptional((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-medical-700"
          >
            {showOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Optional Details & Payment Breakdown
          </button>

          {showOptional && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-slate-100">
              {mode === 'new' && (
                <>
                  <input
                    placeholder="Address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <input
                    placeholder="City"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </>
              )}
              <select
                value={paymentMethodId}
                onChange={(e) => setPaymentMethodId(e.target.value)}
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {paymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    Payment: {pm.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Amount Received"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-medical-600 hover:bg-medical-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            {submitting ? 'Saving...' : 'Save & Prepare Print'}
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-medical-600" /> Today&apos;s OPD Queue ({queue.length})
        </div>
        <div className="divide-y divide-slate-100">
          {queue.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">
              No patients waiting in OPD queue.
            </div>
          ) : (
            queue.map((item) => (
              <div key={item.id} className="px-5 py-3 flex items-center justify-between text-sm">
                <div>
                  <span className="font-mono text-xs font-semibold text-medical-700 mr-2">
                    {item.encounterCode}
                  </span>
                  <span className="font-medium text-slate-900">
                    {item.patient.firstName} {item.patient.lastName}
                  </span>
                  <span className="text-xs text-slate-500 ml-2">
                    ({item.patient.patientCode} • {item.patient.phone})
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">
                  {item.status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
      </div>
      {savedVisit && <ConsultationPrintSheet hospital={hospital} visit={savedVisit} />}
    </>
  );
}
