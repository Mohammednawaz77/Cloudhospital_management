import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth.jsx'
import { Layout } from './components.jsx'
import { HOME } from './roles.js'
import { Login } from './pages/Login.jsx'
import { Account, RoleHome } from './pages/Home.jsx'
import { Appointments, RegisterPatient, SearchPatients } from './pages/Reception.jsx'
import { ReceptionDashboard } from './pages/ReceptionDashboard.jsx'
import { PatientDetail } from './pages/Patient.jsx'
import { PrintSheet } from './pages/PrintSheet.jsx'
import { DoctorPatients, DoctorToday } from './pages/Doctor.jsx'
import { LabOrders } from './pages/Lab.jsx'
import { LabAdmin } from './pages/LabAdmin.jsx'
import { LabBilling, LabBillPrint } from './pages/LabBilling.jsx'
import { Dispense } from './pages/Pharmacy.jsx'
import { Medicines, Suppliers } from './pages/Inventory.jsx'
import { Bills, PaymentReport } from './pages/Billing.jsx'
import { WardBoard } from './pages/Ward.jsx'
import { Departments, Doctors, Employees, HospitalSettings } from './pages/Admin.jsx'

function RequireAuth() {
  const { ready, user } = useAuth()
  const location = useLocation()
  if (!ready) return <p className="page muted">Loading…</p>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return (
    <Layout>
      <Outlet />
    </Layout>
  )
}

function Permit({ permission, children }) {
  const { user } = useAuth()
  if (!user.permissions.includes(permission)) return <Navigate to={HOME[user.role] || '/'} replace />
  return children
}

function HomeRedirect() {
  const { user } = useAuth()
  return <Navigate to={HOME[user.role] || '/login'} replace />
}

function LoginGate() {
  const { ready, user } = useAuth()
  if (!ready) return <p className="page muted">Loading…</p>
  if (user) return <Navigate to={HOME[user.role] || '/'} replace />
  return <Login />
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginGate />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/account" element={<Account />} />
        <Route path="/admin" element={<Permit permission="employees.write"><RoleHome /></Permit>} />
        <Route path="/admin/hospital" element={<Permit permission="hospital.write"><HospitalSettings /></Permit>} />
        <Route path="/admin/departments" element={<Permit permission="departments.write"><Departments /></Permit>} />
        <Route path="/admin/doctors" element={<Permit permission="doctors.write"><Doctors /></Permit>} />
        <Route path="/admin/employees" element={<Permit permission="employees.write"><Employees /></Permit>} />
        <Route path="/reception" element={<Permit permission="patients.create"><RoleHome /></Permit>} />
        <Route path="/reception/register" element={<Permit permission="patients.create"><RegisterPatient /></Permit>} />
        <Route path="/reception/search" element={<Permit permission="patients.create"><SearchPatients /></Permit>} />
        <Route path="/reception/appointments" element={<Permit permission="appointments.write"><Appointments /></Permit>} />
        <Route path="/reception/collections" element={<Permit permission="patients.read"><ReceptionDashboard /></Permit>} />
        <Route path="/patients/:id" element={<Permit permission="patients.read"><PatientDetail /></Permit>} />
        <Route path="/doctor" element={<Permit permission="lab.order"><RoleHome /></Permit>} />
        <Route path="/doctor/patients" element={<Permit permission="lab.order"><DoctorPatients /></Permit>} />
        <Route path="/doctor/today" element={<Permit permission="lab.order"><DoctorToday /></Permit>} />
        <Route path="/lab" element={<Permit permission="lab.read"><RoleHome /></Permit>} />
        <Route path="/lab/orders" element={<Permit permission="lab.read"><LabOrders /></Permit>} />
        <Route path="/lab/admin" element={<Permit permission="lab.manage"><LabAdmin /></Permit>} />
        <Route path="/lab/billing" element={<Permit permission="lab.billing"><LabBilling /></Permit>} />
        <Route path="/lab/bills/:id/print" element={<Permit permission="lab.billing"><LabBillPrint /></Permit>} />
        <Route path="/pharmacy" element={<Permit permission="pharmacy.read"><RoleHome /></Permit>} />
        <Route path="/pharmacy/dispense" element={<Permit permission="pharmacy.dispense"><Dispense /></Permit>} />
        <Route path="/inventory" element={<Permit permission="inventory.write"><RoleHome /></Permit>} />
        <Route path="/inventory/stock" element={<Permit permission="inventory.read"><Medicines /></Permit>} />
        <Route path="/inventory/suppliers" element={<Permit permission="inventory.read"><Suppliers /></Permit>} />
        <Route path="/billing" element={<Permit permission="billing.read"><RoleHome /></Permit>} />
        <Route path="/billing/bills" element={<Permit permission="billing.read"><Bills /></Permit>} />
        <Route path="/billing/report" element={<Permit permission="billing.read"><PaymentReport /></Permit>} />
        <Route path="/ward" element={<Permit permission="ward.read"><RoleHome /></Permit>} />
        <Route path="/ward/board" element={<Permit permission="ward.read"><WardBoard /></Permit>} />
        <Route path="*" element={<p className="page">This page is not available.</p>} />
      </Route>
      <Route path="/visits/:id/print" element={<PrintRoute />} />
    </Routes>
  )
}

function PrintRoute() {
  const { ready, user } = useAuth()
  if (!ready) return <p className="page muted">Loading…</p>
  if (!user) return <Navigate to="/login" replace />
  if (!user.permissions.includes('visits.read')) return <Navigate to={HOME[user.role] || '/'} replace />
  return <PrintSheet />
}
