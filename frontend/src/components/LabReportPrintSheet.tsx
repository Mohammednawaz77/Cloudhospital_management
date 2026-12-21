import React from 'react';
import { HospitalSettings } from '../types/auth';

export interface LabPrintOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  patient: { firstName: string; lastName: string; patientCode: string };
  doctor?: { id: string; staff: { firstName: string; lastName: string } } | null;
  items: Array<{
    id: string;
    status: string;
    labTest: { name: string; code: string; sampleType: string };
    results: Array<{
      id: string;
      status: string;
      technicianNotes: string | null;
      parameters: Array<{
        value: string;
        abnormalFlag: string | null;
        unit?: string | null;
        referenceRange?: string | null;
        labTestParameter: {
          name: string;
          unit?: string | null;
          referenceRange?: string | null;
          normalMin?: number | string | null;
          normalMax?: number | string | null;
        };
      }>;
      verifications: Array<{ decision: string; comments: string | null; verifiedAt: string }>;
    }>;
  }>;
}

interface Props {
  hospital: HospitalSettings;
  order: LabPrintOrder;
}

export function LabReportPrintSheet({ hospital, order }: Props) {
  const addressParts = [
    hospital.addressLine1,
    hospital.addressLine2,
    hospital.city,
    hospital.state,
    hospital.postalCode,
  ].filter(Boolean);

  const orderedDate = new Date(order.orderedAt);
  const patientFullName = `${order.patient.firstName} ${order.patient.lastName}`.trim();

  const fmtRange = (v: number | string | null | undefined) =>
    v === null || v === undefined || v === '' ? '—' : String(Number(v));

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
              LABORATORY REPORT
            </div>
            <div className="text-[9.5pt] text-slate-600 mt-0.5">
              Date: {orderedDate.toLocaleDateString()}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-slate-400 py-2 text-[10.5pt]">
          <div>
            <span className="font-semibold">Patient Name:</span> {patientFullName}
          </div>
          <div>
            <span className="font-semibold">Patient ID:</span>{' '}
            <span className="font-mono font-semibold">{order.patient.patientCode}</span>
          </div>
          <div>
            <span className="font-semibold">Order No:</span>{' '}
            <span className="font-mono font-semibold">{order.orderNumber}</span>
          </div>
          <div>
            <span className="font-semibold">Status:</span> {order.status}
          </div>
          {order.doctor?.staff && (
            <div>
              <span className="font-semibold">Referring Doctor:</span>{' '}
              Dr. {order.doctor.staff.firstName} {order.doctor.staff.lastName}
            </div>
          )}
        </div>

        <div className="mt-3 space-y-4">
          {order.items.map((item) => {
            const latest = item.results[0];
            const verification = latest?.verifications?.[0];
            return (
              <div key={item.id} className="border border-slate-300 rounded-sm p-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-1 mb-2">
                  <div className="font-bold text-[11.5pt]">
                    {item.labTest.name} <span className="text-slate-500">({item.labTest.code})</span>
                  </div>
                  <div className="text-[9.5pt] text-slate-600">Sample: {item.labTest.sampleType}</div>
                </div>
                {latest ? (
                  <table className="w-full text-[10.5pt]">
                    <thead>
                      <tr className="border-b border-slate-300 text-left">
                        <th className="py-1 font-semibold">Parameter</th>
                        <th className="py-1 font-semibold text-right">Value</th>
                        <th className="py-1 font-semibold">Unit</th>
                        <th className="py-1 font-semibold">Reference Range</th>
                        <th className="py-1 font-semibold text-right">Min</th>
                        <th className="py-1 font-semibold text-right">Max</th>
                        <th className="py-1 font-semibold text-center">Flag</th>
                      </tr>
                    </thead>
                    <tbody>
                      {latest.parameters.map((p, idx) => (
                        <tr key={idx} className="border-b border-slate-100">
                          <td className="py-1">{p.labTestParameter.name}</td>
                          <td className="py-1 text-right font-medium">{p.value}</td>
                          <td className="py-1 whitespace-nowrap">
                            {p.labTestParameter.unit || p.unit || '—'}
                          </td>
                          <td className="py-1 whitespace-nowrap">
                            {p.labTestParameter.referenceRange || p.referenceRange || '—'}
                          </td>
                          <td className="py-1 text-right whitespace-nowrap">{fmtRange(p.labTestParameter.normalMin)}</td>
                          <td className="py-1 text-right whitespace-nowrap">{fmtRange(p.labTestParameter.normalMax)}</td>
                          <td className="py-1 text-center">
                            {p.abnormalFlag === 'CRITICAL' ? (
                              <span className="font-bold text-red-700">Critical</span>
                            ) : p.abnormalFlag === 'HIGH' ? (
                              <span className="font-bold text-red-600">High</span>
                            ) : p.abnormalFlag === 'LOW' ? (
                              <span className="font-bold text-amber-600">Low</span>
                            ) : (
                              <span className="text-slate-600">Normal</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="text-[10pt] text-slate-500 italic">Result pending.</div>
                )}
                {latest?.technicianNotes && (
                  <div className="text-[9.5pt] text-slate-600 mt-2">
                    <span className="font-semibold">Notes:</span> {latest.technicianNotes}
                  </div>
                )}
                {verification && (
                  <div className="text-[9.5pt] text-slate-600 mt-1">
                    <span className="font-semibold">Verified:</span> {verification.decision}
                    {verification.comments ? ` — ${verification.comments}` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="pt-4 flex items-end justify-end gap-12 text-[10pt]">
        <div>
          <div className="w-36 border-b border-slate-800 mb-0.5" />
          <div className="text-[9pt] font-semibold text-center">Date</div>
        </div>
        <div>
          <div className="w-44 border-b border-slate-800 mb-0.5" />
          <div className="text-[9pt] font-semibold text-center">Verified By (Lab Admin)</div>
        </div>
      </div>
    </div>
  );
}