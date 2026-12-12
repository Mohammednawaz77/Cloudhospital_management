import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, FileDown, Plus, Printer, UserX, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { ConsultationPrintSheet } from '../components/ConsultationPrintSheet';
import { SavedVisitSheet } from './ReceptionPage';

interface Appointment {
  id: string;
  appointmentCode: string;
  scheduledAt: string;
  status: string;
  reason: string | null;
  patient: {
    id: string;
    patientCode: string;
    firstName: string;
    lastName: string;
    phone: string;
    ageYears?: number | null;
    gender?: string;
  };
  doctor: {
    id: string;
    qualification?: string;
    specialization?: string;
    consultationFee?: string | number;
    staff: { firstName: string; lastName: string };
  };
  department: { name: string };
  payments?: Array<{
    id: string;
    receiptNumber: string;
    amount: string;
    receiptSnapshotJson?: Record<string, unknown> | null;
    paymentMethod?: { name: string };
  }>;
}

interface DoctorOption {
  id: string;
  departmentId: string;
  specialization: string;
  qualification: string;
  consultationFee: string | number;
  isAvailable: boolean;
  staff: { firstName: string; lastName: string };
  department: { id: string; name: string };
}

interface AvailabilityInfo {
  doctorName: string;
  isAvailable: boolean;
  consultationFee: number;
  scheduleJson: { days?: string[]; hours?: string } | null;
  bookedSlots: Array<{ id: string; appointmentCode: string; scheduledAt: string; status: string }>;
}

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

