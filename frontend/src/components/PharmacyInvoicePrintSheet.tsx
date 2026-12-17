import React from 'react';
import { HospitalSettings } from '../types/auth';

export interface PharmacyPrintSale {
  id: string;
  saleNumber: string;
  totalAmount: string;
  status: string;
  soldAt: string;
  customerName: string | null;
  patient: { patientCode: string; firstName: string; lastName: string } | null;
  items: Array<{
    quantity: number;
    unitPrice?: string;
    lineTotal?: string;
    medicine: { brandName: string; code: string };
  }>;
}

interface Props {
  hospital: HospitalSettings;
  sale: PharmacyPrintSale;
}

export function PharmacyInvoicePrintSheet({ hospital, sale }: Props) {
  const addressParts = [
    hospital.addressLine1,
    hospital.addressLine2,
    hospital.city,
    hospital.state,
    hospital.postalCode,
  ].filter(Boolean);

  const soldDate = new Date(sale.soldAt);
  const customerName = sale.patient
    ? `${sale.patient.firstName} ${sale.patient.lastName}`.trim()
    : sale.customerName || 'Walk-in Customer';
  const currency = hospital.currencySymbol || '₹';

  return (
    <div className="hidden print:flex a4-print-sheet flex-col justify-between bg-white text-slate-900 text-[11pt] leading-tight">
      <div>
        <div className="border-b-2 border-slate-900 pb-2 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            {hospital.logoUrl && (
              <img src={hospital.logoUrl} alt={hospital.hospitalName} className="w-16 h-16 object-contain shrink-0" />
            )}
            <div>
              <h1 className="text-xl font-bold tracking-tight uppercase text-slate-900 leading-tight">
                {hospital.hospitalName}
              </h1>
              {addressParts.length > 0 && (
                <p className="text-[10pt] text-slate-700 leading-tight">{addressParts.join(', ')}</p>
              )}
              <p className="text-[10pt] text-slate-700 leading-tight">
                {hospital.phone ? `Phone: ${hospital.phone}` : ''}
                {hospital.registrationNumber ? `  |  Reg No: ${hospital.registrationNumber}` : ''}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10pt] font-bold uppercase tracking-wider border border-slate-900 px-2 py-0.5">
              PHARMACY INVOICE
            </div>
            <div className="text-[9.5pt] text-slate-600 mt-0.5">
              Date: {soldDate.toLocaleDateString()} {soldDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-slate-400 py-2 text-[10.5pt]">
          <div>
            <span className="font-semibold">Customer:</span> {customerName}
          </div>
          <div>
            <span className="font-semibold">Invoice No:</span>{' '}
            <span className="font-mono font-semibold">{sale.saleNumber}</span>
          </div>
          {sale.patient && (
            <div>
              <span className="font-semibold">Patient ID:</span>{' '}
              <span className="font-mono font-semibold">{sale.patient.patientCode}</span>
            </div>
          )}
          <div>
            <span className="font-semibold">Status:</span> {sale.status}
          </div>
        </div>

        <table className="w-full text-[10.5pt] mt-3 border-collapse">
          <thead>
            <tr className="border-b border-slate-500 text-left">
              <th className="py-1 pr-2 font-semibold">#</th>
              <th className="py-1 pr-2 font-semibold">Medicine</th>
              <th className="py-1 pr-2 font-semibold text-right">Qty</th>
              <th className="py-1 pr-2 font-semibold text-right">Unit Price</th>
              <th className="py-1 font-semibold text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {sale.items.map((it, idx) => (
              <tr key={idx} className="border-b border-slate-200">
                <td className="py-1 pr-2">{idx + 1}</td>
                <td className="py-1 pr-2">
                  {it.medicine.brandName} <span className="text-slate-500">({it.medicine.code})</span>
                </td>
                <td className="py-1 pr-2 text-right">{it.quantity}</td>
                <td className="py-1 pr-2 text-right">
                  {it.unitPrice !== undefined ? `${currency}${it.unitPrice}` : '-'}
                </td>
                <td className="py-1 text-right">
                  {it.lineTotal !== undefined ? `${currency}${it.lineTotal}` : '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pt-3">
        <div className="flex justify-end">
          <div className="w-64 text-[11pt] space-y-1">
            <div className="flex justify-between font-bold text-[12pt] border-t border-slate-800 pt-1">
              <span>Total</span>
              <span>
                {currency}
                {sale.totalAmount}
              </span>
            </div>
          </div>
        </div>
        <div className="pt-6 flex items-end justify-end gap-12 text-[10pt]">
          <div>
            <div className="w-36 border-b border-slate-800 mb-0.5" />
            <div className="text-[9pt] font-semibold text-center">Date</div>
          </div>
          <div>
            <div className="w-44 border-b border-slate-800 mb-0.5" />
            <div className="text-[9pt] font-semibold text-center">Authorized Signature</div>
          </div>
        </div>
      </div>
    </div>
  );
}