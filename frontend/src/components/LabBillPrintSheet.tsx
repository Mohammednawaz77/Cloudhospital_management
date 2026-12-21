import React, { useEffect } from 'react';
import { HospitalSettings } from '../types/auth';

export interface LabBillOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  patient: { firstName: string; lastName: string; patientCode: string; phone?: string; gender?: string; ageYears?: number | null };
  doctor?: { id: string; staff: { firstName: string; lastName: string } } | null;
  invoice?: { id: string; invoiceNumber: string; totalAmount: number | string; paidAmount: number | string; status: string } | null;
  items: Array<{
    id: string;
    status: string;
    price: number | string;
    labTest: { name: string; code: string; sampleType?: string | null };
  }>;
}

interface Props {
  hospital: HospitalSettings;
  order: LabBillOrder;
}

export function LabBillPrintSheet({ hospital, order }: Props) {
  useEffect(() => {
    window.print();
  }, []);

  const addressParts = [
    hospital.addressLine1,
    hospital.addressLine2,
    hospital.city,
    hospital.state,
    hospital.postalCode,
  ].filter(Boolean);

  const orderedDate = new Date(order.orderedAt || Date.now());
  const patientFullName = `${order.patient?.firstName || ''} ${order.patient?.lastName || ''}`.trim() || 'Patient';
  const patientCode = order.patient?.patientCode || '—';

  const invoiceTotal = order.invoice ? Number(order.invoice.totalAmount || 0) : 0;
  const subtotal = order.items.reduce((s, i) => s + Number(i.price || 0), 0);
  const paid = order.invoice ? Number(order.invoice.paidAmount || 0) : 0;
  const total = invoiceTotal > 0 ? invoiceTotal : subtotal;
  const outstanding = Math.max(0, total - paid);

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
                {hospital.hospitalName || 'Hospital'}
              </h1>
              {addressParts.length > 0 && (
                <p className="text-[10pt] text-slate-700 leading-tight">{addressParts.join(', ')}</p>
              )}
              <p className="text-[10pt] text-slate-700 leading-tight">
                {hospital.phone ? `Phone: ${hospital.phone}` : ''}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10pt] font-bold uppercase tracking-wider border border-slate-900 px-2 py-0.5">
              LABORATORY BILL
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
            <span className="font-mono font-semibold">{patientCode}</span>
          </div>
          <div>
            <span className="font-semibold">Order No:</span>{' '}
            <span className="font-mono font-semibold">{order.orderNumber}</span>
          </div>
          <div>
            <span className="font-semibold">Status:</span> {order.status.replaceAll('_', ' ')}
          </div>
          {order.invoice && (
            <div>
              <span className="font-semibold">Bill No:</span>{' '}
              <span className="font-mono font-semibold">{order.invoice.invoiceNumber}</span>
            </div>
          )}
          {order.doctor?.staff && (
            <div>
              <span className="font-semibold">Referring Doctor:</span>{' '}
              Dr. {order.doctor.staff.firstName} {order.doctor.staff.lastName}
            </div>
          )}
        </div>

        <div className="mt-3 overflow-hidden rounded-lg border border-slate-300">
          <table className="w-full text-[10.5pt]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-left">
                <th className="py-2 px-4 font-semibold">Test</th>
                <th className="py-2 px-4 font-semibold text-right">Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2 px-4">
                    <div className="font-medium">{item.labTest?.name || 'Test'}</div>
                    <div className="text-xs text-slate-500">{item.labTest?.code || ''}
                    {item.labTest?.sampleType ? ` · ${item.labTest.sampleType}` : ''}
                    </div>
                  </td>
                  <td className="py-2 px-4 text-right font-medium">
                    ₹{Number(item.price || 0).toFixed(2)}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 border-t border-slate-300 font-bold">
                <td className="py-2 px-4">Total</td>
                <td className="py-2 px-4 text-right">₹{total.toFixed(2)}</td>
              </tr>
              {paid > 0 && (
                <tr className="border-t border-slate-200">
                  <td className="py-2 px-4">Paid</td>
                  <td className="py-2 px-4 text-right text-emerald-700">−₹{paid.toFixed(2)}</td>
                </tr>
              )}
              {outstanding > 0 && (
                <tr className="border-t border-slate-200 text-amber-700 font-semibold">
                  <td className="py-2 px-4">Outstanding</td>
                  <td className="py-2 px-4 text-right">₹{outstanding.toFixed(2)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {order.items.length > 0 && (
          <div className="mt-4 border-t border-slate-300 pt-3 text-[9pt] text-slate-600">
            Thank you for choosing {hospital.hospitalName || 'Hospital'}. This bill is for laboratory services rendered.
          </div>
        )}
      </div>

      <div className="pt-4 flex items-end justify-end gap-12 text-[10pt]">
        <div>
          <div className="w-36 border-b border-slate-800 mb-0.5" />
          <div className="text-[9pt] font-semibold text-center">Date</div>
        </div>
        <div>
          <div className="w-44 border-b border-slate-800 mb-0.5" />
          <div className="text-[9pt] font-semibold text-center">Authorised Signatory</div>
        </div>
      </div>
    </div>
  );
}
