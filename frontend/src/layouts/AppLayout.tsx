import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BedDouble,
  Building2,
  Calendar,
  ClipboardList,
  CreditCard,
  FileText,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Pill,
  Settings,
  ShieldCheck,
  Stethoscope,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read' },
  { label: 'Patients', to: '/patients', icon: Users, permission: 'patients:read' },
  { label: 'Appointments', to: '/appointments', icon: Calendar, permission: 'appointments:read' },
  { label: 'Reception', to: '/reception', icon: ClipboardList, permission: 'reception:manage' },
  { label: 'OPD', to: '/opd', icon: Activity, permission: 'opd:read' },
  { label: 'Doctors', to: '/doctors', icon: Stethoscope, permission: 'doctors:read' },
  { label: 'IPD / Wards', to: '/ipd', icon: BedDouble, permission: 'ipd:read' },
  { label: 'Laboratory', to: '/laboratory', icon: FlaskConical, permission: 'lab:catalog_read' },
  { label: 'Pharmacy', to: '/pharmacy', icon: Pill, permission: 'pharmacy:read' },
  { label: 'Inventory', to: '/inventory', icon: Package, permission: 'inventory:read' },
  { label: 'Suppliers', to: '/suppliers', icon: Truck, permission: 'suppliers:manage' },
  { label: 'Billing', to: '/billing', icon: CreditCard, permission: 'billing:read' },
  { label: 'Accounts', to: '/accounts', icon: Wallet, permission: 'accounts:manage' },
  { label: 'Reports', to: '/reports', icon: BarChart3, permission: 'reports:read' },
  { label: 'Staff Management', to: '/staff', icon: UserCheck, permission: 'staff:manage' },
  { label: 'User Management', to: '/users', icon: UserCog, permission: 'users:manage' },
  { label: 'Audit Logs', to: '/audit-logs', icon: ShieldCheck, permission: 'audit:read' },
  { label: 'Settings', to: '/settings', icon: Settings, permission: 'settings:manage' },
];

export function AppLayout() {
  const { user, hospital, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.permission || hasPermission(item.permission),
  );

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 bg-navy-900 text-slate-100 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-navy-700">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-medical-500 flex items-center justify-center shrink-0">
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
                  `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-medical-500 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-navy-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-navy-700 bg-navy-800/50">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {user?.fullName}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {user?.roles.join(', ')}
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-2 rounded-lg text-slate-300 hover:bg-navy-700 hover:text-white transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between shrink-0">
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
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-medical-50 text-medical-700 font-medium border border-medical-100">
              @{user?.username}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
