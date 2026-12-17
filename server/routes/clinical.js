import { Router } from 'express'
import { db, transaction } from '../db.js'
import { requireAuth, requirePermission } from '../auth.js'
import { fail, wrap } from '../http.js'
import {
  likeContains, normalizeMobile, optionalMoney, optionalText, pageQuery, pageResult, requiredText,
} from '../validate.js'

export const clinicalRouter = Router()
clinicalRouter.use(requireAuth)

const GENDERS = ['Female', 'Male', 'Other']

function ageFromDob(isoDate) {
  const born = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(born.getTime())) return null
  const today = new Date()
  let age = today.getFullYear() - born.getFullYear()
  const month = today.getMonth() - born.getMonth()
  if (month < 0 || (month === 0 && today.getDate() < born.getDate())) age -= 1
  return age
}

function patientDto(row) {
  return {
    id: row.id,
    registrationNumber: row.registration_number,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    ageYears: row.age_years,
    gender: row.gender,
    mobile: row.mobile,
    address: row.address,
    createdAt: row.created_at,
  }
}

function canSeePatient(patientId, user) {
  if (user.role !== 'doctor') return true
  if (!user.doctor_id) return false
  const row = db.prepare(`
    SELECT 1 AS ok FROM visits WHERE patient_id = ? AND doctor_id = ?
    UNION
    SELECT 1 FROM appointments WHERE patient_id = ? AND doctor_id = ?
    LIMIT 1
  `).get(patientId, user.doctor_id, patientId, user.doctor_id)
  return !!row
}

clinicalRouter.get('/patients', requirePermission('patients.read'), wrap((req, res) => {
  const q = String(req.query.q ?? '').trim()
  if (q.length < 1) return fail(res, 400, 'Enter a name, mobile number, or patient ID.')
  if (q.length > 80) return fail(res, 400, 'Search text is too long.')
  const { page, size, offset, limit } = pageQuery(req)
  const like = likeContains(q)
  const doctorId = req.user.role === 'doctor' ? req.user.doctor_id : null
  if (req.user.role === 'doctor' && !doctorId) return res.json({ items: [], page, hasMore: false })

  const rows = db.prepare(`
    SELECT p.id, p.registration_number, p.full_name, p.date_of_birth, p.age_years, p.gender, p.mobile, p.address, p.created_at
    FROM patients p
    WHERE (
      p.full_name LIKE ? ESCAPE '\\'
      OR p.mobile LIKE ? ESCAPE '\\'
      OR p.registration_number LIKE ? ESCAPE '\\'
    )
    AND (
      ? IS NULL
      OR EXISTS (SELECT 1 FROM visits v WHERE v.patient_id = p.id AND v.doctor_id = ?)
      OR EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = p.id AND a.doctor_id = ?)
    )
    ORDER BY p.id DESC
    LIMIT ? OFFSET ?
  `).all(like, like, like, doctorId, doctorId, doctorId, limit, offset)
  res.json(pageResult(rows.map(patientDto), page, size))
}))

clinicalRouter.get('/patients/:id', requirePermission('patients.read'), wrap((req, res) => {
  const id = Number(req.params.id)
  const row = db.prepare(`
    SELECT id, registration_number, full_name, date_of_birth, age_years, gender, mobile, address, created_at
    FROM patients WHERE id = ?
  `).get(id)
  if (!row) return fail(res, 404, 'Patient not found.')
  if (!canSeePatient(id, req.user)) return fail(res, 403, 'You do not have access to this patient.')

  const doctorOnly = req.user.role === 'doctor' ? req.user.doctor_id : null
  const visits = db.prepare(`
    SELECT v.id, v.visit_at, v.consultation_fee_cents, v.payment_status, d.full_name AS doctor_name, dep.name AS department_name
    FROM visits v
    JOIN doctors d ON d.id = v.doctor_id
    JOIN departments dep ON dep.id = v.department_id
    WHERE v.patient_id = ? AND (? IS NULL OR v.doctor_id = ?)
    ORDER BY v.id DESC
    LIMIT 50
  `).all(id, doctorOnly, doctorOnly).map((visit) => ({
    id: visit.id,
    visitAt: visit.visit_at,
    consultationFeeCents: visit.consultation_fee_cents,
    paymentStatus: visit.payment_status,
    doctorName: visit.doctor_name,
    departmentName: visit.department_name,
  }))

  let labOrders
  if (req.user.permissions.has('lab.read')) {
    labOrders = db.prepare(`
      SELECT id, test_name, status, result_text, created_at, verified_at
      FROM lab_orders
      WHERE patient_id = ? AND (? IS NULL OR doctor_id = ?)
      ORDER BY id DESC
      LIMIT 30
    `).all(id, doctorOnly, doctorOnly).map((order) => ({
      id: order.id,
      testName: order.test_name,
      status: order.status,
      resultText: order.result_text,
      createdAt: order.created_at,
      verifiedAt: order.verified_at,
    }))
  }

  res.json({ patient: patientDto(row), visits, labOrders })
}))

