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
    <div className="hidden print:flex a4-print-sheet flex-col bg-white text-slate-900 relative">
      {/* WATERMARK */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
        <div className="text-center opacity-5 transform rotate-[-15deg]">
          <div className="text-[60px] font-bold tracking-[10px] text-[#1e3a5f] leading-none">Cloud Hospital</div>
          <div className="text-[28px] font-semibold tracking-[5px] text-[#1e3a5f] leading-none mt-2">Emergency 24/7</div>
        </div>
      </div>

      {/* HEADER - LOGO LEFT, TITLE BLOCK RIGHT */}
      <div className="relative z-10 flex items-start gap-12 pb-4 border-b-2 border-slate-900">
        {/* LEFT: LOGO - LARGER */}
        <div className="flex-shrink-0">
          {hospital.logoUrl && (
            <img
              src={hospital.logoUrl}
              alt={hospital.hospitalName}
              className="w-40 h-40 object-contain"
            />
          )}
        </div>

        {/* RIGHT: HOSPITAL TITLE BLOCK - VERTICALLY ALIGNED WITH LOGO */}
        <div className="flex flex-col justify-center min-h-[160px] pt-8 text-center">
          <h1 className="text-4xl font-extrabold tracking-[4px] uppercase text-[#1e3a5f] leading-tight font-sans">
            CLOUD HOSPITAL
          </h1>
          <div className="mt-2 text-[16px] tracking-[6px] font-semibold uppercase text-[#24527f]">
            SUPER SPECIALITY
          </div>
          <div className="mt-3 text-[13px] text-slate-600 leading-snug italic max-w-xs mx-auto">
            Your health is our priority, always
          </div>
        </div>
      </div>

      {/* DOCTOR DETAILS + DATE */}
      <div className="relative z-10 flex items-baseline justify-between gap-3 my-4">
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
      <div className="relative z-10 grid grid-cols-3 gap-x-6 gap-y-1.5 text-[12.5px] mb-4">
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

      {/* DIVIDER LINE BELOW PATIENT DETAILS */}
      <div className="relative z-10 border-t-2 border-slate-900 my-4" />

      {/* MAIN CONTENT: LEFT PRESCRIPTION AREA (BLANK), RIGHT VITALS */}
      <div className="relative z-10 flex-1 grid grid-cols-[1fr_160px] gap-6">
        {/* LEFT: BLANK PRESCRIPTION AREA WITH Rx SYMBOL */}
        <div className="relative min-h-[400px] flex items-center">
          {/* Rx SYMBOL - LEFT SIDE, SLIGHTLY BELOW VERTICAL CENTER */}
          <span className="font-sans text-[36px] font-bold text-[#1e3a5f] translate-y-8 ml-4">
            &#8478;
          </span>
        </div>

        {/* RIGHT: VITALS */}
        <div className="border-l border-dashed border-slate-300 pl-4">
          <h3 className="text-[11px] tracking-[1.5px] font-bold text-[#1e3a5f] mb-4">VITALS</h3>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">BP</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">Pulse</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">Temp</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">RR</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">SpO2</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">Height</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">Weight</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
          <div className="mb-4">
            <div className="text-[11.5px] font-semibold mb-2">BMI</div>
            <div className="border-b border-dotted border-slate-400" />
          </div>
        </div>
      </div>

      {/* SIGNATURE (bottom right) */}
      <div className="relative z-10 flex justify-end mt-4">
        <div className="text-center text-[11.5px] text-slate-600">
          <div className="w-48 border-t border-slate-400 mb-1" />
          Doctor's Signature
        </div>
      </div>

      {/* FOOTER: ADDRESS */}
      <div className="relative z-10 mt-6 pt-4 border-t border-slate-300 text-center text-[10.5px] text-slate-600 leading-snug">
        {addressParts.length > 0 && <div>{addressParts.join(', ')}</div>}
        {hospital.phone && <div className="mt-0.5">Phone: {hospital.phone}</div>}
        {hospital.email && <div className="mt-0.5">{hospital.email}</div>}
        {hospital.registrationNumber && <div className="mt-0.5">Reg No: {hospital.registrationNumber}</div>}
      </div>
    </div>
  );
}