import React from 'react';
import { HospitalSettings } from '../types/auth';
import { SavedVisitSheet } from '../pages/ReceptionPage';

interface Props {
  hospital: HospitalSettings;
  visit: SavedVisitSheet;
}

export function ConsultationPrintSheet({ hospital, visit }: Props) {
  const currency = hospital.currencySymbol || '₹';
  const addressParts = [
    hospital.addressLine1,
    hospital.addressLine2,
    hospital.city,
    hospital.state,
    hospital.postalCode,
  ].filter(Boolean);

  const patientFullName = `${visit.patient.firstName} ${visit.patient.lastName}`.trim();
  const visitDate = new Date(visit.appointment.scheduledAt);

  return (
    <div className="hidden print:flex a4-print-sheet flex-col justify-between bg-white text-slate-900 text-[9pt] leading-tight">
      {/* TOP HEADER */}
      <div>
        <div className="border-b-2 border-slate-900 pb-2 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            {hospital.logoUrl && (
              <img
                src={hospital.logoUrl}
                alt={hospital.hospitalName}
                className="w-9 h-9 object-contain shrink-0"
              />
            )}
            <div>
              <h1 className="text-base font-bold tracking-tight uppercase text-slate-900 leading-tight">
                {hospital.hospitalName}
              </h1>
              {addressParts.length > 0 && (
                <p className="text-[8pt] text-slate-700 leading-tight">{addressParts.join(', ')}</p>
              )}
              <p className="text-[8pt] text-slate-700 leading-tight">
                {hospital.phone ? `Phone: ${hospital.phone}` : ''}
                {hospital.registrationNumber ? `  |  Reg No: ${hospital.registrationNumber}` : ''}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[8pt] font-bold uppercase tracking-wider border border-slate-900 px-2 py-0.5">
              PATIENT RECEIPT / PRESCRIPTION SHEET
            </div>
            <div className="text-[7.5pt] text-slate-600 mt-0.5">
              Date: {visitDate.toLocaleDateString()} {visitDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
        </div>

        {/* PATIENT, DOCTOR & FEE DETAILS */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 border-b border-slate-400 py-2 text-[8.5pt]">
          <div>
            <span className="font-semibold">Patient Name:</span> {patientFullName}
          </div>
          <div>
            <span className="font-semibold">Patient ID:</span>{' '}
            <span className="font-mono font-semibold">{visit.patient.patientCode}</span>
          </div>
          <div>
            <span className="font-semibold">Age / Gender:</span>{' '}
            {visit.patient.ageYears !== null ? `${visit.patient.ageYears} yrs` : 'N/A'} / {visit.patient.gender}
          </div>
          <div>
            <span className="font-semibold">Mobile:</span> {visit.patient.phone}
          </div>
          <div>
            <span className="font-semibold">Doctor:</span>{' '}
            <span className="font-bold">{visit.doctor.name}</span>
          </div>
          <div>
            <span className="font-semibold">Department:</span>{' '}
            {visit.doctor.departmentName}
            {visit.doctor.specialization ? ` (${visit.doctor.specialization})` : ''}
          </div>
        </div>

        {/* FEE & PAYMENT ROW */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 border-b-2 border-slate-900 py-1.5 text-[8pt] bg-slate-50 px-2">
          <div>
            <span className="font-semibold">Fee:</span> {currency}
            {visit.billing.consultationFee.toFixed(2)}
          </div>
          <div>
            <span className="font-semibold">Received:</span> {currency}
            {visit.billing.amountPaid.toFixed(2)}
          </div>
          <div>
            <span className="font-semibold">Balance:</span> {currency}
            {visit.billing.balance.toFixed(2)}
          </div>
          <div>
            <span className="font-semibold">Status:</span> {visit.billing.paymentStatus}
            {visit.billing.paymentMethod ? ` (${visit.billing.paymentMethod})` : ''}
          </div>
          {visit.billing.receiptNumber && (
            <div>
              <span className="font-semibold">Receipt:</span> {visit.billing.receiptNumber}
            </div>
          )}
        </div>
      </div>

      {/* LARGE BLANK WRITING AREA FOR HANDWRITTEN PRESCRIPTION */}
      <div className="flex-1 flex flex-col pt-2 pb-1">
        <div className="text-[9pt] font-bold uppercase tracking-wider text-slate-700 mb-1">
          DOCTOR&apos;S PRESCRIPTION
        </div>
        <div className="flex-1 border border-slate-300 rounded-sm p-2">
          {/* Intentionally blank for doctor's handwritten prescription */}
        </div>
      </div>

      {/* BOTTOM SIGNATURE & DATE */}
      <div className="pt-2 flex items-end justify-between text-[8pt]">
        <div className="text-[7.5pt] text-slate-500">
          {visit.appointment.appointmentCode}
        </div>
        <div className="flex items-end gap-12">
          <div>
            <div className="w-36 border-b border-slate-800 mb-0.5" />
            <div className="text-[7.5pt] font-semibold text-center">Date</div>
          </div>
          <div>
            <div className="w-44 border-b border-slate-800 mb-0.5" />
            <div className="text-[7.5pt] font-semibold text-center">Doctor&apos;s Signature</div>
          </div>
        </div>
      </div>
    </div>
  );
}