clinicalRouter.post('/patients', requirePermission('patients.create'), wrap((req, res) => {
  const fullName = requiredText(req.body?.fullName, "patient's full name", 120)
  const gender = String(req.body?.gender ?? '')
  const mobile = normalizeMobile(req.body?.mobile)
  const address = optionalText(req.body?.address, 'address', 240)
  const feeInput = optionalMoney(req.body?.consultationFee, 'consultation fee')
  const doctorId = Number(req.body?.doctorId)
  if (fullName.error) return fail(res, 400, fullName.error)
  if (!GENDERS.includes(gender)) return fail(res, 400, 'Choose a gender.')
  if (mobile.error) return fail(res, 400, mobile.error)
  if (address.error) return fail(res, 400, address.error)
  if (feeInput.error) return fail(res, 400, feeInput.error)

  let dateOfBirth = null
  let ageYears = null
  const dobRaw = String(req.body?.dateOfBirth ?? '').trim()
  if (dobRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dobRaw)) return fail(res, 400, 'Enter a valid date of birth.')
    ageYears = ageFromDob(dobRaw)
    if (ageYears == null || ageYears < 0 || ageYears > 130) return fail(res, 400, 'Enter a valid date of birth.')
    dateOfBirth = dobRaw
  } else if (req.body?.ageYears !== '' && req.body?.ageYears != null) {
    const age = Number(req.body.ageYears)
    if (!Number.isInteger(age) || age < 0 || age > 130) return fail(res, 400, 'Enter an age from 0 to 130, or a date of birth.')
    ageYears = age
  } else {
    return fail(res, 400, 'Enter a date of birth or an age.')
  }

  const doctor = db.prepare(`
    SELECT d.id, d.department_id, d.consultation_fee_cents, d.active, dep.active AS department_active, dep.name AS department_name, d.full_name
    FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
    WHERE d.id = ?
  `).get(doctorId)
  if (!doctor || !doctor.active || !doctor.department_active) return fail(res, 400, 'Select an active doctor.')

  const feeCents = feeInput.value == null ? doctor.consultation_fee_cents : feeInput.value
  let paymentStatus = req.body?.paymentStatus === 'paid' ? 'paid' : 'unpaid'
  if (feeCents === 0) paymentStatus = 'paid'
  const method = paymentStatus === 'paid' ? (req.body?.paymentMethod === 'Card' ? 'Card' : 'Cash') : ''

  const duplicate = db.prepare('SELECT id, full_name, registration_number FROM patients WHERE mobile = ?').get(mobile.value)
  if (duplicate) {
    return fail(res, 409, 'A patient with this mobile number is already registered.', {
      patient: { id: duplicate.id, fullName: duplicate.full_name, registrationNumber: duplicate.registration_number },
    })
  }

  const now = new Date().toISOString()
  let created
  try {
    created = transaction(() => {
      const settings = db.prepare('SELECT registration_prefix, next_registration FROM hospital_settings WHERE id = 1').get()
      const registrationNumber = `${settings.registration_prefix}-${String(settings.next_registration).padStart(6, '0')}`
      db.prepare('UPDATE hospital_settings SET next_registration = next_registration + 1 WHERE id = 1').run()
      const patient = db.prepare(`
        INSERT INTO patients (registration_number, full_name, date_of_birth, age_years, gender, mobile, address, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(registrationNumber, fullName.value, dateOfBirth, ageYears, gender, mobile.value, address.value, req.user.id, now)
      const patientId = Number(patient.lastInsertRowid)
      const visit = db.prepare(`
        INSERT INTO visits (patient_id, doctor_id, department_id, consultation_fee_cents, payment_status, payment_method, visit_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(patientId, doctor.id, doctor.department_id, feeCents, paymentStatus, method, now, req.user.id)
      const visitId = Number(visit.lastInsertRowid)
      const bill = db.prepare(`
        INSERT INTO bills (visit_id, patient_id, description, amount_cents, status, created_at)
        VALUES (?, ?, 'Consultation', ?, ?, ?)
      `).run(visitId, patientId, feeCents, paymentStatus, now)
      if (paymentStatus === 'paid' && feeCents > 0) {
        db.prepare(`
          INSERT INTO payments (bill_id, amount_cents, method, note, recorded_by, paid_at)
          VALUES (?, ?, ?, 'Paid at reception', ?, ?)
        `).run(Number(bill.lastInsertRowid), feeCents, method, req.user.id, now)
      }
      return { patientId, visitId, registrationNumber }
    })
  } catch (err) {
    if (String(err.message || err).includes('UNIQUE')) {
      return fail(res, 409, 'A patient with this mobile number is already registered.')
    }
    throw err
  }

  res.status(201).json({
    patient: {
      id: created.patientId,
      registrationNumber: created.registrationNumber,
      fullName: fullName.value,
      dateOfBirth,
      ageYears,
      gender,
      mobile: mobile.value,
      address: address.value,
      createdAt: now,
    },
    visit: {
      id: created.visitId,
      doctorId: doctor.id,
      doctorName: doctor.full_name,
      departmentName: doctor.department_name,
      consultationFeeCents: feeCents,
      paymentStatus,
      visitAt: now,
    },
  })
}))

