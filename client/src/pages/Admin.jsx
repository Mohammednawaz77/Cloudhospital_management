import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, useToast } from '../components.jsx'
import { IconHospital, IconPlus, IconStethoscope, IconUsers } from '../icons'
import { EMPLOYEE_ROLES } from '../roles.js'
import { money } from '../format'

export function HospitalSettings() {
  const { setHospital } = useAuth()
  const toast = useToast()
  const [form, setForm] = useState({ name: '', address: '', phone: '', email: '', currencyLabel: '', registrationPrefix: '' })
  const [busy, setBusy] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    let active = true
    api('/api/hospital')
      .then((d) => { if (active) setForm(d.hospital) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      const data = await api('/api/hospital', { method: 'PUT', body: form })
      setForm(data.hospital)
      setHospital({ name: data.hospital.name, currencyLabel: data.hospital.currencyLabel })
      toast.success('Hospital details saved.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (busy) return <Page title="Hospital details"><LoadingState /></Page>

  return (
    <Page title="Hospital details" intro="These appear on the printed patient sheet.">
      <form className="card card-pad-lg" onSubmit={submit} style={{ maxWidth: 720 }}>
        {error ? <Alert kind="error">{error}</Alert> : null}
        <div className="form">
          <Field label="Hospital name"><input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. CloudHospital Care Center" /></Field>
          <Field label="Address"><textarea value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Street, area, city, PIN" /></Field>
          <div className="form-row">
            <Field label="Phone"><input value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Contact number" /></Field>
            <Field label="Email"><input value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="care@hospital.org" /></Field>
          </div>
          <div className="form-row">
            <Field label="Currency label" hint="Shown before amounts, e.g. ₹, $, KSh."><input value={form.currencyLabel} onChange={(e) => set('currencyLabel', e.target.value)} placeholder="₹" /></Field>
            <Field label="Patient ID prefix" required hint="2–8 letters/numbers."><input value={form.registrationPrefix} onChange={(e) => set('registrationPrefix', e.target.value)} placeholder="REG" /></Field>
          </div>
          <Button type="submit" variant="primary" loading={saving} icon={IconHospital}>Save details</Button>
        </div>
      </form>
    </Page>
  )
}

export function Departments() {
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const data = await api('/api/departments?all=1')
      setRows(data.departments)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  useEffect(() => { load() }, [])

  async function toggle(row) {
    try {
      await api(`/api/departments/${row.id}`, { method: 'PATCH', body: { active: !row.active } })
      toast.success(row.active ? 'Department deactivated.' : 'Department activated.')
      load()
    } catch (err) { toast.error(err.message) }
  }

  return (
    <Page title="Departments" intro="Add the departments doctors work in." actions={<Button variant="primary" icon={IconPlus} onClick={() => setAdding(true)}>Add department</Button>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && rows.length === 0 && !error ? <div className="card"><EmptyState icon={IconHospital} title="No departments" message="Add a department first." /></div> : null}
      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td><b>{d.name}</b></td>
                  <td><Badge status={d.active ? 'active' : 'inactive'}>{d.active ? 'Active' : 'Inactive'}</Badge></td>
                  <td className="num"><div className="row" style={{ justifyContent: 'flex-end' }}><Button size="sm" onClick={() => setEditing(d)}>Edit</Button><Button size="sm" variant={d.active ? 'danger' : 'green'} onClick={() => toggle(d)}>{d.active ? 'Deactivate' : 'Activate'}</Button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {adding ? <DepartmentDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast.success('Department added.'); load() }} /> : null}
      {editing ? <DepartmentDialog department={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast.success('Department updated.'); load() }} /> : null}
    </Page>
  )
}

function DepartmentDialog({ department, onClose, onSaved }) {
  const [name, setName] = useState(department?.name || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    if (!name.trim()) { setError('Enter the department name.'); return }
    setBusy(true)
    try {
      if (department) await api(`/api/departments/${department.id}`, { method: 'PATCH', body: { name } })
      else await api('/api/departments', { method: 'POST', body: { name } })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={department ? 'Edit department' : 'Add department'} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Name" required><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
    </Dialog>
  )
}

export function Doctors() {
  const { hospital } = useAuth()
  const toast = useToast()
  const currency = hospital.currencyLabel || ''
  const [rows, setRows] = useState([])
  const [departments, setDepartments] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const [doc, dep] = await Promise.all([api('/api/doctors?all=1'), api('/api/departments?all=1')])
      setRows(doc.doctors)
      setDepartments(dep.departments)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  useEffect(() => { load() }, [])

  return (
    <Page title="Doctors" intro="Add each doctor, their department, fee, and sign-in." actions={<Button variant="primary" icon={IconStethoscope} onClick={() => setAdding(true)}>Add doctor</Button>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && rows.length === 0 && !error ? <div className="card"><EmptyState icon={IconStethoscope} title="No doctors" message="Add a department, then add doctors." /></div> : null}
      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Department</th><th className="num">Fee</th><th>Username</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td><b>{d.fullName}</b></td>
                  <td>{d.departmentName}</td>
                  <td className="num">{money(d.consultationFeeCents, currency)}</td>
                  <td className="mono">{d.username || '—'}</td>
                  <td><Badge status={d.active ? 'active' : 'inactive'}>{d.active ? 'Active' : 'Inactive'}</Badge></td>
                  <td className="num"><Button size="sm" onClick={() => setEditing(d)}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {adding ? <DoctorDialog departments={departments} currency={currency} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast.success('Doctor added.'); load() }} /> : null}
      {editing ? <DoctorDialog doctor={editing} departments={departments} currency={currency} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast.success('Doctor updated.'); load() }} /> : null}
    </Page>
  )
}

