import React from 'react';
import { HospitalSettings } from '../types/auth';
import { SavedVisitSheet } from '../pages/ReceptionPage';

interface Props {
  hospital: HospitalSettings;
  visit: SavedVisitSheet;
}

export function ConsultationPrintSheet({ hospital, visit }: Props) {
  const addressParts = [
    hospital.addressLine1,
    hospital.addressLine2,
    hospital.city,
    hospital.state,
    hospital.postalCode,
  ].filter(Boolean);

  const patientFullName = `${visit.patient.firstName} ${visit.patient.lastName}`.trim();
  const visitDate = new Date(visit.appointment.scheduledAt);
  const doctorQual = [visit.doctor.qualification, visit.doctor.specialization]
    .filter(Boolean)
    .join(' — ');
  const doctorDisplay = (visit.doctor.name || '').replace(/^dr\.?\s+/i, '').trim();

  return (
    <div className="hidden print:flex a4-print-sheet flex-col bg-white text-slate-900">
      {/* CENTERED BRANDING HEADER */}
      <div className="text-center">
        {hospital.logoUrl && (
          <img
            src={hospital.logoUrl}
            alt={hospital.hospitalName}
            className="w-14 h-14 object-contain mx-auto mb-2"
          />
        )}
        <h1 className="text-3xl font-extrabold tracking-[3px] uppercase text-[#1e3a5f] leading-none">
          {hospital.hospitalName}
        </h1>
        <div className="mt-1 text-[13px] tracking-[6px] font-semibold uppercase text-[#24527f]">
          Super Speciality
        </div>
        {addressParts.length > 0 && (
          <p className="mt-3 text-[12.5px] text-slate-600 leading-snug">
            {addressParts.join(', ')}
          </p>
        )}
        {hospital.phone && (
          <p className="text-[12.5px] text-slate-600 leading-snug">Phone: {hospital.phone}</p>
        )}
      </div>

      <div className="h-[2px] bg-gradient-to-r from-transparent via-[#1e3a5f] to-transparent my-4" />

      {/* DOCTOR DETAILS (first) + DATE */}
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <div className="flex items-baseline gap-1">
          <span className="text-[13px] font-bold text-[#1e3a5f]">Dr.</span>
          <span className="text-[13px] font-bold">{doctorDisplay || visit.doctor.name}</span>
          {doctorQual && <span className="text-[12.5px] text-slate-600">{doctorQual}</span>}
        </div>
        <div className="text-[12.5px]">
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Date</span>
          <span>{visitDate.toLocaleDateString()}</span>{' '}
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Time</span>
          <span>{visitDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      </div>

      {/* PATIENT DETAILS */}
      <div className="grid grid-cols-3 gap-x-6 gap-y-1.5 text-[12.5px]">
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Patient</span>
          <span>{patientFullName}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Patient ID</span>
          <span className="font-mono font-semibold">{visit.patient.patientCode}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Age</span>
          <span>{visit.patient.ageYears !== null ? `${visit.patient.ageYears} yrs` : 'N/A'}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Gender</span>
          <span>{visit.patient.gender}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Mobile</span>
          <span>{visit.patient.phone}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Department</span>
          <span>{visit.doctor.departmentName}</span>
        </div>
      </div>

      {/* VITALS (left) + PRESCRIPTION AREA */}
      <div className="flex-1 grid grid-cols-[132px_1fr] gap-6 mt-5">
        <div className="border-r border-dashed border-slate-300 pr-4">
          <h3 className="text-[11px] tracking-[1.5px] font-bold text-[#1e3a5f] mb-4">VITALS</h3>
          <div className="mb-5">
            <div className="text-[11.5px] font-semibold mb-3">Height</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-5">
            <div className="text-[11.5px] font-semibold mb-3">Weight</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-5">
            <div className="text-[11.5px] font-semibold mb-3">SpO2</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
        </div>

        <div className="relative">
          <span className="absolute left-0 top-1/2 -translate-y-1/2 font-serif text-[44px] font-bold text-[#1e3a5f]">
            &#8478;
          </span>
        </div>
      </div>

      {/* SIGNATURE (bottom right) */}
      <div className="flex justify-end mt-6">
        <div className="text-center text-[11.5px] text-slate-600">
          <div className="w-52 border-t border-slate-400 mb-1" />
          Doctor&apos;s Signature
        </div>
      </div>
    </div>
  );
}