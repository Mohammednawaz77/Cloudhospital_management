import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { db, transaction } from '../db.js'
import { requireAuth, requirePermission } from '../auth.js'
import { fail, wrap } from '../http.js'
import { moneyToCents, optionalText, password, requiredText, username } from '../validate.js'

export const adminRouter = Router()
adminRouter.use(requireAuth)

const EMPLOYEE_ROLES = [
  'receptionist', 'lab_technician', 'lab_admin', 'pharmacist',
  'inventory_manager', 'accountant', 'ward_staff', 'super_admin',
]

function hospitalRow() {
  return db.prepare(`
    SELECT name, address, phone, email, currency_label, registration_prefix
    FROM hospital_settings WHERE id = 1
  `).get()
}

function hospitalDto(row) {
  return {
    name: row.name,
    address: row.address,
    phone: row.phone,
    email: row.email,
    currencyLabel: row.currency_label,
    registrationPrefix: row.registration_prefix,
  }
}

adminRouter.get('/hospital', requirePermission('hospital.read'), wrap((req, res) => {
  res.json({ hospital: hospitalDto(hospitalRow()) })
}))

adminRouter.put('/hospital', requirePermission('hospital.write'), wrap((req, res) => {
  const name = optionalText(req.body?.name, 'hospital name', 120)
  const address = optionalText(req.body?.address, 'address', 240)
  const phone = optionalText(req.body?.phone, 'phone', 40)
  const email = optionalText(req.body?.email, 'email', 120)
  const currency = optionalText(req.body?.currencyLabel, 'currency label', 12)
  const prefixRaw = requiredText(req.body?.registrationPrefix, 'registration prefix', 8)
  if (name.error) return fail(res, 400, name.error)
  if (address.error) return fail(res, 400, address.error)
  if (phone.error) return fail(res, 400, phone.error)
  if (email.error) return fail(res, 400, email.error)
  if (currency.error) return fail(res, 400, currency.error)
  if (prefixRaw.error) return fail(res, 400, prefixRaw.error)
  if (email.value && !email.value.includes('@')) return fail(res, 400, 'Enter a valid email or leave it blank.')
  const prefix = prefixRaw.value.toUpperCase()
  if (!/^[A-Z0-9]{2,8}$/.test(prefix)) return fail(res, 400, 'The registration prefix uses 2–8 letters or numbers.')

  db.prepare(`
    UPDATE hospital_settings
    SET name = ?, address = ?, phone = ?, email = ?, currency_label = ?, registration_prefix = ?
    WHERE id = 1
  `).run(name.value, address.value, phone.value, email.value, currency.value, prefix)
  res.json({ hospital: hospitalDto(hospitalRow()) })
}))

adminRouter.get('/departments', requirePermission('departments.read'), wrap((req, res) => {
  const all = req.query.all === '1' && req.user.permissions.has('departments.write')
  const rows = db.prepare(`
    SELECT id, name, active FROM departments
    WHERE (? = 1) OR active = 1
    ORDER BY name COLLATE NOCASE
    LIMIT 200
  `).all(all ? 1 : 0)
  res.json({ departments: rows.map((row) => ({ id: row.id, name: row.name, active: !!row.active })) })
}))

adminRouter.post('/departments', requirePermission('departments.write'), wrap((req, res) => {
  const name = requiredText(req.body?.name, 'department name', 80)
  if (name.error) return fail(res, 400, name.error)
  const existing = db.prepare('SELECT id FROM departments WHERE lower(name) = lower(?)').get(name.value)
  if (existing) return fail(res, 409, 'That department already exists.')
  const result = db.prepare('INSERT INTO departments (name, active) VALUES (?, 1)').run(name.value)
  res.status(201).json({ department: { id: Number(result.lastInsertRowid), name: name.value, active: true } })
}))

adminRouter.patch('/departments/:id', requirePermission('departments.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT id, name, active FROM departments WHERE id = ?').get(id)
  if (!current) return fail(res, 404, 'Department not found.')
  const name = req.body?.name == null ? { value: current.name } : requiredText(req.body.name, 'department name', 80)
  if (name.error) return fail(res, 400, name.error)
  const active = req.body?.active == null ? !!current.active : !!req.body.active
  const clash = db.prepare('SELECT id FROM departments WHERE lower(name) = lower(?) AND id != ?').get(name.value, id)
  if (clash) return fail(res, 409, 'That department already exists.')
  db.prepare('UPDATE departments SET name = ?, active = ? WHERE id = ?').run(name.value, active ? 1 : 0, id)
  res.json({ department: { id, name: name.value, active } })
}))