export function AppointmentsPage() {
  const { hospital, hasPermission } = useAuth();
  const currency = hospital.currencySymbol || '₹';
  const canBook = hasPermission('appointments:write');

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<Array<{ id: string; name: string }>>([]);
  const [availability, setAvailability] = useState<AvailabilityInfo | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [printVisit, setPrintVisit] = useState<SavedVisitSheet | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    patientId: '',
    departmentId: '',
    doctorId: '',
    scheduledAt: '',
    reason: '',
    createInvoice: true,
    paymentMethodId: '',
    amountPaid: '',
    discount: '0',
    otherCharges: '0',
    referenceNo: '',
  });

  const loadAll = async () => {
    try {
      const [appts, pats, depts, docs] = await Promise.all([
        apiFetch<Appointment[]>('/appointments'),
        apiFetch<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>('/patients'),
        apiFetch<Array<{ id: string; name: string }>>('/departments'),
        apiFetch<DoctorOption[]>('/doctors/lookup'),
      ]);
      setAppointments(appts);
      setPatients(pats);
      setDepartments(depts);
      setDoctors(docs);

      if (hasPermission('billing:read')) {
        const pms = await apiFetch<Array<{ id: string; name: string }>>('/billing/payment-methods');
        setPaymentMethods(pms);
        if (pms.length > 0 && !form.paymentMethodId) {
          setForm((prev) => ({ ...prev, paymentMethodId: pms[0].id }));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load appointments');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredDoctors = form.departmentId
    ? doctors.filter((d) => d.departmentId === form.departmentId)
    : doctors;

  const selectedDoctor = doctors.find((d) => d.id === form.doctorId) || null;

  useEffect(() => {
    if (!form.doctorId) {
      setAvailability(null);
      return;
    }
    const datePart = form.scheduledAt ? form.scheduledAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
    apiFetch<AvailabilityInfo>(`/appointments/availability?doctorId=${form.doctorId}&date=${datePart}`)
      .then((info) => {
        setAvailability(info);
        if (!form.amountPaid) {
          setForm((prev) => ({ ...prev, amountPaid: String(info.consultationFee) }));
        }
      })
      .catch(() => setAvailability(null));
  }, [form.doctorId, form.scheduledAt]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedDoctor) return;
    try {
      await apiFetch('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: form.patientId,
          doctorId: selectedDoctor.id,
          departmentId: selectedDoctor.departmentId,
          scheduledAt: form.scheduledAt || new Date().toISOString(),
          reason: form.reason,
          createInvoice: form.createInvoice,
          paymentMethodId: form.paymentMethodId || undefined,
          amountPaid: form.createInvoice && form.amountPaid ? Number(form.amountPaid) : 0,
          discount: form.discount ? Number(form.discount) : 0,
          otherCharges: form.otherCharges ? Number(form.otherCharges) : 0,
          referenceNo: form.referenceNo || undefined,
        }),
      });
      setShowForm(false);
      setForm({
        patientId: '',
        departmentId: '',
        doctorId: '',
        scheduledAt: '',
        reason: '',
        createInvoice: true,
        paymentMethodId: paymentMethods[0]?.id || '',
        amountPaid: '',
        discount: '0',
        otherCharges: '0',
        referenceNo: '',
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to book appointment');
    }
  };

  const updateStatus = async (id: string, status: string) => {
    setError(null);
    try {
      await apiFetch(`/appointments/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update appointment');
    }
  };

  const handleReprint = (a: Appointment) => {
    const pay = a.payments?.[0];
    const snap = (pay?.receiptSnapshotJson || {}) as Record<string, unknown>;
    const fee = Number(snap.consultationFee ?? a.doctor.consultationFee ?? 0);
    const paid = Number(snap.amountPaid ?? pay?.amount ?? 0);
    const balance = Math.max(0, fee - paid);

    setPrintVisit({
      patient: {
        id: a.patient.id,
        patientCode: a.patient.patientCode,
        firstName: a.patient.firstName,
        lastName: a.patient.lastName,
        ageYears: a.patient.ageYears ?? null,
        gender: a.patient.gender || '-',
        phone: a.patient.phone,
      },
      appointment: {
        id: a.id,
        appointmentCode: a.appointmentCode,
        scheduledAt: a.scheduledAt,
      },
      doctor: {
        id: a.doctor.id,
        name: (snap.doctorName as string) || `Dr. ${a.doctor.staff.firstName} ${a.doctor.staff.lastName}`,
        qualification: (snap.doctorQualification as string) || a.doctor.qualification || '',
        specialization: (snap.doctorSpecialization as string) || a.doctor.specialization || '',
        departmentName: (snap.departmentName as string) || a.department.name,
      },
      billing: {
        invoiceNumber: '-',
        receiptNumber: pay?.receiptNumber || null,
        consultationFee: fee,
        amountPaid: paid,
        balance,
        paymentStatus: (snap.paymentStatus as string) || (paid >= fee && fee > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID'),
        paymentMethod: (snap.paymentMethod as string) || pay?.paymentMethod?.name || 'Unpaid',
      },
    });
    setTimeout(() => window.print(), 50);
  };

  return (
    <>
      <div className="space-y-6 print:hidden">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Appointments</h1>
          <p className="text-sm text-slate-500">
            Department & doctor selection, availability check, payment collection, and PDF receipts
          </p>
        </div>
        {canBook && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" /> Book Appointment
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleBook} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <select
              required
              value={form.patientId}
              onChange={(e) => setForm({ ...form, patientId: e.target.value })}
              className="px-3 py-2 rounded-lg border text-sm bg-white"
            >
              <option value="">Select Patient *</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName} ({p.patientCode})
                </option>
              ))}
            </select>

            <select
              value={form.departmentId}
              onChange={(e) =>
                setForm({ ...form, departmentId: e.target.value, doctorId: '', amountPaid: '' })
              }
              className="px-3 py-2 rounded-lg border text-sm bg-white"
            >
              <option value="">All Departments</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>

            <select
              required
              value={form.doctorId}
              onChange={(e) => {
                const doc = doctors.find((d) => d.id === e.target.value);
                setForm({
                  ...form,
                  doctorId: e.target.value,
                  departmentId: doc ? doc.departmentId : form.departmentId,
                  amountPaid: doc ? String(doc.consultationFee) : '',
                });
              }}
              className="px-3 py-2 rounded-lg border text-sm bg-white"
            >
              <option value="">Select Active Doctor *</option>
              {filteredDoctors.map((d) => (
                <option key={d.id} value={d.id}>
                  Dr. {d.staff.firstName} {d.staff.lastName} ({d.specialization}) — {currency}
                  {d.consultationFee}
                </option>
              ))}
            </select>

            <input
              required
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
              className="px-3 py-2 rounded-lg border text-sm"
            />
          </div>

          {availability && (
            <div className="p-3 rounded-lg bg-slate-50 border text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold">{availability.doctorName}</span> • Fee:{' '}
                <span className="font-semibold">
                  {currency}
                  {availability.consultationFee.toFixed(2)}
                </span>{' '}
                • Status:{' '}
                <span className={availability.isAvailable ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                  {availability.isAvailable ? 'Available' : 'Unavailable'}
                </span>
                {availability.scheduleJson?.hours && ` • Hours: ${availability.scheduleJson.hours}`}
              </div>
              <div>
                Booked on selected date: <span className="font-semibold">{availability.bookedSlots.length}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 pt-2 border-t">
            <input
              placeholder="Reason / Visit Type"
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              className="px-3 py-2 rounded-lg border text-sm md:col-span-2"
            />
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={form.createInvoice}
                onChange={(e) => setForm({ ...form, createInvoice: e.target.checked })}
              />
              Generate OPD Invoice & Receipt
            </label>
            {form.createInvoice && (
              <>
                <select
                  value={form.paymentMethodId}
                  onChange={(e) => setForm({ ...form, paymentMethodId: e.target.value })}
                  className="px-3 py-2 rounded-lg border text-sm bg-white"
                >
                  {paymentMethods.map((pm) => (
                    <option key={pm.id} value={pm.id}>
                      {pm.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Amount Paid"
                  value={form.amountPaid}
                  onChange={(e) => setForm({ ...form, amountPaid: e.target.value })}
                  className="px-3 py-2 rounded-lg border text-sm"
                />
              </>
            )}
          </div>

          {form.createInvoice && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Other Charges (e.g. Registration)"
                value={form.otherCharges}
                onChange={(e) => setForm({ ...form, otherCharges: e.target.value })}
                className="px-3 py-2 rounded-lg border text-sm"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Discount"
                value={form.discount}
                onChange={(e) => setForm({ ...form, discount: e.target.value })}
                className="px-3 py-2 rounded-lg border text-sm"
              />
              <input
                placeholder="Payment Reference / Transaction ID"
                value={form.referenceNo}
                onChange={(e) => setForm({ ...form, referenceNo: e.target.value })}
                className="px-3 py-2 rounded-lg border text-sm"
              />
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold"
            >
              Confirm Booking
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Doctor & Dept</th>
              <th className="px-4 py-3">Scheduled</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions & Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {appointments.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">
                  {a.appointmentCode}
                </td>
                <td className="px-4 py-3 font-medium">
                  {a.patient.firstName} {a.patient.lastName}{' '}
                  <span className="text-xs text-slate-400">({a.patient.patientCode})</span>
                </td>
                <td className="px-4 py-3">
                  Dr. {a.doctor.staff.firstName} {a.doctor.staff.lastName}{' '}
                  <span className="text-xs text-slate-500">• {a.department.name}</span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> {new Date(a.scheduledAt).toLocaleString()}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                    {a.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right space-x-1">
                  <button
                    type="button"
                    onClick={() => handleReprint(a)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-navy-900 text-white text-xs font-medium hover:bg-navy-800"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print Sheet
                  </button>
                  <a
                    href={`${API_BASE}/appointments/${a.id}/receipt.pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200"
                  >
                    <FileDown className="w-3.5 h-3.5" /> PDF
                  </a>
                  {canBook && a.status === 'SCHEDULED' && (
                    <>
                      <button
                        onClick={() => updateStatus(a.id, 'CHECKED_IN')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Check In
                      </button>
                      <button
                        onClick={() => updateStatus(a.id, 'NO_SHOW')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 text-amber-700 text-xs font-medium hover:bg-amber-100"
                      >
                        <UserX className="w-3.5 h-3.5" /> No Show
                      </button>
                      <button
                        onClick={() => updateStatus(a.id, 'CANCELLED')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
      {printVisit && <ConsultationPrintSheet hospital={hospital} visit={printVisit} />}
    </>
  );
}
