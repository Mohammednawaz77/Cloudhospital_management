import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { AppLayout } from './layouts/AppLayout';
import { LoginPage } from './pages/LoginPage';

const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage').then((m) => ({ default: m.ChangePasswordPage })));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const PatientsPage = lazy(() => import('./pages/PatientsPage').then((m) => ({ default: m.PatientsPage })));
const AppointmentsPage = lazy(() => import('./pages/AppointmentsPage').then((m) => ({ default: m.AppointmentsPage })));
const ReceptionPage = lazy(() => import('./pages/ReceptionPage').then((m) => ({ default: m.ReceptionPage })));
const ReceptionBillingPage = lazy(() => import('./pages/ReceptionBillingPage').then((m) => ({ default: m.ReceptionBillingPage })));
const OpdPage = lazy(() => import('./pages/OpdPage').then((m) => ({ default: m.OpdPage })));
const DoctorsPage = lazy(() => import('./pages/DoctorsPage').then((m) => ({ default: m.DoctorsPage })));
const IpdPage = lazy(() => import('./pages/IpdPage').then((m) => ({ default: m.IpdPage })));
const WardSetupPage = lazy(() => import('./pages/WardSetupPage').then((m) => ({ default: m.WardSetupPage })));
const LaboratoryPage = lazy(() => import('./pages/LaboratoryPage').then((m) => ({ default: m.LaboratoryPage })));
const PharmacyPage = lazy(() => import('./pages/PharmacyPage').then((m) => ({ default: m.PharmacyPage })));
const InventoryPage = lazy(() => import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage })));
const SuppliersPage = lazy(() => import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage })));
const BillingPage = lazy(() => import('./pages/BillingPage').then((m) => ({ default: m.BillingPage })));
const FinancePage = lazy(() => import('./pages/FinancePage').then((m) => ({ default: m.FinancePage })));
const LabBillingPage = lazy(() => import('./pages/LabBillingPage').then((m) => ({ default: m.LabBillingPage })));
const AccountsPage = lazy(() => import('./pages/AccountsPage').then((m) => ({ default: m.AccountsPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const StaffPage = lazy(() => import('./pages/StaffPage').then((m) => ({ default: m.StaffPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then((m) => ({ default: m.UsersPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));

function PageLoader() {
  return (
    <div className="p-8 text-center text-sm text-slate-400">
      Loading...
    </div>
  );
}

function ProtectedRoute({
  children,
  allowTempPassword = false,
}: {
  children: React.ReactNode;
  allowTempPassword?: boolean;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading CloudHospital...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.mustChangePassword && !allowTempPassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}

function PermissionRoute({
  permission,
  children,
}: {
  permission: string;
  children: React.ReactNode;
}) {
  const { hasPermission } = useAuth();
  if (!hasPermission(permission)) {
    return (
      <div className="bg-white rounded-xl border border-red-200 p-6 max-w-lg">
        <h2 className="text-lg font-bold text-red-700">Access Denied (403)</h2>
        <p className="text-sm text-slate-600 mt-1">
          Your role does not have permission ({permission}) to access this module.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route
              path="/change-password"
              element={
                <ProtectedRoute allowTempPassword>
                  <ChangePasswordPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="patients" element={<PermissionRoute permission="patients:read"><PatientsPage /></PermissionRoute>} />
              <Route path="appointments" element={<PermissionRoute permission="appointments:read"><AppointmentsPage /></PermissionRoute>} />
              <Route path="reception" element={<PermissionRoute permission="reception:manage"><ReceptionPage /></PermissionRoute>} />
              <Route path="reception-billing" element={<PermissionRoute permission="billing:write"><ReceptionBillingPage /></PermissionRoute>} />
              <Route path="opd" element={<PermissionRoute permission="opd:read"><OpdPage /></PermissionRoute>} />
              <Route path="doctors" element={<PermissionRoute permission="doctors:read"><DoctorsPage /></PermissionRoute>} />
              <Route path="ipd" element={<PermissionRoute permission="ipd:read"><IpdPage /></PermissionRoute>} />
              <Route path="ward-setup" element={<PermissionRoute permission="ipd:write"><WardSetupPage /></PermissionRoute>} />
              <Route path="laboratory" element={<PermissionRoute permission="lab:catalog_read"><LaboratoryPage /></PermissionRoute>} />
              <Route path="pharmacy" element={<PermissionRoute permission="pharmacy:read"><PharmacyPage /></PermissionRoute>} />
              <Route path="inventory" element={<PermissionRoute permission="inventory:read"><InventoryPage /></PermissionRoute>} />
              <Route path="suppliers" element={<PermissionRoute permission="suppliers:manage"><SuppliersPage /></PermissionRoute>} />
              <Route path="billing" element={<PermissionRoute permission="billing:read"><BillingPage /></PermissionRoute>} />
              <Route path="finance" element={<PermissionRoute permission="billing:read"><FinancePage /></PermissionRoute>} />
              <Route path="lab-bills" element={<PermissionRoute permission="billing:write"><LabBillingPage /></PermissionRoute>} />
              <Route path="accounts" element={<PermissionRoute permission="accounts:manage"><AccountsPage /></PermissionRoute>} />
              <Route path="reports" element={<PermissionRoute permission="reports:read"><ReportsPage /></PermissionRoute>} />
              <Route path="staff" element={<PermissionRoute permission="staff:manage"><StaffPage /></PermissionRoute>} />
              <Route path="users" element={<PermissionRoute permission="users:manage"><UsersPage /></PermissionRoute>} />
              <Route path="audit-logs" element={<PermissionRoute permission="audit:read"><AuditLogsPage /></PermissionRoute>} />
              <Route path="settings" element={<PermissionRoute permission="settings:manage"><SettingsPage /></PermissionRoute>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