function doctorDto(row, admin) {
  return {
    id: row.id,
    fullName: row.full_name,
    departmentId: row.department_id,
    departmentName: row.department_name,
    consultationFeeCents: row.consultation_fee_cents,
    active: !!row.active,
    ...(admin ? { username: row.username || '' } : {}),
  }
}

adminRouter.get('/doctors', requirePermission('doctors.read'), wrap((req, res) => {
  const admin = req.user.permissions.has('doctors.write')
  const all = req.query.all === '1' && admin
  const rows = db.prepare(`
    SELECT d.id, d.full_name, d.consultation_fee_cents, d.active, d.department_id, dep.name AS department_name, u.username
    FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
    LEFT JOIN users u ON u.id = d.user_id
    WHERE (? = 1) OR (d.active = 1 AND dep.active = 1)
    ORDER BY d.full_name COLLATE NOCASE
    LIMIT 300
  `).all(all ? 1 : 0)
  res.json({ doctors: rows.map((row) => doctorDto(row, admin)) })
}))

adminRouter.post('/doctors', requirePermission('doctors.write'), wrap((req, res) => {
  const fullName = requiredText(req.body?.fullName, "doctor's name", 120)
  const userName = username(req.body?.username)
  const pass = password(req.body?.password)
  const fee = moneyToCents(req.body?.consultationFee, 'consultation fee')
  const departmentId = Number(req.body?.departmentId)
  if (fullName.error) return fail(res, 400, fullName.error)
  if (userName.error) return fail(res, 400, userName.error)
  if (pass.error) return fail(res, 400, pass.error)
  if (fee.error) return fail(res, 400, fee.error)
  const department = db.prepare('SELECT id FROM departments WHERE id = ? AND active = 1').get(departmentId)
  if (!department) return fail(res, 400, 'Choose an active department.')
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(userName.value)) {
    return fail(res, 409, 'That username is already in use.')
  }

  const now = new Date().toISOString()
  const created = transaction(() => {
    const role = db.prepare(`SELECT id FROM roles WHERE key = 'doctor'`).get()
    const user = db.prepare(`
      INSERT INTO users (username, password_hash, full_name, role_id, active, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `).run(userName.value, bcrypt.hashSync(pass.value, 10), fullName.value, role.id, now)
    const doctor = db.prepare(`
      INSERT INTO doctors (user_id, department_id, full_name, consultation_fee_cents, active)
      VALUES (?, ?, ?, ?, 1)
    `).run(Number(user.lastInsertRowid), departmentId, fullName.value, fee.value)
    return Number(doctor.lastInsertRowid)
  })

  const row = db.prepare(`
    SELECT d.id, d.full_name, d.consultation_fee_cents, d.active, d.department_id, dep.name AS department_name, u.username
    FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
    LEFT JOIN users u ON u.id = d.user_id
    WHERE d.id = ?
  `).get(created)
  res.status(201).json({ doctor: doctorDto(row, true) })
}))

adminRouter.patch('/doctors/:id', requirePermission('doctors.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare(`
    SELECT d.id, d.user_id, d.full_name, d.department_id, d.consultation_fee_cents, d.active
    FROM doctors d WHERE d.id = ?
  `).get(id)
  if (!current) return fail(res, 404, 'Doctor not found.')

  const fullName = req.body?.fullName == null ? { value: current.full_name } : requiredText(req.body.fullName, "doctor's name", 120)
  const fee = req.body?.consultationFee == null
    ? { value: current.consultation_fee_cents }
    : moneyToCents(req.body.consultationFee, 'consultation fee')
  const departmentId = req.body?.departmentId == null ? current.department_id : Number(req.body.departmentId)
  const active = req.body?.active == null ? !!current.active : !!req.body.active
  if (fullName.error) return fail(res, 400, fullName.error)
  if (fee.error) return fail(res, 400, fee.error)
  const department = db.prepare('SELECT id, active FROM departments WHERE id = ?').get(departmentId)
  if (!department) return fail(res, 400, 'Choose a department.')
  if (active && !department.active) return fail(res, 400, 'Activate the department before activating this doctor.')

  let nextPassword = null
  if (req.body?.password) {
    const pass = password(req.body.password)
    if (pass.error) return fail(res, 400, pass.error)
    nextPassword = bcrypt.hashSync(pass.value, 10)
  }

  transaction(() => {
    db.prepare(`
      UPDATE doctors SET full_name = ?, department_id = ?, consultation_fee_cents = ?, active = ? WHERE id = ?
    `).run(fullName.value, departmentId, fee.value, active ? 1 : 0, id)
    db.prepare('UPDATE users SET full_name = ?, active = ? WHERE id = ?').run(fullName.value, active ? 1 : 0, current.user_id)
    if (nextPassword) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextPassword, current.user_id)
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(current.user_id)
  })

  const row = db.prepare(`
    SELECT d.id, d.full_name, d.consultation_fee_cents, d.active, d.department_id, dep.name AS department_name, u.username
    FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
    LEFT JOIN users u ON u.id = d.user_id
    WHERE d.id = ?
  `).get(id)
  res.json({ doctor: doctorDto(row, true) })
}))

adminRouter.get('/employees', requirePermission('employees.read'), wrap((req, res) => {
  const rows = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.active, u.created_at, r.key AS role, r.name AS role_name
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE r.key != 'doctor'
    ORDER BY u.full_name COLLATE NOCASE
    LIMIT 200
  `).all()
  res.json({
    employees: rows.map((row) => ({
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      roleName: row.role_name,
      active: !!row.active,
      createdAt: row.created_at,
    })),
  })
}))

