import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-test-'))
process.env.DB_PATH = path.join(tmpDir, 'test.db')
process.env.INITIAL_ADMIN_PASSWORD = 'Admin@12345'
process.env.PORT = '0'
process.env.HOST = '127.0.0.1'

const { app } = await import('./index.js')

const server = app.listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}`

function jar() {
  let cookie = ''
  return {
    header() { return cookie ? { Cookie: cookie } : {} },
    absorb(res) {
      const set = res.headers.getSetCookie?.() || []
      for (const c of set) {
        const pair = c.split(';')[0]
        if (pair.startsWith('sid=')) cookie = pair
      }
    },
  }
}

async function call(client, method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...client.header() },
    body: body ? JSON.stringify(body) : undefined,
  })
  client.absorb(res)
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data }
}

let passed = 0
function ok(label) { passed += 1; console.log(`  ok  ${label}`) }

try {
  // Super admin sign-in
  const admin = jar()
  let r = await call(admin, 'POST', '/api/auth/login', { username: 'admin', password: 'Admin@12345' })
  assert.equal(r.status, 200); assert.equal(r.data.user.role, 'super_admin')
  ok('super admin signs in')

  // Unauthenticated access is blocked
  r = await call(jar(), 'GET', '/api/patients?q=a')
  assert.equal(r.status, 401)
  ok('protected route blocks anonymous access')

  // Create department
  r = await call(admin, 'POST', '/api/departments', { name: 'Cardiology' })
  assert.equal(r.status, 201)
  const departmentId = r.data.department.id
  ok('admin creates a department')

  // Create doctor with sign-in
  r = await call(admin, 'POST', '/api/doctors', {
    fullName: 'Dr. Asha Rao', username: 'asha', password: 'Doctor@123', consultationFee: '350', departmentId,
  })
  assert.equal(r.status, 201)
  const doctorId = r.data.doctor.id
  ok('admin creates a doctor with a fee and login')

  // Create receptionist
  r = await call(admin, 'POST', '/api/employees', {
    fullName: 'Ravi Kumar', username: 'ravi', password: 'Recept@123', role: 'receptionist',
  })
  assert.equal(r.status, 201)
  ok('admin creates a receptionist')

  // Receptionist signs in
  const rec = jar()
  r = await call(rec, 'POST', '/api/auth/login', { username: 'ravi', password: 'Recept@123' })
  assert.equal(r.status, 200); assert.equal(r.data.user.role, 'receptionist')
  ok('receptionist signs in')

  // Receptionist cannot manage employees
  r = await call(rec, 'POST', '/api/employees', { fullName: 'X', username: 'x', password: 'Password1', role: 'doctor' })
  assert.equal(r.status, 403)
  ok('receptionist is blocked from employee management')

  // Doctors list loads real doctors
  r = await call(rec, 'GET', '/api/doctors')
  assert.equal(r.status, 200)
  const listed = r.data.doctors.find((d) => d.id === doctorId)
  assert.ok(listed && listed.consultationFeeCents === 35000)
  ok('receptionist loads real doctors with the configured fee')

  // Register patient -> creates patient + visit + bill atomically
  r = await call(rec, 'POST', '/api/patients', {
    fullName: 'Meena Test', gender: 'Female', mobile: '9876543210', ageYears: '30',
    doctorId, consultationFee: '350', paymentStatus: 'paid', paymentMethod: 'Cash',
  })
  assert.equal(r.status, 201, JSON.stringify(r.data))
  const patientId = r.data.patient.id
  const visitId = r.data.visit.id
  assert.equal(r.data.visit.doctorName, 'Dr. Asha Rao')
  assert.equal(r.data.visit.consultationFeeCents, 35000)
  assert.match(r.data.patient.registrationNumber, /^REG-\d{6}$/)
  ok('receptionist registers a patient and visit')

  // Duplicate mobile is rejected
  r = await call(rec, 'POST', '/api/patients', {
    fullName: 'Meena Test', gender: 'Female', mobile: '9876543210', ageYears: '30',
    doctorId, consultationFee: '350',
  })
  assert.equal(r.status, 409)
  ok('duplicate patient (same mobile) is rejected')

  // Print sheet data has patient + doctor on one record
  r = await call(rec, 'GET', `/api/visits/${visitId}`)
  assert.equal(r.status, 200)
  assert.equal(r.data.patient.fullName, 'Meena Test')
  assert.equal(r.data.doctor.fullName, 'Dr. Asha Rao')
  assert.ok(r.data.hospital)
  ok('print sheet record returns patient and doctor together')

  // Patient search finds the record
  r = await call(rec, 'GET', '/api/patients?q=Meena')
  assert.equal(r.status, 200)
  assert.ok(r.data.items.some((p) => p.id === patientId))
  ok('patient search returns the new patient')

  // Appointment booking
  r = await call(rec, 'POST', '/api/appointments', {
    patientId, doctorId, appointmentAt: new Date(Date.now() + 3600_000).toISOString(), reason: 'Follow-up',
  })
  assert.equal(r.status, 201)
  const apptId = r.data.appointment.id
  ok('receptionist books an appointment')

  // Doctor sees only their own patients
  const doc = jar()
  r = await call(doc, 'POST', '/api/auth/login', { username: 'asha', password: 'Doctor@123' })
  assert.equal(r.status, 200); assert.equal(r.data.user.role, 'doctor')
  r = await call(doc, 'GET', '/api/doctor/patients')
  assert.ok(r.data.items.some((p) => p.id === patientId))
  ok('doctor sees the assigned patient')

  // Doctor cannot register patients
  r = await call(doc, 'POST', '/api/patients', { fullName: 'Nope', gender: 'Male', mobile: '1112223334', ageYears: '20', doctorId })
  assert.equal(r.status, 403)
  ok('doctor is blocked from registering patients')

  // Lab order lifecycle: doctor orders, tech collects + results, lab admin verifies
  r = await call(doc, 'POST', '/api/lab-orders', { patientId, visitId, testName: 'Complete Blood Count (CBC)' })
  assert.equal(r.status, 201)
  const orderId = r.data.order.id
  ok('doctor orders a lab test')

  r = await call(admin, 'POST', '/api/employees', { fullName: 'Lab Tech', username: 'labtech', password: 'Lab@1234', role: 'lab_technician' })
  assert.equal(r.status, 201)
  const tech = jar()
  await call(tech, 'POST', '/api/auth/login', { username: 'labtech', password: 'Lab@1234' })
  r = await call(tech, 'PATCH', `/api/lab-orders/${orderId}`, { action: 'collect' })
  assert.equal(r.status, 200)
  r = await call(tech, 'PATCH', `/api/lab-orders/${orderId}`, { action: 'result', resultText: 'Within normal range.' })
  assert.equal(r.status, 200)
  ok('lab technician collects and enters a result')

  r = await call(admin, 'POST', '/api/employees', { fullName: 'Lab Admin', username: 'labadmin', password: 'Lab@1234', role: 'lab_admin' })
  assert.equal(r.status, 201)
  const labAdmin = jar()
  await call(labAdmin, 'POST', '/api/auth/login', { username: 'labadmin', password: 'Lab@1234' })
  r = await call(labAdmin, 'PATCH', `/api/lab-orders/${orderId}`, { action: 'verify' })
  assert.equal(r.status, 200)
  ok('lab admin verifies the result')

  // Pharmacy: add medicine, dispense reduces stock
  r = await call(admin, 'POST', '/api/medicines', { name: 'Paracetamol', strength: '500mg', unit: 'tablet', quantity: 100, reorderLevel: 10 })
  assert.equal(r.status, 201)
  const medId = r.data.medicine.id
  await call(admin, 'POST', '/api/employees', { fullName: 'Pharma', username: 'pharma', password: 'Pharma@123', role: 'pharmacist' })
  const ph = jar()
  await call(ph, 'POST', '/api/auth/login', { username: 'pharma', password: 'Pharma@123' })
  r = await call(ph, 'POST', '/api/dispenses', { visitId, medicineId: medId, quantity: 10, note: 'Twice daily' })
  assert.equal(r.status, 200 + 1) // 201
  r = await call(ph, 'GET', '/api/medicines')
  assert.equal(r.data.medicines.find((m) => m.id === medId).quantity, 90)
  ok('pharmacist dispenses and stock drops')

  // Billing: bill is paid at reception, accountant sees it
  await call(admin, 'POST', '/api/employees', { fullName: 'Accounts', username: 'accounts', password: 'Accounts@1', role: 'accountant' })
  const acc = jar()
  await call(acc, 'POST', '/api/auth/login', { username: 'accounts', password: 'Accounts@1' })
  r = await call(acc, 'GET', '/api/bills')
  assert.equal(r.status, 200)
  assert.ok(r.data.items.some((b) => b.visitId === visitId && b.status === 'paid'))
  ok('accountant sees the paid consultation bill')

  // Ward: create ward + bed, assign, note
  r = await call(admin, 'POST', '/api/wards', { name: 'General' })
  assert.equal(r.status, 201)
  const wardId = r.data.ward.id
  r = await call(admin, 'POST', '/api/beds', { wardId, label: 'G-1' })
  assert.equal(r.status, 201)
  const bedId = r.data.bed.id
  await call(admin, 'POST', '/api/employees', { fullName: 'Nurse', username: 'nurse', password: 'Nurse@123', role: 'ward_staff' })
  const nurse = jar()
  await call(nurse, 'POST', '/api/auth/login', { username: 'nurse', password: 'Nurse@123' })
  r = await call(nurse, 'POST', '/api/bed-assignments', { bedId, patientId })
  assert.equal(r.status, 201)
  const assignId = r.data.assignment.id
  r = await call(nurse, 'POST', '/api/nursing-notes', { patientId, note: 'Vitals stable.' })
  assert.equal(r.status, 201)
  ok('ward staff assigns a bed and writes a nursing note')

  // Password change invalidates sessions
  r = await call(rec, 'POST', '/api/auth/password', { currentPassword: 'Recept@123', newPassword: 'Recept@456' })
  assert.equal(r.status, 200)
  r = await call(rec, 'GET', '/api/auth/me')
  assert.equal(r.status, 401)
  ok('password change clears the session')

  console.log(`\nAll ${passed} workflow checks passed.`)
} finally {
  server.close()
  try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* Windows may keep WAL files briefly locked */ }
}