function DoctorDialog({ doctor, departments, currency, onClose, onSaved }) {
  const [form, setForm] = useState({
    fullName: doctor?.fullName || '', username: doctor?.username || '', password: '',
    consultationFee: doctor ? (doctor.consultationFeeCents / 100).toFixed(2) : '', departmentId: doctor?.departmentId ? String(doctor.departmentId) : '', active: doctor?.active ?? true,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function submit() {
    setError('')
    if (!form.fullName.trim()) { setError("Enter the doctor's name."); return }
    if (!form.departmentId) { setError('Choose a department.'); return }
    if (!doctor && !form.username.trim()) { setError('Enter a username.'); return }
    if (!doctor && form.password.length < 8) { setError('The password must be at least 8 characters.'); return }
    setBusy(true)
    try {
      const body = {
        fullName: form.fullName, departmentId: Number(form.departmentId),
        consultationFee: form.consultationFee, active: form.active,
        ...(doctor ? (form.password ? { password: form.password } : {}) : { username: form.username, password: form.password }),
      }
      if (doctor) await api(`/api/doctors/${doctor.id}`, { method: 'PATCH', body })
      else await api('/api/doctors', { method: 'POST', body })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Dialog title={doctor ? 'Edit doctor' : 'Add doctor'} icon={IconStethoscope} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Full name" required><input value={form.fullName} onChange={(e) => set('fullName', e.target.value)} autoFocus /></Field>
      <Field label="Department" required><select value={form.departmentId} onChange={(e) => set('departmentId', e.target.value)}><option value="">Select a department</option>{departments.filter((d) => d.active || String(d.id) === String(form.departmentId)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <Field label="Consultation fee" required hint={currency ? `In ${currency}` : ''}><input inputMode="decimal" value={form.consultationFee} onChange={(e) => set('consultationFee', e.target.value)} /></Field>
      {!doctor ? <>
        <Field label="Username" required><input value={form.username} onChange={(e) => set('username', e.target.value)} placeholder="Sign-in name" /></Field>
        <Field label="Password" required hint="At least 8 characters."><input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" /></Field>
      </> : <Field label="New password" hint="Leave blank to keep the current one."><input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" /></Field>}
      {doctor ? <label className="checkbox"><input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Active</label> : null}
    </Dialog>
  )
}

export function Employees() {
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const data = await api('/api/employees')
      setRows(data.employees)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  useEffect(() => { load() }, [])

  return (
    <Page title="Employees" intro="Create staff accounts and assign roles. Doctors are managed on the Doctors page." actions={<Button variant="primary" icon={IconUsers} onClick={() => setAdding(true)}>Add employee</Button>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && rows.length === 0 && !error ? <div className="card"><EmptyState icon={IconUsers} title="No employees" message="Create accounts for your staff." /></div> : null}
      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td><b>{e.fullName}</b></td>
                  <td className="mono">{e.username}</td>
                  <td>{e.roleName}</td>
                  <td><Badge status={e.active ? 'active' : 'inactive'}>{e.active ? 'Active' : 'Disabled'}</Badge></td>
                  <td className="num"><Button size="sm" onClick={() => setEditing(e)}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {adding ? <EmployeeDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast.success('Employee created.'); load() }} /> : null}
      {editing ? <EmployeeDialog employee={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast.success('Employee updated.'); load() }} /> : null}
    </Page>
  )
}

function EmployeeDialog({ employee, onClose, onSaved }) {
  const [form, setForm] = useState({ fullName: employee?.fullName || '', username: employee?.username || '', password: '', role: employee?.role || 'receptionist', active: employee?.active ?? true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function submit() {
    setError('')
    if (!form.fullName.trim()) { setError("Enter the employee's name."); return }
    if (!employee && !form.username.trim()) { setError('Enter a username.'); return }
    if (!employee && form.password.length < 8) { setError('The password must be at least 8 characters.'); return }
    setBusy(true)
    try {
      const body = {
        fullName: form.fullName, role: form.role, active: form.active,
        ...(employee ? (form.password ? { password: form.password } : {}) : { username: form.username, password: form.password }),
      }
      if (employee) await api(`/api/employees/${employee.id}`, { method: 'PATCH', body })
      else await api('/api/employees', { method: 'POST', body })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Dialog title={employee ? 'Edit employee' : 'Add employee'} icon={IconUsers} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Full name" required><input value={form.fullName} onChange={(e) => set('fullName', e.target.value)} autoFocus /></Field>
      <Field label="Role" required><select value={form.role} onChange={(e) => set('role', e.target.value)}>{EMPLOYEE_ROLES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      {!employee ? <>
        <Field label="Username" required><input value={form.username} onChange={(e) => set('username', e.target.value)} /></Field>
        <Field label="Password" required hint="At least 8 characters."><input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" /></Field>
      </> : <Field label="New password" hint="Leave blank to keep the current one."><input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" /></Field>}
      {employee ? <label className="checkbox"><input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Active</label> : null}
    </Dialog>
  )
}