adminRouter.post('/employees', requirePermission('employees.write'), wrap((req, res) => {
  const fullName = requiredText(req.body?.fullName, "employee's name", 120)
  const userName = username(req.body?.username)
  const pass = password(req.body?.password)
  const roleKey = String(req.body?.role ?? '')
  if (fullName.error) return fail(res, 400, fullName.error)
  if (userName.error) return fail(res, 400, userName.error)
  if (pass.error) return fail(res, 400, pass.error)
  if (!EMPLOYEE_ROLES.includes(roleKey)) return fail(res, 400, 'Choose a valid role. Add doctors from the Doctors page.')
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(userName.value)) {
    return fail(res, 409, 'That username is already in use.')
  }
  const role = db.prepare('SELECT id, name FROM roles WHERE key = ?').get(roleKey)
  const now = new Date().toISOString()
  const result = db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role_id, active, created_at)
    VALUES (?, ?, ?, ?, 1, ?)
  `).run(userName.value, bcrypt.hashSync(pass.value, 10), fullName.value, role.id, now)
  res.status(201).json({
    employee: {
      id: Number(result.lastInsertRowid),
      username: userName.value,
      fullName: fullName.value,
      role: roleKey,
      roleName: role.name,
      active: true,
      createdAt: now,
    },
  })
}))

adminRouter.patch('/employees/:id', requirePermission('employees.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.active, u.created_at, r.key AS role, r.name AS role_name
    FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.id = ? AND r.key != 'doctor'
  `).get(id)
  if (!current) return fail(res, 404, 'Employee not found.')

  const fullName = req.body?.fullName == null ? { value: current.full_name } : requiredText(req.body.fullName, "employee's name", 120)
  const roleKey = req.body?.role == null ? current.role : String(req.body.role)
  const active = req.body?.active == null ? !!current.active : !!req.body.active
  if (fullName.error) return fail(res, 400, fullName.error)
  if (!EMPLOYEE_ROLES.includes(roleKey)) return fail(res, 400, 'Choose a valid role.')
  if (id === req.user.id && !active) return fail(res, 400, 'You cannot disable your own account.')
  if (current.role === 'super_admin' && (!active || roleKey !== 'super_admin')) {
    const others = db.prepare(`
      SELECT COUNT(*) AS c FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE r.key = 'super_admin' AND u.active = 1 AND u.id != ?
    `).get(id).c
    if (others === 0) return fail(res, 400, 'Keep at least one active Super Admin.')
  }

  let nextPassword = null
  if (req.body?.password) {
    const pass = password(req.body.password)
    if (pass.error) return fail(res, 400, pass.error)
    nextPassword = bcrypt.hashSync(pass.value, 10)
  }
  const role = db.prepare('SELECT id, name FROM roles WHERE key = ?').get(roleKey)
  transaction(() => {
    db.prepare('UPDATE users SET full_name = ?, role_id = ?, active = ? WHERE id = ?').run(fullName.value, role.id, active ? 1 : 0, id)
    if (nextPassword) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextPassword, id)
    if (!active || nextPassword) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
  })
  res.json({
    employee: {
      id,
      username: current.username,
      fullName: fullName.value,
      role: roleKey,
      roleName: role.name,
      active,
      createdAt: current.created_at,
    },
  })
}))