function visitDetail(visitId, user) {
  const row = db.prepare(`
    SELECT v.id, v.patient_id, v.doctor_id, v.consultation_fee_cents, v.payment_status, v.payment_method, v.visit_at,
           p.registration_number, p.full_name AS patient_name, p.date_of_birth, p.age_years, p.gender, p.mobile, p.address,
           d.full_name AS doctor_name, dep.name AS department_name,
           h.name AS hospital_name, h.address AS hospital_address, h.phone AS hospital_phone,
           h.email AS hospital_email, h.currency_label
    FROM visits v
    JOIN patients p ON p.id = v.patient_id
    JOIN doctors d ON d.id = v.doctor_id
    JOIN departments dep ON dep.id = v.department_id
    JOIN hospital_settings h ON h.id = 1
    WHERE v.id = ?
  `).get(visitId)
  if (!row) return { error: 404 }
  if (user.role === 'doctor' && row.doctor_id !== user.doctor_id) return { error: 403 }
  return {
    hospital: {
      name: row.hospital_name,
      address: row.hospital_address,
      phone: row.hospital_phone,
      email: row.hospital_email,
      currencyLabel: row.currency_label,
    },
    patient: {
      id: row.patient_id,
      registrationNumber: row.registration_number,
      fullName: row.patient_name,
      dateOfBirth: row.date_of_birth,
      ageYears: row.age_years,
      gender: row.gender,
      mobile: row.mobile,
      address: row.address,
    },
    doctor: { id: row.doctor_id, fullName: row.doctor_name, departmentName: row.department_name },
    visit: {
      id: row.id,
      visitAt: row.visit_at,
      consultationFeeCents: row.consultation_fee_cents,
      paymentStatus: row.payment_status,
      paymentMethod: row.payment_method,
    },
  }
}

clinicalRouter.get('/visits/:id', requirePermission('visits.read'), wrap((req, res) => {
  const detail = visitDetail(Number(req.params.id), req.user)
  if (detail.error === 404) return fail(res, 404, 'Visit not found.')
  if (detail.error === 403) return fail(res, 403, 'You do not have access to this visit.')
  res.json(detail)
}))

clinicalRouter.get('/doctor/patients', requirePermission('patients.read'), wrap((req, res) => {
  if (req.user.role !== 'doctor' || !req.user.doctor_id) return res.json({ items: [], page: 1, hasMore: false })
  const { page, size, offset, limit } = pageQuery(req)
  const rows = db.prepare(`
    SELECT p.id, p.registration_number, p.full_name, p.age_years, p.gender, p.mobile, MAX(v.visit_at) AS last_visit
    FROM patients p
    JOIN visits v ON v.patient_id = p.id
    WHERE v.doctor_id = ?
    GROUP BY p.id
    ORDER BY last_visit DESC
    LIMIT ? OFFSET ?
  `).all(req.user.doctor_id, limit, offset)
  res.json(pageResult(rows.map((row) => ({
    id: row.id,
    registrationNumber: row.registration_number,
    fullName: row.full_name,
    ageYears: row.age_years,
    gender: row.gender,
    mobile: row.mobile,
    lastVisit: row.last_visit,
  })), page, size))
}))

