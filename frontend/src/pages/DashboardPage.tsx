import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BedDouble,
  Building2,
  Calendar,
  ClipboardList,
  CreditCard,
  FlaskConical,
  Package,
  Pill,
  Search,
  Settings,
  Stethoscope,
  Truck,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  BarChart3,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { apiFetch } from '../services/api';

interface QuickLink {
  label: string;
  description: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

type Tone = 'medical' | 'emerald' | 'indigo' | 'amber' | 'red' | 'slate';

interface DashboardKpi {
  key: string;
  label: string;
  value: string | number;
  tone: Tone;
  isCurrency?: boolean;
}

interface DashboardSectionRow {
  id: string;
  primary: string;
  secondary: string;
  badge?: string;
  badgeTone?: Tone;
}

interface DashboardSection {
  title: string;
  emptyText: string;
  rows: DashboardSectionRow[];
}

interface DashboardPayload {
  date: string;
  roleCode: string;
  title: string;
  subtitle: string;
  kpis: DashboardKpi[];
  sections: DashboardSection[];
}

const ROLE_LINKS: Record<string, { title: string; subtitle: string; links: QuickLink[] }> = {
  RECEPTIONIST: {
    title: 'Reception Desk',
    subtitle: 'Register patients, select doctor, confirm fee, and print the consultation sheet.',
    links: [
      { label: 'Register Patient', description: 'New patient registration & print sheet', to: '/reception', icon: UserPlus },
      { label: 'Patient Search', description: 'Find existing patient records', to: '/patients', icon: Search },
      { label: 'Appointments', description: 'Book & manage doctor appointments', to: '/appointments', icon: Calendar },
      { label: 'OPD Queue', description: 'Walk-in check-in & waiting list', to: '/reception', icon: ClipboardList },
    ],
  },
  DOCTOR: {
    title: 'Doctor Workspace',
    subtitle: 'Access your assigned patients, consultations, and appointments.',
    links: [
      { label: 'My Patients', description: 'View assigned patient records', to: '/patients', icon: Users },
      { label: 'Consultations', description: 'OPD observations & notes', to: '/opd', icon: Activity },
      { label: 'Appointments', description: 'View scheduled appointments', to: '/appointments', icon: Calendar },
    ],
  },
  LAB_TECHNICIAN: {
    title: 'Laboratory Workbench',
    subtitle: 'Manage lab orders, sample collection, and enter test results.',
    links: [
      { label: 'Laboratory Orders', description: 'View pending lab test orders', to: '/laboratory', icon: FlaskConical },
      { label: 'Sample Collection', description: 'Record & update sample status', to: '/laboratory', icon: ClipboardList },
      { label: 'Enter Results', description: 'Enter draft or submit test values', to: '/laboratory', icon: Activity },
    ],
  },
  LAB_ADMIN: {
    title: 'Laboratory Administration',
    subtitle: 'Verify submitted test results, print reports, and configure lab tests.',
    links: [
      { label: 'Verify Results', description: 'Review & approve or reject results', to: '/laboratory', icon: FlaskConical },
      { label: 'Laboratory Reports', description: 'View & download lab reports', to: '/reports', icon: BarChart3 },
      { label: 'Test Configuration', description: 'Manage lab tests and parameters', to: '/laboratory', icon: Settings },
    ],
  },
  PHARMACIST: {
    title: 'Pharmacy Counter',
    subtitle: 'View prescriptions and dispense medicines.',
    links: [
      { label: 'Prescriptions', description: 'View active doctor prescriptions', to: '/pharmacy', icon: ClipboardList },
      { label: 'Dispensing', description: 'Dispense medicines & print invoice', to: '/pharmacy', icon: Pill },
    ],
  },
  INVENTORY_MANAGER: {
    title: 'Inventory & Store',
    subtitle: 'Manage medicine catalog, stock batches, suppliers, and purchases.',
    links: [
      { label: 'Medicines', description: 'Medicine catalog & stock levels', to: '/pharmacy', icon: Pill },
      { label: 'Stock', description: 'Batches, expiry & adjustments', to: '/inventory', icon: Package },
      { label: 'Suppliers', description: 'Manage suppliers & purchase orders', to: '/suppliers', icon: Truck },
    ],
  },
  ACCOUNTANT: {
    title: 'Billing & Accounts',
    subtitle: 'Manage patient billing, payments, invoices, and financial reports.',
    links: [
      { label: 'Billing', description: 'Invoices, partial payments & refunds', to: '/billing', icon: CreditCard },
      { label: 'Payments', description: 'Expenses & financial accounts', to: '/accounts', icon: ClipboardList },
      { label: 'Reports', description: 'Collection & financial reports', to: '/reports', icon: BarChart3 },
    ],
  },
  WARD_NURSE: {
    title: 'Ward & Nursing Station',
    subtitle: 'View assigned patients, ward beds, vitals, and nursing notes.',
    links: [
      { label: 'Assigned Patients', description: 'View admitted ward patients', to: '/ipd', icon: Users },
      { label: 'Ward & Bed Information', description: 'Check bed availability & transfers', to: '/ipd', icon: BedDouble },
      { label: 'Vitals & Nursing Notes', description: 'Record vitals, notes & MAR', to: '/ipd', icon: Activity },
    ],
  },
  SUPER_ADMIN: {
    title: 'Hospital Administration',
    subtitle: 'Manage employee accounts, doctors, departments, and hospital settings.',
    links: [
      { label: 'User Management', description: 'Create & manage employee logins', to: '/users', icon: UserCog },
      { label: 'Staff Management', description: 'Hospital employees & departments', to: '/staff', icon: UserCheck },
      { label: 'Doctors', description: 'Doctor profiles, fees & specializations', to: '/doctors', icon: Stethoscope },
      { label: 'Hospital Settings', description: 'Hospital name, address, logo & contact', to: '/settings', icon: Settings },
    ],
  },
};

const TONE_STYLES: Record<Tone, { bg: string; text: string; bar: string; badge: string }> = {
  medical: { bg: 'bg-medical-50', text: 'text-medical-700', bar: 'bg-medical-500', badge: 'bg-medical-50 text-medical-700' },
  emerald: { bg: 'bg-emerald-50', text: 'text-emerald-700', bar: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700' },
  indigo: { bg: 'bg-indigo-50', text: 'text-indigo-700', bar: 'bg-indigo-500', badge: 'bg-indigo-50 text-indigo-700' },
  amber: { bg: 'bg-amber-50', text: 'text-amber-700', bar: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700' },
  red: { bg: 'bg-red-50', text: 'text-red-700', bar: 'bg-red-500', badge: 'bg-red-50 text-red-700' },
  slate: { bg: 'bg-slate-50', text: 'text-slate-700', bar: 'bg-slate-500', badge: 'bg-slate-100 text-slate-700' },
};

export function DashboardPage() {
  const { user, hospital } = useAuth();
  const primaryRole = user?.roles?.[0] || 'RECEPTIONIST';
  const config = ROLE_LINKS[primaryRole] || ROLE_LINKS.SUPER_ADMIN;

  const [summary, setSummary] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<DashboardPayload>('/dashboard/summary');
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const symbol = hospital.currencySymbol || '';

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-medical-600">
            {hospital.hospitalName} • {primaryRole.replace(/_/g, ' ')}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Welcome, {user?.fullName || user?.username}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">{summary?.subtitle || config.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-sm font-medium text-slate-600 bg-slate-50 px-3.5 py-2 rounded-lg border border-slate-200 shrink-0">
            {todayFormatted}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-medical-600 hover:border-medical-300 disabled:opacity-50"
            title="Refresh metrics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-4">{error}</div>
      ) : null}

      {loading && !summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-200 p-5 h-24 animate-pulse" />
          ))}
        </div>
      ) : null}

      {summary && summary.kpis.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {summary.kpis.map((kpi) => {
            const tone = TONE_STYLES[kpi.tone] || TONE_STYLES.slate;
            const display = kpi.isCurrency ? `${symbol}${kpi.value}` : kpi.value;
            return (
              <div key={kpi.key} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm relative overflow-hidden">
                <span className={`absolute left-0 top-0 bottom-0 w-1 ${tone.bar}`} />
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{kpi.label}</div>
                <div className={`mt-2 text-2xl font-bold ${tone.text}`}>{display}</div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {config.links.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              to={item.to}
              className="group bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:border-medical-400 hover:shadow-md transition-all flex items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-lg bg-medical-50 text-medical-600 flex items-center justify-center shrink-0 group-hover:bg-medical-600 group-hover:text-white transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-semibold text-slate-900 group-hover:text-medical-700">{item.label}</div>
                  <div className="text-xs text-slate-500 mt-1">{item.description}</div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-medical-600 shrink-0 mt-1" />
            </Link>
          );
        })}
      </div>

      {summary && summary.sections.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {summary.sections.map((section) => (
            <div key={section.title} className="bg-white rounded-xl border border-slate-200 shadow-sm">
              <div className="px-5 py-3.5 border-b border-slate-100">
                <h2 className="font-semibold text-slate-900 text-sm">{section.title}</h2>
              </div>
              {section.rows.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-slate-400">{section.emptyText}</div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {section.rows.map((row) => {
                    const tone = TONE_STYLES[row.badgeTone || 'slate'] || TONE_STYLES.slate;
                    return (
                      <li key={row.id} className="px-5 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-800 truncate">{row.primary}</div>
                          <div className="text-xs text-slate-500 truncate">{row.secondary}</div>
                        </div>
                        {row.badge ? (
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${tone.badge}`}>
                            {row.badge}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}