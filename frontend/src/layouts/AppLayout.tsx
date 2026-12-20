import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BedDouble,
  Building2,
  Calendar,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileText,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Pill,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Truck,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ConfirmDialog } from '../components/ui/Dialog';
import { BreakGlassDialog, canUseBreakGlass } from '../components/ui/BreakGlassDialog';
import { CommandPalette } from '../components/ui/CommandPalette';
import { ToastProvider } from '../components/ui/Toast';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const ROLE_NAV_MENUS: Record<string, NavItem[]> = {
  RECEPTIONIST: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Register Patient', to: '/reception', icon: UserPlus, permission: 'reception:manage' },
    { label: 'Billing', to: '/reception-billing', icon: CreditCard, permission: 'billing:write' },
    { label: 'Financial Dashboard', to: '/finance', icon: BarChart3, permission: 'billing:read' },
    { label: 'Patient Search', to: '/patients', icon: Users, permission: 'patients:read' },
    { label: 'Appointments', to: '/appointments', icon: Calendar, permission: 'appointments:read' },
  ],
  DOCTOR: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'My Patients', to: '/patients', icon: Users, permission: 'patients:read' },
    { label: 'Consultations', to: '/opd', icon: Activity, permission: 'opd:read' },
    { label: 'Appointments', to: '/appointments', icon: Calendar, permission: 'appointments:read' },
  ],
  LAB_TECHNICIAN: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Lab Orders & Results', to: '/laboratory', icon: FlaskConical, permission: 'lab:catalog_read' },
  ],
  LAB_ADMIN: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Result Verification', to: '/laboratory', icon: FlaskConical, permission: 'lab:catalog_read' },
    { label: 'Lab Bills', to: '/lab-bills', icon: FileText, permission: 'billing:write' },
    { label: 'Financial Dashboard', to: '/finance', icon: BarChart3, permission: 'billing:read' },
    { label: 'Lab Reports', to: '/reports', icon: BarChart3, permission: 'reports:read' },
  ],
  PHARMACIST: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Prescriptions & Dispensing', to: '/pharmacy', icon: Pill, permission: 'pharmacy:read' },
    { label: 'Financial Dashboard', to: '/finance', icon: BarChart3, permission: 'billing:read' },
  ],
  INVENTORY_MANAGER: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Medicines', to: '/pharmacy', icon: Pill, permission: 'pharmacy:read' },
    { label: 'Stock', to: '/inventory', icon: Package, permission: 'inventory:read' },
    { label: 'Suppliers & Purchases', to: '/suppliers', icon: Truck, permission: 'suppliers:manage' },
  ],
  ACCOUNTANT: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Billing & Payments', to: '/billing', icon: CreditCard, permission: 'billing:read' },
    { label: 'Financial Dashboard', to: '/finance', icon: BarChart3, permission: 'billing:read' },
    { label: 'Accounts', to: '/accounts', icon: Wallet, permission: 'accounts:manage' },
    { label: 'Reports', to: '/reports', icon: BarChart3, permission: 'reports:read' },
  ],
  WARD_NURSE: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Assigned Patients', to: '/patients', icon: Users, permission: 'patients:read' },
    { label: 'Wards, Beds & Vitals', to: '/ipd', icon: BedDouble, permission: 'ipd:read' },
  ],
  SUPER_ADMIN: [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
    { label: 'Lab Bills', to: '/lab-bills', icon: FileText, permission: 'billing:write' },
    { label: 'Financial Dashboard', to: '/finance', icon: BarChart3, permission: 'billing:read' },
    { label: 'User Management', to: '/users', icon: UserCog, permission: 'users:manage' },
    { label: 'Doctors & Staff', to: '/staff', icon: UserCheck, permission: 'staff:manage' },
    { label: 'Departments', to: '/doctors', icon: Stethoscope, permission: 'doctors:read' },
    { label: 'Laboratory', to: '/laboratory', icon: FlaskConical, permission: 'lab:catalog_read' },
    { label: 'Ward & Bed Setup', to: '/ward-setup', icon: BedDouble, permission: 'ipd:write' },
    { label: 'Hospital Settings', to: '/settings', icon: Settings, permission: 'settings:manage' },
  ],
};

const FALLBACK_NAV: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
];

