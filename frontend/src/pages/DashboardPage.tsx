import React, { useEffect, useState } from 'react';
import {
  Activity,
  BedDouble,
  Calendar,
  CreditCard,
  FlaskConical,
  Pill,
  RefreshCw,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

interface DashboardSummary {
  date: string;
  metrics: {
    totalPatients: number;
    todayRegistrations: number;
    todayAppointments: number;
    activeIpdPatients: number;
    availableBeds: number;
    pendingLabOrders: number;
    completedLabReports: number;
    pharmacySalesTotal: string;
    pharmacySalesCount: number;
    lowStockMedicines: number;
    expiringMedicines: number;
    dailyRevenue: string;
  };
  recentPatients: Array<{
    id: string;
    patientCode: string;
    firstName: string;
    lastName: string;
    gender: string;
    phone: string;
    createdAt: string;
  }>;
  recentPayments: Array<{
    id: string;
    receiptNumber: string;
    amount: string;
    paymentMethod: string;
    invoiceNumber: string;
    patientName: string;
    patientCode: string;
    paidAt: string;
  }>;
}

export function DashboardPage() {
  const { hospital } = useAuth();
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = async (dateStr: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardSummary>(
        `/dashboard/summary?date=${encodeURIComponent(dateStr)}`,
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary(selectedDate);
  }, [selectedDate]);

  const currency = hospital.currencySymbol || '₹';
  const m = data?.metrics;

  const kpiCards = [
    { label: 'Total Patients', value: m?.totalPatients ?? 0, icon: Users, color: 'text-medical-600 bg-medical-50' },
    { label: "Today's Registrations", value: m?.todayRegistrations ?? 0, icon: Activity, color: 'text-emerald-600 bg-emerald-50' },
    { label: "Today's Appointments", value: m?.todayAppointments ?? 0, icon: Calendar, color: 'text-indigo-600 bg-indigo-50' },
    { label: 'Active IPD Patients', value: m?.activeIpdPatients ?? 0, icon: BedDouble, color: 'text-sky-600 bg-sky-50' },
    { label: 'Available Beds', value: m?.availableBeds ?? 0, icon: BedDouble, color: 'text-teal-600 bg-teal-50' },
    { label: 'Pending Lab Orders', value: m?.pendingLabOrders ?? 0, icon: FlaskConical, color: 'text-amber-600 bg-amber-50' },
    { label: 'Completed Lab Reports', value: m?.completedLabReports ?? 0, icon: FlaskConical, color: 'text-emerald-600 bg-emerald-50' },
    { label: 'Pharmacy Sales', value: `${currency}${m?.pharmacySalesTotal ?? '0.00'}`, icon: Pill, color: 'text-violet-600 bg-violet-50' },
    { label: 'Low-Stock Medicines', value: m?.lowStockMedicines ?? 0, icon: AlertTriangle, color: 'text-orange-600 bg-orange-50' },
    { label: 'Expiring Medicines', value: m?.expiringMedicines ?? 0, icon: AlertTriangle, color: 'text-red-600 bg-red-50' },
    { label: 'Daily Revenue', value: `${currency}${m?.dailyRevenue ?? '0.00'}`, icon: CreditCard, color: 'text-medical-700 bg-medical-50' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hospital Dashboard</h1>
          <p className="text-sm text-slate-500">
            Live operational metrics from PostgreSQL
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
          />
          <button
            onClick={() => loadSummary(selectedDate)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center justify-between"
            >
              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                  {card.label}
                </div>
                <div className="text-2xl font-bold text-slate-900 mt-1">
                  {loading ? '—' : card.value}
                </div>
              </div>
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${card.color}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 font-semibold text-slate-800">
            Recent Patient Registrations
          </div>
          {data && data.recentPatients.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {data.recentPatients.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium text-slate-900">
                      {p.firstName} {p.lastName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.patientCode} • {p.gender} • {p.phone}
                    </div>
                  </div>
                  <div className="text-xs text-slate-400">
                    {new Date(p.createdAt).toLocaleDateString()}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-6 text-sm text-slate-500 text-center">
              No patient registrations recorded yet.
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 font-semibold text-slate-800">
            Recent Transactions
          </div>
          {data && data.recentPayments.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {data.recentPayments.map((pay) => (
                <div key={pay.id} className="px-5 py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium text-slate-900">
                      {pay.patientName} ({pay.receiptNumber})
                    </div>
                    <div className="text-xs text-slate-500">
                      {pay.invoiceNumber} • {pay.paymentMethod}
                    </div>
                  </div>
                  <div className="font-semibold text-emerald-700">
                    {currency}{pay.amount}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-6 text-sm text-slate-500 text-center">
              No payment transactions recorded yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