clinicalRouter.get('/appointments', requirePermission('appointments.read'), wrap((req, res) => {
  const day = String(req.query.day ?? '').trim()
  const doctorFilter = req.user.role === 'doctor'
    ? req.user.doctor_id
    : (req.query.doctorId ? Number(req.query.doctorId) : null)
  if (req.user.role === 'doctor' && !doctorFilter) return res.json({ appointments: [] })
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail(res, 400, 'Choose a valid date.')

  const rows = db.prepare(`
    SELECT a.id, a.appointment_at, a.status, a.reason, a.patient_id, a.doctor_id,
           p.full_name AS patient_name, p.registration_number, p.mobile,
           d.full_name AS doctor_name
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctors d ON d.id = a.doctor_id
    WHERE (? IS NULL OR a.doctor_id = ?)
      AND (? = '' OR date(a.appointment_at, 'localtime') = ?)
    ORDER BY a.appointment_at
    LIMIT 50
  `).all(doctorFilter, doctorFilter, day, day)
  res.json({
    appointments: rows.map((row) => ({
      id: row.id,
      appointmentAt: row.appointment_at,
      status: row.status,
      reason: row.reason,
      patientId: row.patient_id,
      patientName: row.patient_name,
      registrationNumber: row.registration_number,
      mobile: row.mobile,
      doctorId: row.doctor_id,
      doctorName: row.doctor_name,
    })),
  })
}))

clinicalRouter.post('/appointments', requirePermission('appointments.write'), wrap((req, res) => {
  const patientId = Number(req.body?.patientId)
  const doctorId = Number(req.body?.doctorId)
  const when = new Date(req.body?.appointmentAt)
  const reason = optionalText(req.body?.reason, 'reason', 200)
  if (!patientId) return fail(res, 400, 'Choose a patient.')
  if (Number.isNaN(when.getTime())) return fail(res, 400, 'Choose a date and time.')
  if (reason.error) return fail(res, 400, reason.error)
  const patient = db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId)
  if (!patient) return fail(res, 400, 'Choose a patient.')
  const doctor = db.prepare(`
    SELECT d.id, d.full_name FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
    WHERE d.id = ? AND d.active = 1 AND dep.active = 1
  `).get(doctorId)
  if (!doctor) return fail(res, 400, 'Select an active doctor.')
  const now = new Date().toISOString()
  const result = db.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, appointment_at, status, reason, created_by, created_at)
    VALUES (?, ?, ?, 'scheduled', ?, ?, ?)
  `).run(patientId, doctorId, when.toISOString(), reason.value, req.user.id, now)
  res.status(201).json({
    appointment: {
      id: Number(result.lastInsertRowid),
      appointmentAt: when.toISOString(),
      status: 'scheduled',
      reason: reason.value,
      patientId,
      doctorId,
      doctorName: doctor.full_name,
    },
  })
}))

clinicalRouter.patch('/appointments/:id', requirePermission('appointments.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const status = String(req.body?.status ?? '')
  if (!['scheduled', 'completed', 'cancelled'].includes(status)) return fail(res, 400, 'Choose a valid status.')
  const current = db.prepare('SELECT id FROM appointments WHERE id = ?').get(id)
  if (!current) return fail(res, 404, 'Appointment not found.')
  db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(status, id)
  res.json({ appointment: { id, status } })
}))

clinicalRouter.get('/visits', requirePermission('visits.read'), wrap((req, res) => {
  const patientId = Number(req.query.patientId)
  if (!patientId) return fail(res, 400, 'Choose a patient.')
  const rows = db.prepare(`
    SELECT v.id, v.visit_at, v.consultation_fee_cents, v.payment_status, v.payment_method,
           d.full_name AS doctor_name, dep.name AS department_name
    FROM visits v
    JOIN doctors d ON d.id = v.doctor_id
    JOIN departments dep ON dep.id = v.department_id
    WHERE v.patient_id = ?
    ORDER BY v.id DESC
    LIMIT 50
  `).all(patientId)
  res.json({
    visits: rows.map((row) => ({
      id: row.id,
      visitAt: row.visit_at,
      consultationFeeCents: row.consultation_fee_cents,
      paymentStatus: row.payment_status,
      paymentMethod: row.payment_method,
      doctorName: row.doctor_name,
      departmentName: row.department_name,
    })),
  })
}))