export function AppLayout() {
  const { user, hospital, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const primaryRole = user?.roles?.[0] || '';
  const roleItems = ROLE_NAV_MENUS[primaryRole] || FALLBACK_NAV;
  const visibleNav = roleItems.filter(
    (item) => !item.permission || hasPermission(item.permission),
  );

  const [showLogout, setShowLogout] = useState(false);
  const [showBreakGlass, setShowBreakGlass] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountCloseTimer = useRef<number | null>(null);
  const openAccountMenu = () => {
    if (accountCloseTimer.current !== null) {
      window.clearTimeout(accountCloseTimer.current);
      accountCloseTimer.current = null;
    }
    setAccountOpen(true);
  };
  const scheduleCloseAccountMenu = () => {
    if (accountCloseTimer.current !== null) window.clearTimeout(accountCloseTimer.current);
    accountCloseTimer.current = window.setTimeout(() => setAccountOpen(false), 300);
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
      setShowLogout(false);
      navigate('/login', { replace: true, state: { loggedOut: true } });
    }
  };

  return (
    <ToastProvider>
    <div className="h-dvh overflow-hidden flex bg-[#EEF5F5] print:block print:h-auto print:overflow-visible print:bg-white">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-slate-900/50 lg:hidden print:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 h-dvh w-64 bg-gradient-to-b from-navy-900 via-[#0C3B36] to-medical-900 text-slate-100 flex flex-col shadow-2xl shadow-medical-900/20 transition-transform duration-200 lg:static lg:h-full lg:translate-x-0 print:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-navy-700">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-medical-400 to-medical-600 flex items-center justify-center shrink-0 shadow-lg shadow-medical-900/40 ring-1 ring-white/20">
              <Building2 className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm tracking-tight text-white truncate">
                {hospital.hospitalName || 'CloudHospital'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Hospital ERP
              </div>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-slate-400 hover:text-white"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-medical-500 to-medical-600 text-white shadow-lg shadow-medical-900/30 ring-1 ring-white/15'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div
          className="relative p-3 border-t border-white/10 bg-black/20"
          onMouseEnter={openAccountMenu}
          onMouseLeave={scheduleCloseAccountMenu}
        >
          {accountOpen && (
          <div className="absolute inset-x-3 bottom-full pb-2">
            <div className="rounded-2xl bg-white p-1.5 shadow-2xl shadow-slate-900/25 border border-slate-200 text-slate-700">
              <NavLink
                to="/change-password"
                onClick={() => setAccountOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-medical-50 hover:text-medical-700"
              >
                <KeyRound className="w-4 h-4" />
                Change Password
              </NavLink>
              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  setShowLogout(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-600 hover:bg-red-50"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </div>
          </div>
          )}
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            title="Account"
            onClick={() => setAccountOpen((v) => !v)}
            className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-medical-400"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-medical-400 to-sky-500 text-xs font-bold text-white shadow ring-1 ring-white/25">
              {(user?.fullName || 'U')
                .split(' ')
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0])
                .join('')}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-white">{user?.fullName}</span>
              <span className="block truncate text-[11px] text-slate-300">{user?.roles.join(', ')}</span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-300 transition-transform ${accountOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex h-full min-h-0 flex-col min-w-0 print:block print:h-auto">
        <header className="h-16 bg-white/85 backdrop-blur border-b border-slate-200/80 shadow-[0_1px_12px_rgba(15,118,110,0.06)] px-4 lg:px-6 flex items-center justify-between shrink-0 print:hidden">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <FileText className="w-4 h-4 text-medical-600 hidden sm:inline" />
              <span className="font-medium text-slate-800">
                {hospital.hospitalName}
              </span>
              {hospital.city && (
                <span className="hidden md:inline text-slate-400">
                  • {hospital.city}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick navigation (Ctrl K)"
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 text-xs hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-medical-500"
            >
              <Search className="w-3.5 h-3.5" />
              Quick navigate
              <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-sans text-[10px] text-slate-500">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {canUseBreakGlass(user?.roles) && (
              <button
                type="button"
                onClick={() => setShowBreakGlass(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                title="Audited 15-minute emergency access to one patient record"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Emergency Access</span>
              </button>
            )}
            <NavLink
              to="/change-password"
              className="text-slate-500 hover:text-medical-600 font-medium"
            >
              Change Password
            </NavLink>
            <span className="px-2.5 py-1 rounded-full bg-medical-50 text-medical-700 font-medium border border-medical-100">
              @{user?.username}
            </span>
          </div>
        </header>

        <main className="flex-1 min-h-0 p-4 lg:p-6 overflow-y-auto bg-[linear-gradient(180deg,#F8FAFA_0%,#EEF5F5_100%)] print:p-0 print:overflow-visible print:bg-white">
          <div className="mx-auto w-full max-w-[1600px] print:max-w-none">
            <Outlet />
          </div>
        </main>
      </div>

      <ConfirmDialog
        open={showLogout}
        onOpenChange={(o) => {
          if (!o && !loggingOut) setShowLogout(false);
        }}
        title="Sign out?"
        message="You will need to sign in again to continue."
        confirmLabel={loggingOut ? 'Signing out…' : 'Logout'}
        danger
        busy={loggingOut}
        onConfirm={handleLogout}
      />

      <BreakGlassDialog open={showBreakGlass} onOpenChange={setShowBreakGlass} />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={visibleNav}
        onNavigate={(to) => navigate(to)}
      />
    </div>
    </ToastProvider>
  );
}
