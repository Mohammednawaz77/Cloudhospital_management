import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { AppLayout } from './layouts/AppLayout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { ModulePlaceholderPage } from './pages/ModulePlaceholderPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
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
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="patients" element={<ModulePlaceholderPage title="Patient Management" phase="Phase 2" description="Patient registration, unique ID generation, duplicate prevention, and clinical history." />} />
            <Route path="appointments" element={<ModulePlaceholderPage title="Appointments" phase="Phase 3" description="Appointment booking, rescheduling, cancellation, and daily schedules." />} />
            <Route path="reception" element={<ModulePlaceholderPage title="Reception & Queue" phase="Phase 3" description="Patient check-in, OPD registration, queue management, and receipts." />} />
            <Route path="opd" element={<ModulePlaceholderPage title="OPD Consultations" phase="Phase 3" description="Clinical observations, diagnoses, prescriptions, and lab test requests." />} />
            <Route path="doctors" element={<ModulePlaceholderPage title="Doctors" phase="Phase 3" description="Doctor profiles, specializations, schedules, and consultation fees." />} />
            <Route path="ipd" element={<ModulePlaceholderPage title="IPD & Wards" phase="Phase 6" description="Admissions, ward/bed allocation, rounds, nursing notes, and discharge summaries." />} />
            <Route path="laboratory" element={<ModulePlaceholderPage title="Laboratory Management" phase="Phase 4" description="Test catalog, lab orders, sample tracking, result entry, verification, and PDF reports." />} />
            <Route path="pharmacy" element={<ModulePlaceholderPage title="Pharmacy" phase="Phase 5" description="Medicine catalog, prescription dispensing, walk-in sales, returns, and invoices." />} />
            <Route path="inventory" element={<ModulePlaceholderPage title="Inventory & Stock Ledger" phase="Phase 5" description="Batch tracking, FEFO dispensing, expiry alerts, and transaction-based stock ledger." />} />
            <Route path="suppliers" element={<ModulePlaceholderPage title="Suppliers & Purchases" phase="Phase 5" description="Supplier directory, purchase orders, goods received, and supplier balances." />} />
            <Route path="billing" element={<ModulePlaceholderPage title="Billing" phase="Phase 7" description="Central OPD/IPD/Lab/Pharmacy billing, partial payments, and PDF receipts." />} />
            <Route path="accounts" element={<ModulePlaceholderPage title="Accounts & Expenses" phase="Phase 7" description="Daily collections, refunds, expenses, and financial reconciliation." />} />
            <Route path="reports" element={<ModulePlaceholderPage title="Reports & Analytics" phase="Phase 7" description="Operational and financial reports with CSV, Excel, and PDF exports." />} />
            <Route path="staff" element={<ModulePlaceholderPage title="Staff Management" phase="Phase 3" description="Employee directory, department assignments, and employment status." />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="audit-logs" element={<AuditLogsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
