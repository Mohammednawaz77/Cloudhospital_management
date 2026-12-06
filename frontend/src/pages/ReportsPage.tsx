import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '../services/api';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

const REPORT_TYPES = [
  { id: 'patient-registrations', label: 'Patient Registrations' },
  { id: 'opd-visits', label: 'OPD Consultations' },
  { id: 'ipd-admissions', label: 'IPD Admissions' },
  { id: 'lab-orders', label: 'Laboratory Orders & Revenue' },
  { id: 'pharmacy-sales', label: 'Pharmacy Sales' },
  { id: 'stock-movements', label: 'Stock Movements' },
  { id: 'daily-collections', label: 'Daily Collections' },
  { id: 'outstanding-payments', label: 'Outstanding Payments' },
];

export function ReportsPage() {
  const [type, setType] = useState('patient-registrations');
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<{ title: string; columns: string[]; rows: string[][] } | null>(null);

  const loadReport = async () => {
    const data = await apiFetch<{ title: string; columns: string[]; rows: string[][] }>(
      `/reports/${type}?from=${from}&to=${to}`,
    );
    setReport(data);
  };

  useEffect(() => {
    loadReport();
  }, [type, from, to]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Reports & Analytics</h1>
          <p className="text-sm text-slate-500">Live operational and financial reports with CSV & PDF export</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={type} onChange={(e) => setType(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white">
            {REPORT_TYPES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white" />
          <a href={`${API_BASE}/reports/${type}/export.csv?from=${from}&to=${to}`} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-white text-sm font-medium hover:bg-slate-50">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> CSV
          </a>
          <a href={`${API_BASE}/reports/${type}/export.pdf?from=${from}&to=${to}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            <Download className="w-4 h-4" /> PDF
          </a>
        </div>
      </div>

      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">{report?.title || 'Report'}</div>
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
            <tr>
              {report?.columns.map((c) => <th key={c} className="px-4 py-3">{c}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!report || report.rows.length === 0 ? (
              <tr><td colSpan={report?.columns.length || 1} className="px-4 py-8 text-center text-slate-400">No records found for this date range.</td></tr>
            ) : (
              report.rows.map((row, idx) => (
                <tr key={idx}>
                  {row.map((cell, cidx) => <td key={cidx} className="px-4 py-3">{cell}</td>)}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
