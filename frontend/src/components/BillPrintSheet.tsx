import React from 'react';
import { HospitalSettings } from '../types/auth';

export interface BillPrintData {
  invoiceNumber: string;
  date: string;
  billType: string;
  patient: {
    patientCode: string;
    firstName: string;
    lastName: string;
    phone: string;
    ageYears?: number | null;
    gender?: string;
  };
  doctorName?: string;
  items: Array<{
    description: string;
    itemType: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  status: string;
  paymentMethod: string;
}

interface Props {
  hospital: HospitalSettings;
  bill: BillPrintData;
}

export function BillPrintSheet({ hospital, bill }: Props) {
  const currency = hospital.currencySymbol || '₹';
  const addressParts = [
    hospital.addressLine1,
    hospital.addressLine2,
    hospital.city,
    hospital.state,
    hospital.postalCode,
  ].filter(Boolean);

  const patientFullName = `${bill.patient.firstName} ${bill.patient.lastName}`.trim();
  const billDate = new Date(bill.date);
  const doctorDisplay = (bill.doctorName || '').replace(/^dr\.?\s+/i, '').trim();
  const statusText =
    bill.status === 'PAID'
      ? 'PAID'
      : bill.status === 'PARTIAL'
        ? 'PARTIALLY PAID'
        : 'UNPAID';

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

      {/* BILL TITLE + NUMBER + DATE */}
      <div className="flex items-end justify-between mb-3">
        <div className="text-[15px] font-bold tracking-[2px] uppercase text-[#1e3a5f]">
          Bill / Receipt
        </div>
        <div className="text-right text-[12px] text-slate-700">
          <div>
            <span className="font-semibold text-[#1e3a5f]">Bill No:</span>{' '}
            <span className="font-mono font-semibold">{bill.invoiceNumber}</span>
          </div>
          <div>
            <span className="font-semibold text-[#1e3a5f]">Date:</span>{' '}
            {billDate.toLocaleDateString()}{' '}
            <span className="font-semibold text-[#1e3a5f]">Time:</span>{' '}
            {billDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      </div>

      {/* PATIENT DETAILS */}
      <div className="grid grid-cols-3 gap-x-6 gap-y-1.5 text-[12.5px] border-y border-slate-300 py-2">
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Patient</span>
          <span>{patientFullName}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Patient ID</span>
          <span className="font-mono font-semibold">{bill.patient.patientCode}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Mobile</span>
          <span>{bill.patient.phone}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Age</span>
          <span>{bill.patient.ageYears != null ? `${bill.patient.ageYears} yrs` : 'N/A'}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Gender</span>
          <span>{bill.patient.gender || 'N/A'}</span>
        </div>
        <div>
          <span className="font-semibold text-[#1e3a5f] mr-1.5">Bill Type</span>
          <span>{bill.billType}</span>
        </div>
        {bill.doctorName && (
          <div className="col-span-3">
            <span className="font-bold text-[#1e3a5f] mr-1">Dr.</span>
            <span className="font-bold">{doctorDisplay || bill.doctorName}</span>
          </div>
        )}
      </div>

      {/* ITEMS TABLE */}
      <table className="w-full mt-4 text-[12.5px] border-collapse">
        <thead>
          <tr className="bg-slate-100 text-slate-700">
            <th className="border border-slate-300 px-3 py-1.5 text-left">#</th>
            <th className="border border-slate-300 px-3 py-1.5 text-left">Description</th>
            <th className="border border-slate-300 px-3 py-1.5 text-center">Qty</th>
            <th className="border border-slate-300 px-3 py-1.5 text-right">Unit</th>
            <th className="border border-slate-300 px-3 py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((it, idx) => (
            <tr key={idx}>
              <td className="border border-slate-300 px-3 py-1.5">{idx + 1}</td>
              <td className="border border-slate-300 px-3 py-1.5">{it.description}</td>
              <td className="border border-slate-300 px-3 py-1.5 text-center">{it.quantity}</td>
              <td className="border border-slate-300 px-3 py-1.5 text-right">
                {currency}
                {it.unitPrice.toFixed(2)}
              </td>
              <td className="border border-slate-300 px-3 py-1.5 text-right">
                {currency}
                {it.lineTotal.toFixed(2)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* TOTALS */}
      <div className="flex justify-end mt-4">
        <div className="w-64 text-[13px] space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-600">Subtotal</span>
            <span className="font-semibold">
              {currency}
              {bill.subtotal.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between border-t border-slate-300 pt-1.5">
            <span className="font-semibold text-[#1e3a5f]">Total</span>
            <span className="font-bold text-[#1e3a5f]">
              {currency}
              {bill.totalAmount.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Amount Received</span>
            <span className="font-semibold text-emerald-700">
              {currency}
              {bill.paidAmount.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Balance</span>
            <span className="font-semibold text-amber-700">
              {currency}
              {bill.balance.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between items-center border-t border-slate-300 pt-1.5">
            <span className="text-slate-600">Payment Status</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                bill.status === 'PAID'
                  ? 'bg-emerald-100 text-emerald-700'
                  : bill.status === 'PARTIAL'
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-red-100 text-red-700'
              }`}
            >
              {statusText}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Payment Method</span>
            <span className="font-semibold">{bill.paymentMethod}</span>
          </div>
        </div>
      </div>

      {/* SIGNATURE */}
      <div className="flex justify-end mt-10">
        <div className="text-center text-[11.5px] text-slate-600">
          <div className="w-52 border-t border-slate-400 mb-1" />
          Authorized Signature
        </div>
      </div>
    </div>
  );
}