import { Router } from 'express'
import { db, transaction } from '../db.js'
import { requireAuth, requirePermission } from '../auth.js'
import { fail, wrap } from '../http.js'
import { likeContains, moneyToCents, optionalText, pageQuery, pageResult, requiredText } from '../validate.js'

export const moduleRouter = Router()
moduleRouter.use(requireAuth)

function doctorCanAccessPatient(user, patientId) {
  if (user.role !== 'doctor') return true
  const row = db.prepare(`
    SELECT 1 AS ok FROM visits WHERE patient_id = ? AND doctor_id = ?
    UNION SELECT 1 FROM appointments WHERE patient_id = ? AND doctor_id = ?
    LIMIT 1
  `).get(patientId, user.doctor_id, patientId, user.doctor_id)
  return !!row
}

moduleRouter.get('/lab-orders', requirePermission('lab.read'), wrap((req, res) => {
  const status = String(req.query.status ?? '').trim()
  const allowed = ['', 'ordered', 'collected', 'resulted', 'verified']
  if (!allowed.includes(status)) return fail(res, 400, 'Choose a valid status.')
  const doctorId = req.user.role === 'doctor' ? req.user.doctor_id : null
  const rows = db.prepare(`
    SELECT o.id, o.test_name, o.status, o.result_text, o.created_at, o.collected_at, o.verified_at,
           p.full_name AS patient_name, p.registration_number, d.full_name AS doctor_name,
           o.test_id, o.visit_id, o.doctor_id
    FROM lab_orders o
    JOIN patients p ON p.id = o.patient_id
    LEFT JOIN doctors d ON d.id = o.doctor_id
    WHERE (? = '' OR o.status = ?)
      AND (? IS NULL OR o.doctor_id = ?)
    ORDER BY o.id DESC
    LIMIT 50
  `).all(status, status, doctorId, doctorId)
  res.json({
    orders: rows.map((row) => ({
      id: row.id,
      testName: row.test_name,
      status: row.status,
      resultText: row.result_text,
      createdAt: row.created_at,
      collectedAt: row.collected_at,
      verifiedAt: row.verified_at,
      patientName: row.patient_name,
      registrationNumber: row.registration_number,
      doctorName: row.doctor_name || '',
      testId: row.test_id,
      visitId: row.visit_id,
      doctorId: row.doctor_id,
    })),
  })
}))

moduleRouter.post('/lab-orders', requirePermission('lab.order'), wrap((req, res) => {
  const patientId = Number(req.body?.patientId)
  const visitId = req.body?.visitId ? Number(req.body.visitId) : null
  const testId = req.body?.testId ? Number(req.body.testId) : null
  const testName = requiredText(req.body?.testName, 'test name', 120)
  if (testName.error) return fail(res, 400, testName.error)
  const patient = db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId)
  if (!patient) return fail(res, 400, 'Choose a patient.')
  if (!doctorCanAccessPatient(req.user, patientId)) return fail(res, 403, 'You do not have access to this patient.')
  if (visitId) {
    const visit = db.prepare('SELECT id, doctor_id FROM visits WHERE id = ? AND patient_id = ?').get(visitId, patientId)
    if (!visit) return fail(res, 400, 'That visit does not match this patient.')
    if (req.user.role === 'doctor' && visit.doctor_id !== req.user.doctor_id) {
      return fail(res, 403, 'You do not have access to this visit.')
    }
  }
  let doctorId = req.user.doctor_id || null
  if (visitId) {
    const visit = db.prepare('SELECT doctor_id FROM visits WHERE id = ?').get(visitId)
    if (visit) doctorId = visit.doctor_id
  }
  const now = new Date().toISOString()
  const test = testId ? db.prepare('SELECT name FROM lab_tests WHERE id = ?').get(testId) : null
  const finalTestName = test ? test.name : testName.value
  const result = db.prepare(`
    INSERT INTO lab_orders (patient_id, visit_id, doctor_id, test_id, test_name, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'ordered', ?)
  `).run(patientId, visitId, doctorId, testId, finalTestName, now)
  const orderId = Number(result.lastInsertRowid)
  // If testId provided and it's a panel, create order items for all parameters
  if (testId) {
    const parameters = db.prepare('SELECT id FROM lab_parameters WHERE test_id = ? AND active = 1').all(testId)
    for (const param of parameters) {
      db.prepare('INSERT INTO lab_order_items (order_id, test_id, parameter_id) VALUES (?, ?, ?)').run(orderId, testId, param.id)
    }
  }
  res.status(201).json({ order: { id: orderId, testName: finalTestName, status: 'ordered', createdAt: now, testId } })
}))

moduleRouter.get('/lab-orders/:id', requirePermission('lab.read'), wrap((req, res) => {
  const id = Number(req.params.id)
  const order = db.prepare(`
    SELECT o.*, p.full_name AS patient_name, p.registration_number, p.age_years, p.gender,
           d.full_name AS doctor_name, v.id AS visit_id
    FROM lab_orders o
    JOIN patients p ON p.id = o.patient_id
    LEFT JOIN doctors d ON d.id = o.doctor_id
    LEFT JOIN visits v ON v.id = o.visit_id
    WHERE o.id = ?
  `).get(id)
  if (!order) return fail(res, 404, 'Lab order not found.')
  const doctorId = req.user.role === 'doctor' ? req.user.doctor_id : null
  if (doctorId && order.doctor_id !== doctorId) return fail(res, 403, 'You do not have access to this order.')
  const items = db.prepare(`
    SELECT oi.*, t.name AS test_name, t.short_name, p.name AS parameter_name, p.unit, p.reference_male, p.reference_female, p.reference_other, p.is_calculated, p.calc_formula
    FROM lab_order_items oi
    JOIN lab_tests t ON t.id = oi.test_id
    JOIN lab_parameters p ON p.id = oi.parameter_id
    WHERE oi.order_id = ?
    ORDER BY p.display_order
  `).all(id)
  res.json({ order: { ...order, items } })
}))

moduleRouter.patch('/lab-orders/:id', requireAuth, wrap((req, res) => {
  const id = Number(req.params.id)
  const action = String(req.body?.action ?? '')
  const order = db.prepare('SELECT id, status, test_id FROM lab_orders WHERE id = ?').get(id)
  if (!order) return fail(res, 404, 'Lab order not found.')
  const now = new Date().toISOString()

  if (action === 'collect') {
    if (!req.user.permissions.has('lab.collect')) return fail(res, 403, 'You do not have access to this action.')
    if (order.status !== 'ordered') return fail(res, 400, 'Only a new order can be marked as collected.')
    db.prepare(`UPDATE lab_orders SET status = 'collected', collected_at = ?, collected_by = ? WHERE id = ?`).run(now, req.user.id, id)
    return res.json({ order: { id, status: 'collected' } })
  }
  if (action === 'result') {
    if (!req.user.permissions.has('lab.result')) return fail(res, 403, 'You do not have access to this action.')
    if (order.status !== 'collected') return fail(res, 400, 'Collect the sample before entering a result.')
    const results = req.body?.results || [] // array of { parameterId, value, text }
    const resultText = req.body?.resultText // legacy format
    if ((!Array.isArray(results) || results.length === 0) && !resultText) {
      return fail(res, 400, 'At least one result parameter or resultText is required.')
    }
    transaction(() => {
      if (Array.isArray(results) && results.length > 0) {
        for (const r of results) {
          db.prepare('UPDATE lab_order_items SET result_value = ?, result_text = ? WHERE order_id = ? AND parameter_id = ?').run(r.value || '', r.text || '', id, Number(r.parameterId))
        }
      }
      db.prepare(`
        UPDATE lab_orders
        SET status = 'resulted', result_text = ?, result_entered_at = ?, entered_by = ?
        WHERE id = ?
      `).run(resultText || '', now, req.user.id, id)
    })
    return res.json({ order: { id, status: 'resulted' } })
  }
  if (action === 'verify') {
    if (!req.user.permissions.has('lab.verify')) return fail(res, 403, 'You do not have access to this action.')
    if (order.status !== 'resulted') return fail(res, 400, 'A result must be entered before it can be verified.')
    db.prepare(`UPDATE lab_orders SET status = 'verified', verified_at = ?, verified_by = ? WHERE id = ?`).run(now, req.user.id, id)
    return res.json({ order: { id, status: 'verified' } })
  }
  return fail(res, 400, 'Choose a valid lab action.')
}))

// ============ LAB CATEGORIES ============
moduleRouter.get('/lab-categories', requirePermission('lab.read', 'lab.manage'), wrap((req, res) => {
  const rows = db.prepare('SELECT id, name, display_order, active FROM lab_categories WHERE active = 1 ORDER BY display_order, name').all()
  res.json({ categories: rows })
}))

moduleRouter.post('/lab-categories', requirePermission('lab.manage'), wrap((req, res) => {
  const name = requiredText(req.body?.name, 'category name', 80)
  const displayOrder = Number(req.body?.displayOrder ?? 0)
  if (name.error) return fail(res, 400, name.error)
  if (!Number.isInteger(displayOrder) || displayOrder < 0) return fail(res, 400, 'Display order must be a non-negative integer.')
  const result = db.prepare('INSERT INTO lab_categories (name, display_order, active) VALUES (?, ?, 1)').run(name.value, displayOrder)
  res.status(201).json({ category: { id: Number(result.lastInsertRowid), name: name.value, displayOrder, active: 1 } })
}))

moduleRouter.patch('/lab-categories/:id', requirePermission('lab.manage'), wrap((req, res) => {
  const id = Number(req.params.id)
  const name = optionalText(req.body?.name, 'category name', 80)
  const displayOrder = req.body?.displayOrder !== undefined ? Number(req.body.displayOrder) : null
  const active = req.body?.active !== undefined ? Number(req.body.active) : null
  if (name.error) return fail(res, 400, name.error)
  if (displayOrder !== null && (!Number.isInteger(displayOrder) || displayOrder < 0)) return fail(res, 400, 'Display order must be a non-negative integer.')
  if (active !== null && ![0, 1].includes(active)) return fail(res, 400, 'Active must be 0 or 1.')
  const cat = db.prepare('SELECT id FROM lab_categories WHERE id = ?').get(id)
  if (!cat) return fail(res, 404, 'Category not found.')
  const updates = []
  const params = []
  if (name.value) { updates.push('name = ?'); params.push(name.value) }
  if (displayOrder !== null) { updates.push('display_order = ?'); params.push(displayOrder) }
  if (active !== null) { updates.push('active = ?'); params.push(active) }
  if (updates.length) {
    params.push(id)
    db.prepare(`UPDATE lab_categories SET ${updates.join(', ')} WHERE id = ?`).run(...params)
  }
  const updated = db.prepare('SELECT id, name, display_order, active FROM lab_categories WHERE id = ?').get(id)
  res.json({ category: updated })
}))

moduleRouter.delete('/lab-categories/:id', requirePermission('lab.manage'), wrap((req, res) => {
  const id = Number(req.params.id)
  const cat = db.prepare('SELECT id FROM lab_categories WHERE id = ?').get(id)
  if (!cat) return fail(res, 404, 'Category not found.')
  const hasTests = db.prepare('SELECT 1 FROM lab_tests WHERE category_id = ? LIMIT 1').get(id)
  if (hasTests) return fail(res, 400, 'Cannot delete category with tests. Delete or move tests first.')
  db.prepare('DELETE FROM lab_categories WHERE id = ?').run(id)
  res.json({ ok: true })
}))

// ============ LAB TESTS ============
moduleRouter.get('/lab-tests', requirePermission('lab.read', 'lab.manage', 'lab.order'), wrap((req, res) => {
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null
  const includeInactive = req.query.includeInactive === 'true'
  let query = `
    SELECT t.id, t.category_id, t.name, t.short_name, t.is_panel, t.display_order, t.active, t.price_cents,
           c.name AS category_name
    FROM lab_tests t
    JOIN lab_categories c ON c.id = t.category_id
    WHERE c.active = 1
  `
  const params = []
  if (!includeInactive) query += ' AND t.active = 1'
  if (categoryId) { query += ' AND t.category_id = ?'; params.push(categoryId) }
  query += ' ORDER BY t.display_order, t.name'
  const rows = db.prepare(query).all(...params)
  res.json({ tests: rows })
}))

moduleRouter.get('/lab-tests/:id', requirePermission('lab.read', 'lab.manage', 'lab.order'), wrap((req, res) => {
  const id = Number(req.params.id)
  const test = db.prepare(`
    SELECT t.id, t.category_id, t.name, t.short_name, t.is_panel, t.display_order, t.active, t.price_cents,
           c.name AS category_name
    FROM lab_tests t
    JOIN lab_categories c ON c.id = t.category_id
    WHERE t.id = ?
  `).get(id)
  if (!test) return fail(res, 404, 'Test not found.')
  const params = db.prepare(`
    SELECT id, name, unit, reference_male, reference_female, reference_other, display_order, active, is_calculated, calc_formula
    FROM lab_parameters
    WHERE test_id = ? AND active = 1
    ORDER BY display_order, name
  `).all(id)
  res.json({ test: { ...test, parameters: params } })
}))

moduleRouter.post('/lab-tests', requirePermission('lab.manage'), wrap((req, res) => {
  const categoryId = Number(req.body?.categoryId)
  const name = requiredText(req.body?.name, 'test name', 120)
  const shortName = optionalText(req.body?.shortName, 'short name', 30)
  const isPanel = req.body?.isPanel === true ? 1 : 0
  const displayOrder = Number(req.body?.displayOrder ?? 0)
  const priceCents = Number(req.body?.priceCents ?? 0)
  if (!db.prepare('SELECT id FROM lab_categories WHERE id = ? AND active = 1').get(categoryId)) return fail(res, 400, 'Choose an active category.')
  if (name.error) return fail(res, 400, name.error)
  if (shortName.error) return fail(res, 400, shortName.error)
  if (!Number.isInteger(displayOrder) || displayOrder < 0) return fail(res, 400, 'Display order must be a non-negative integer.')
  if (!Number.isInteger(priceCents) || priceCents < 0) return fail(res, 400, 'Price must be a non-negative integer.')
  const result = db.prepare(`
    INSERT INTO lab_tests (category_id, name, short_name, is_panel, display_order, active, price_cents)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `).run(categoryId, name.value, shortName.value || null, isPanel, displayOrder, priceCents)
  res.status(201).json({ test: { id: Number(result.lastInsertRowid), categoryId, name: name.value, shortName: shortName.value || null, isPanel, displayOrder, active: 1, priceCents } })
}))

moduleRouter.patch('/lab-tests/:id', requirePermission('lab.manage'), wrap((req, res) => {
  const id = Number(req.params.id)
  const test = db.prepare('SELECT id FROM lab_tests WHERE id = ?').get(id)
  if (!test) return fail(res, 404, 'Test not found.')
  const categoryId = req.body?.categoryId !== undefined ? Number(req.body.categoryId) : null
  const name = optionalText(req.body?.name, 'test name', 120)
  const shortName = optionalText(req.body?.shortName, 'short name', 30)
  const isPanel = req.body?.isPanel !== undefined ? (req.body.isPanel === true ? 1 : 0) : null
  const displayOrder = req.body?.displayOrder !== undefined ? Number(req.body.displayOrder) : null
  const active = req.body?.active !== undefined ? Number(req.body.active) : null
  const priceCents = req.body?.priceCents !== undefined ? Number(req.body.priceCents) : null
  if (categoryId !== null && !db.prepare('SELECT id FROM lab_categories WHERE id = ? AND active = 1').get(categoryId)) return fail(res, 400, 'Choose an active category.')
  if (name.error) return fail(res, 400, name.error)
  if (shortName.error) return fail(res, 400, shortName.error)
  if (displayOrder !== null && (!Number.isInteger(displayOrder) || displayOrder < 0)) return fail(res, 400, 'Display order must be a non-negative integer.')
  if (active !== null && ![0, 1].includes(active)) return fail(res, 400, 'Active must be 0 or 1.')
  if (priceCents !== null && (!Number.isInteger(priceCents) || priceCents < 0)) return fail(res, 400, 'Price must be a non-negative integer.')
  const updates = []
  const params = []
  if (categoryId !== null) { updates.push('category_id = ?'); params.push(categoryId) }
  if (name.value) { updates.push('name = ?'); params.push(name.value) }
  if (shortName.value !== undefined) { updates.push('short_name = ?'); params.push(shortName.value) }
  if (isPanel !== null) { updates.push('is_panel = ?'); params.push(isPanel) }
  if (displayOrder !== null) { updates.push('display_order = ?'); params.push(displayOrder) }
  if (active !== null) { updates.push('active = ?'); params.push(active) }
  if (priceCents !== null) { updates.push('price_cents = ?'); params.push(priceCents) }
  if (updates.length) {
    params.push(id)
    db.prepare(`UPDATE lab_tests SET ${updates.join(', ')} WHERE id = ?`).run(...params)
  }
  const updated = db.prepare(`
    SELECT t.id, t.category_id, t.name, t.short_name, t.is_panel, t.display_order, t.active, t.price_cents,
           c.name AS category_name
    FROM lab_tests t JOIN lab_categories c ON c.id = t.category_id
    WHERE t.id = ?
  `).get(id)
  res.json({ test: updated })
}))

moduleRouter.delete('/lab-tests/:id', requirePermission('lab.manage'), wrap((req, res) => {
  const id = Number(req.params.id)
  const test = db.prepare('SELECT id FROM lab_tests WHERE id = ?').get(id)
  if (!test) return fail(res, 404, 'Test not found.')
  const hasOrders = db.prepare('SELECT 1 FROM lab_order_items WHERE test_id = ? LIMIT 1').get(id)
  if (hasOrders) return fail(res, 400, 'Cannot delete test with existing orders. Mark as inactive instead.')
  db.prepare('DELETE FROM lab_parameters WHERE test_id = ?').run(id)
  db.prepare('DELETE FROM lab_tests WHERE id = ?').run(id)
  res.json({ ok: true })
}))

// ============ LAB PARAMETERS ============
moduleRouter.post('/lab-parameters', requirePermission('lab.manage'), wrap((req, res) => {
  const testId = Number(req.body?.testId)
  const name = requiredText(req.body?.name, 'parameter name', 80)
  const unit = optionalText(req.body?.unit, 'unit', 30)
  const referenceMale = optionalText(req.body?.referenceMale, 'male reference', 80)
  const referenceFemale = optionalText(req.body?.referenceFemale, 'female reference', 80)
  const referenceOther = optionalText(req.body?.referenceOther, 'other reference', 80)
  const displayOrder = Number(req.body?.displayOrder ?? 0)
  const isCalculated = req.body?.isCalculated === true ? 1 : 0
  const calcFormula = optionalText(req.body?.calcFormula, 'calculation formula', 200)
  if (!db.prepare('SELECT id FROM lab_tests WHERE id = ?').get(testId)) return fail(res, 400, 'Choose a valid test.')
  if (name.error) return fail(res, 400, name.error)
  if (unit.error) return fail(res, 400, unit.error)
  if (referenceMale.error) return fail(res, 400, referenceMale.error)
  if (referenceFemale.error) return fail(res, 400, referenceFemale.error)
  if (referenceOther.error) return fail(res, 400, referenceOther.error)
  if (calcFormula.error) return fail(res, 400, calcFormula.error)
  if (!Number.isInteger(displayOrder) || displayOrder < 0) return fail(res, 400, 'Display order must be a non-negative integer.')
  const result = db.prepare(`
    INSERT INTO lab_parameters (test_id, name, unit, reference_male, reference_female, reference_other, display_order, active, is_calculated, calc_formula)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(testId, name.value, unit.value, referenceMale.value, referenceFemale.value, referenceOther.value, displayOrder, isCalculated, calcFormula.value)
  res.status(201).json({ parameter: { id: Number(result.lastInsertRowid), testId, name: name.value, unit: unit.value, referenceMale: referenceMale.value, referenceFemale: referenceFemale.value, referenceOther: referenceOther.value, displayOrder, active: 1, isCalculated, calcFormula: calcFormula.value } })
}))

moduleRouter.patch('/lab-parameters/:id', requirePermission('lab.manage'), wrap((req, res) => {
  const id = Number(req.params.id)
  const param = db.prepare('SELECT id FROM lab_parameters WHERE id = ?').get(id)
  if (!param) return fail(res, 404, 'Parameter not found.')
  const name = optionalText(req.body?.name, 'parameter name', 80)
  const unit = optionalText(req.body?.unit, 'unit', 30)
  const referenceMale = optionalText(req.body?.referenceMale, 'male reference', 80)
  const referenceFemale = optionalText(req.body?.referenceFemale, 'female reference', 80)
  const referenceOther = optionalText(req.body?.referenceOther, 'other reference', 80)
  const displayOrder = req.body?.displayOrder !== undefined ? Number(req.body.displayOrder) : null
  const active = req.body?.active !== undefined ? Number(req.body.active) : null
  const isCalculated = req.body?.isCalculated !== undefined ? (req.body.isCalculated === true ? 1 : 0) : null
  const calcFormula = optionalText(req.body?.calcFormula, 'calculation formula', 200)
  if (name.error) return fail(res, 400, name.error)
  if (unit.error) return fail(res, 400, unit.error)
  if (referenceMale.error) return fail(res, 400, referenceMale.error)
  if (referenceFemale.error) return fail(res, 400, referenceFemale.error)
  if (referenceOther.error) return fail(res, 400, referenceOther.error)
  if (calcFormula.error) return fail(res, 400, calcFormula.error)
  if (displayOrder !== null && (!Number.isInteger(displayOrder) || displayOrder < 0)) return fail(res, 400, 'Display order must be a non-negative integer.')
  if (active !== null && ![0, 1].includes(active)) return fail(res, 400, 'Active must be 0 or 1.')
  const updates = []
  const params = []
  if (name.value) { updates.push('name = ?'); params.push(name.value) }
  if (unit.value !== undefined) { updates.push('unit = ?'); params.push(unit.value) }
  if (referenceMale.value !== undefined) { updates.push('reference_male = ?'); params.push(referenceMale.value) }
  if (referenceFemale.value !== undefined) { updates.push('reference_female = ?'); params.push(referenceFemale.value) }
  if (referenceOther.value !== undefined) { updates.push('reference_other = ?'); params.push(referenceOther.value) }
  if (displayOrder !== null) { updates.push('display_order = ?'); params.push(displayOrder) }
  if (active !== null) { updates.push('active = ?'); params.push(active) }
  if (isCalculated !== null) { updates.push('is_calculated = ?'); params.push(isCalculated) }
  if (calcFormula.value !== undefined) { updates.push('calc_formula = ?'); params.push(calcFormula.value) }
  if (updates.length) {
    params.push(id)
    db.prepare(`UPDATE lab_parameters SET ${updates.join(', ')} WHERE id = ?`).run(...params)
  }
  const updated = db.prepare('SELECT id, test_id, name, unit, reference_male, reference_female, reference_other, display_order, active, is_calculated, calc_formula FROM lab_parameters WHERE id = ?').get(id)
  res.json({ parameter: updated })
}))

moduleRouter.delete('/lab-parameters/:id', requirePermission('lab.manage'), wrap((req, res) => {
  const id = Number(req.params.id)
  const param = db.prepare('SELECT id FROM lab_parameters WHERE id = ?').get(id)
  if (!param) return fail(res, 404, 'Parameter not found.')
  db.prepare('DELETE FROM lab_parameters WHERE id = ?').run(id)
  res.json({ ok: true })
}))

// ============ LAB BILLING ============
moduleRouter.get('/lab-bills', requirePermission('lab.billing', 'lab.read'), wrap((req, res) => {
  const status = String(req.query.status ?? '').trim()
  const patientId = req.query.patientId ? Number(req.query.patientId) : null
  const { page, size, offset, limit } = pageQuery(req)
  let query = `
    SELECT b.id, b.order_id, b.patient_id, b.doctor_id, b.total_cents, b.paid_cents, b.status, b.created_at,
           p.full_name AS patient_name, p.registration_number,
           d.full_name AS doctor_name
    FROM lab_bills b
    JOIN patients p ON p.id = b.patient_id
    LEFT JOIN doctors d ON d.id = b.doctor_id
    WHERE 1=1
  `
  const params = []
  if (status) { query += ' AND b.status = ?'; params.push(status) }
  if (patientId) { query += ' AND b.patient_id = ?'; params.push(patientId) }
  query += ' ORDER BY b.id DESC LIMIT ? OFFSET ?'
  params.push(limit, offset)
  const rows = db.prepare(query).all(...params)
  res.json(pageResult(rows.map((row) => ({
    id: row.id,
    orderId: row.order_id,
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    totalCents: row.total_cents,
    paidCents: row.paid_cents,
    status: row.status,
    createdAt: row.created_at,
    patientName: row.patient_name,
    registrationNumber: row.registration_number,
    doctorName: row.doctor_name || '',
  })), page, size))
}))

moduleRouter.get('/lab-bills/:id', requirePermission('lab.billing', 'lab.read'), wrap((req, res) => {
  const id = Number(req.params.id)
  const bill = db.prepare(`
    SELECT b.*, p.full_name AS patient_name, p.registration_number, p.age_years, p.gender, p.mobile, p.address,
           d.full_name AS doctor_name, u.full_name AS created_by_name,
           h.name AS hospital_name, h.address AS hospital_address, h.phone AS hospital_phone, h.email AS hospital_email, h.currency_label
    FROM lab_bills b
    JOIN patients p ON p.id = b.patient_id
    LEFT JOIN doctors d ON d.id = b.doctor_id
    LEFT JOIN users u ON u.id = b.created_by
    JOIN hospital_settings h ON h.id = 1
    WHERE b.id = ?
  `).get(id)
  if (!bill) return fail(res, 404, 'Lab bill not found.')
  const items = db.prepare(`
    SELECT * FROM lab_bill_items WHERE bill_id = ? ORDER BY id
  `).all(id)
  const payments = db.prepare(`
    SELECT lp.*, u.full_name AS recorded_by_name
    FROM lab_payments lp
    LEFT JOIN users u ON u.id = lp.recorded_by
    WHERE lp.bill_id = ?
    ORDER BY lp.paid_at
  `).all(id)
  res.json({ bill: { ...bill, items, payments } })
}))

moduleRouter.post('/lab-bills', requirePermission('lab.billing'), wrap((req, res) => {
  const orderId = Number(req.body?.orderId)
  if (!orderId) return fail(res, 400, 'Choose a lab order.')
  const order = db.prepare(`
    SELECT o.*, p.full_name AS patient_name, p.registration_number
    FROM lab_orders o
    JOIN patients p ON p.id = o.patient_id
    WHERE o.id = ?
  `).get(orderId)
  if (!order) return fail(res, 404, 'Lab order not found.')
  const existing = db.prepare('SELECT id FROM lab_bills WHERE order_id = ?').get(orderId)
  if (existing) return fail(res, 409, 'A bill already exists for this order.')
  const test = order.test_id ? db.prepare('SELECT name, price_cents FROM lab_tests WHERE id = ?').get(order.test_id) : null
  const testName = test ? test.name : order.test_name
  const priceCents = test ? test.price_cents : 0
  const now = new Date().toISOString()
  const totalCents = priceCents
  const billResult = db.prepare(`
    INSERT INTO lab_bills (order_id, patient_id, doctor_id, total_cents, paid_cents, status, created_at, created_by)
    VALUES (?, ?, ?, ?, 0, 'unpaid', ?, ?)
  `).run(orderId, order.patient_id, order.doctor_id, totalCents, now, req.user.id)
  const billId = Number(billResult.lastInsertRowid)
  db.prepare(`
    INSERT INTO lab_bill_items (bill_id, test_id, test_name, price_cents)
    VALUES (?, ?, ?, ?)
  `).run(billId, order.test_id, testName, priceCents)
  const bill = db.prepare(`
    SELECT b.*, p.full_name AS patient_name, p.registration_number, d.full_name AS doctor_name
    FROM lab_bills b
    JOIN patients p ON p.id = b.patient_id
    LEFT JOIN doctors d ON d.id = b.doctor_id
    WHERE b.id = ?
  `).get(billId)
  res.status(201).json({ bill })
}))

moduleRouter.post('/lab-bills/:id/payments', requirePermission('lab.billing'), wrap((req, res) => {
  const id = Number(req.params.id)
  const amount = moneyToCents(req.body?.amount, 'payment amount')
  const method = req.body?.method === 'Card' ? 'Card' : req.body?.method === 'Other' ? 'Other' : req.body?.method === 'Cash' ? 'Cash' : req.body?.method === 'UPI' ? 'UPI' : ''
  if (amount.error) return fail(res, 400, amount.error)
  if (!method) return fail(res, 400, 'Choose a payment method.')
  if (amount.value <= 0) return fail(res, 400, 'Enter a payment amount greater than zero.')
  const bill = db.prepare('SELECT id, total_cents, paid_cents, status FROM lab_bills WHERE id = ?').get(id)
  if (!bill) return fail(res, 404, 'Bill not found.')
  if (bill.status === 'paid') return fail(res, 400, 'This bill is already paid.')
  const now = new Date().toISOString()
  const status = transaction(() => {
    db.prepare(`
      INSERT INTO lab_payments (bill_id, amount_cents, method, note, recorded_by, paid_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, amount.value, method, req.body?.note || '', req.user.id, now)
    const paid = db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS total FROM lab_payments WHERE bill_id = ?').get(id).total
    const next = paid <= 0 ? 'unpaid' : paid < bill.total_cents ? 'partial' : 'paid'
    db.prepare('UPDATE lab_bills SET paid_cents = ?, status = ? WHERE id = ?').run(paid, next, id)
    return next
  })
  res.status(201).json({ bill: { id, status } })
}))

moduleRouter.get('/lab-billing/report', requirePermission('lab.billing'), wrap((req, res) => {
  const from = String(req.query.from ?? '')
  const to = String(req.query.to ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return fail(res, 400, 'Choose a start date and an end date.')
  }
  const fromIso = new Date(`${from}T00:00:00`).toISOString()
  const toIso = new Date(`${to}T23:59:59.999`).toISOString()
  const rows = db.prepare(`
    SELECT lp.paid_at, lp.amount_cents, lp.method, lp.note,
           b.id AS bill_id, b.order_id, p.full_name, p.registration_number, d.full_name AS doctor_name,
           u.full_name AS recorded_by
    FROM lab_payments lp
    JOIN lab_bills b ON b.id = lp.bill_id
    JOIN patients p ON p.id = b.patient_id
    LEFT JOIN doctors d ON d.id = b.doctor_id
    LEFT JOIN users u ON u.id = lp.recorded_by
    WHERE lp.paid_at >= ? AND lp.paid_at <= ?
    ORDER BY lp.paid_at
    LIMIT 500
  `).all(fromIso, toIso)
  res.json({
    payments: rows.map((row) => ({
      paidAt: row.paid_at,
      amountCents: row.amount_cents,
      method: row.method,
      note: row.note,
      billId: row.bill_id,
      orderId: row.order_id,
      patientName: row.full_name,
      registrationNumber: row.registration_number,
      doctorName: row.doctor_name || '',
      recordedBy: row.recorded_by || '',
    })),
  })
}))

moduleRouter.get('/pharmacy/visits', requirePermission('pharmacy.read'), wrap((req, res) => {
  const q = String(req.query.q ?? '').trim()
  if (q.length > 80) return fail(res, 400, 'Search text is too long.')
  const like = q ? likeContains(q) : null
  const rows = db.prepare(`
    SELECT v.id, v.visit_at, v.payment_status, p.id AS patient_id, p.full_name, p.registration_number, p.mobile, d.full_name AS doctor_name
    FROM visits v
    JOIN patients p ON p.id = v.patient_id
    JOIN doctors d ON d.id = v.doctor_id
    WHERE (
      ? IS NULL
      OR p.full_name LIKE ? ESCAPE '\\'
      OR p.mobile LIKE ? ESCAPE '\\'
      OR p.registration_number LIKE ? ESCAPE '\\'
    )
    ORDER BY v.id DESC
    LIMIT 25
  `).all(like, like, like, like)
  res.json({
    visits: rows.map((row) => ({
      id: row.id,
      visitAt: row.visit_at,
      paymentStatus: row.payment_status,
      patientId: row.patient_id,
      patientName: row.full_name,
      registrationNumber: row.registration_number,
      mobile: row.mobile,
      doctorName: row.doctor_name,
    })),
  })
}))

moduleRouter.get('/dispenses', requirePermission('pharmacy.read'), wrap((req, res) => {
  const patientId = Number(req.query.patientId)
  if (!patientId) return fail(res, 400, 'Choose a patient.')
  const rows = db.prepare(`
    SELECT d.id, d.quantity, d.note, d.dispensed_at, m.name, m.strength, m.unit, u.full_name AS dispensed_by
    FROM dispenses d
    JOIN medicines m ON m.id = d.medicine_id
    LEFT JOIN users u ON u.id = d.dispensed_by
    WHERE d.patient_id = ?
    ORDER BY d.id DESC
    LIMIT 30
  `).all(patientId)
  res.json({
    dispenses: rows.map((row) => ({
      id: row.id,
      quantity: row.quantity,
      note: row.note,
      dispensedAt: row.dispensed_at,
      medicineName: row.name,
      strength: row.strength,
      unit: row.unit,
      dispensedBy: row.dispensed_by || '',
    })),
  })
}))

moduleRouter.post('/dispenses', requirePermission('pharmacy.dispense'), wrap((req, res) => {
  const visitId = Number(req.body?.visitId)
  const medicineId = Number(req.body?.medicineId)
  const quantity = Number(req.body?.quantity)
  const note = optionalText(req.body?.note, 'note', 240)
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 10000) return fail(res, 400, 'Enter a valid quantity.')
  if (note.error) return fail(res, 400, note.error)
  const visit = db.prepare('SELECT id, patient_id FROM visits WHERE id = ?').get(visitId)
  if (!visit) return fail(res, 400, 'Choose a visit.')
  const now = new Date().toISOString()
  try {
    const id = transaction(() => {
      const medicine = db.prepare('SELECT id, quantity FROM medicines WHERE id = ?').get(medicineId)
      if (!medicine) {
        const error = new Error('Choose a medicine.')
        error.status = 400
        throw error
      }
      if (medicine.quantity < quantity) {
        const error = new Error('Not enough stock for that quantity.')
        error.status = 400
        throw error
      }
      db.prepare('UPDATE medicines SET quantity = quantity - ? WHERE id = ?').run(quantity, medicineId)
      const result = db.prepare(`
        INSERT INTO dispenses (visit_id, patient_id, medicine_id, quantity, note, dispensed_by, dispensed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(visitId, visit.patient_id, medicineId, quantity, note.value, req.user.id, now)
      return Number(result.lastInsertRowid)
    })
    res.status(201).json({ dispense: { id, visitId, quantity, dispensedAt: now } })
  } catch (err) {
    if (err.status === 400) return fail(res, 400, err.message)
    throw err
  }
}))

moduleRouter.get('/suppliers', requirePermission('inventory.read'), wrap((req, res) => {
  const rows = db.prepare('SELECT id, name, phone, notes FROM suppliers ORDER BY name COLLATE NOCASE LIMIT 200').all()
  res.json({ suppliers: rows })
}))

moduleRouter.post('/suppliers', requirePermission('inventory.write'), wrap((req, res) => {
  const name = requiredText(req.body?.name, 'supplier name', 120)
  const phone = optionalText(req.body?.phone, 'phone', 40)
  const notes = optionalText(req.body?.notes, 'notes', 240)
  if (name.error) return fail(res, 400, name.error)
  if (phone.error) return fail(res, 400, phone.error)
  if (notes.error) return fail(res, 400, notes.error)
  const result = db.prepare('INSERT INTO suppliers (name, phone, notes) VALUES (?, ?, ?)').run(name.value, phone.value, notes.value)
  res.status(201).json({ supplier: { id: Number(result.lastInsertRowid), name: name.value, phone: phone.value, notes: notes.value } })
}))

moduleRouter.get('/medicines', requirePermission('inventory.read'), wrap((req, res) => {
  const rows = db.prepare(`
    SELECT m.id, m.name, m.strength, m.unit, m.quantity, m.reorder_level, m.supplier_id, s.name AS supplier_name
    FROM medicines m
    LEFT JOIN suppliers s ON s.id = m.supplier_id
    ORDER BY m.name COLLATE NOCASE
    LIMIT 300
  `).all()
  res.json({
    medicines: rows.map((row) => ({
      id: row.id,
      name: row.name,
      strength: row.strength,
      unit: row.unit,
      quantity: row.quantity,
      reorderLevel: row.reorder_level,
      supplierId: row.supplier_id,
      supplierName: row.supplier_name || '',
      lowStock: row.quantity <= row.reorder_level,
    })),
  })
}))

moduleRouter.post('/medicines', requirePermission('inventory.write'), wrap((req, res) => {
  const name = requiredText(req.body?.name, 'medicine name', 120)
  const strength = optionalText(req.body?.strength, 'strength', 60)
  const unit = optionalText(req.body?.unit, 'unit', 30)
  const quantity = Number(req.body?.quantity ?? 0)
  const reorder = Number(req.body?.reorderLevel ?? 0)
  const supplierId = req.body?.supplierId ? Number(req.body.supplierId) : null
  if (name.error) return fail(res, 400, name.error)
  if (strength.error) return fail(res, 400, strength.error)
  if (unit.error) return fail(res, 400, unit.error)
  if (!Number.isInteger(quantity) || quantity < 0) return fail(res, 400, 'Enter a valid starting quantity.')
  if (!Number.isInteger(reorder) || reorder < 0) return fail(res, 400, 'Enter a valid reorder level.')
  if (supplierId && !db.prepare('SELECT id FROM suppliers WHERE id = ?').get(supplierId)) {
    return fail(res, 400, 'Choose a supplier or leave it blank.')
  }
  const result = db.prepare(`
    INSERT INTO medicines (name, strength, unit, quantity, reorder_level, supplier_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(name.value, strength.value, unit.value || 'unit', quantity, reorder, supplierId)
  res.status(201).json({ medicine: { id: Number(result.lastInsertRowid), name: name.value, quantity } })
}))

moduleRouter.post('/medicines/:id/receive', requirePermission('inventory.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const quantity = Number(req.body?.quantity)
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 100000) return fail(res, 400, 'Enter the quantity received.')
  const medicine = db.prepare('SELECT id, quantity FROM medicines WHERE id = ?').get(id)
  if (!medicine) return fail(res, 404, 'Medicine not found.')
  db.prepare('UPDATE medicines SET quantity = quantity + ? WHERE id = ?').run(quantity, id)
  res.json({ medicine: { id, quantity: medicine.quantity + quantity } })
}))

moduleRouter.get('/bills', requirePermission('billing.read'), wrap((req, res) => {
  const status = String(req.query.status ?? '').trim()
  if (status && !['unpaid', 'partial', 'paid'].includes(status)) return fail(res, 400, 'Choose a valid status.')
  const { page, size, offset, limit } = pageQuery(req)
  const rows = db.prepare(`
    SELECT b.id, b.visit_id, b.description, b.amount_cents, b.status, b.created_at,
           p.full_name, p.registration_number,
           COALESCE((SELECT SUM(amount_cents) FROM payments WHERE bill_id = b.id), 0) AS paid_cents
    FROM bills b
    JOIN patients p ON p.id = b.patient_id
    WHERE (? = '' OR b.status = ?)
    ORDER BY b.id DESC
    LIMIT ? OFFSET ?
  `).all(status, status, limit, offset)
  const mapped = rows.map((row) => ({
    id: row.id,
    visitId: row.visit_id,
    description: row.description,
    amountCents: row.amount_cents,
    paidCents: row.paid_cents,
    status: row.status,
    createdAt: row.created_at,
    patientName: row.full_name,
    registrationNumber: row.registration_number,
  }))
  res.json(pageResult(mapped, page, size))
}))

moduleRouter.post('/bills/:id/payments', requirePermission('billing.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const amount = moneyToCents(req.body?.amount, 'payment amount')
  const method = req.body?.method === 'Card' ? 'Card' : req.body?.method === 'Other' ? 'Other' : req.body?.method === 'Cash' ? 'Cash' : ''
  if (amount.error) return fail(res, 400, amount.error)
  if (!method) return fail(res, 400, 'Choose a payment method.')
  if (amount.value <= 0) return fail(res, 400, 'Enter a payment amount greater than zero.')
  const bill = db.prepare('SELECT id, visit_id, amount_cents, status FROM bills WHERE id = ?').get(id)
  if (!bill) return fail(res, 404, 'Bill not found.')
  if (bill.status === 'paid') return fail(res, 400, 'This bill is already paid.')
  const now = new Date().toISOString()
  const status = transaction(() => {
    db.prepare(`
      INSERT INTO payments (bill_id, amount_cents, method, note, recorded_by, paid_at)
      VALUES (?, ?, ?, '', ?, ?)
    `).run(id, amount.value, method, req.user.id, now)
    const paid = db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE bill_id = ?').get(id).total
    const next = paid <= 0 ? 'unpaid' : paid < bill.amount_cents ? 'partial' : 'paid'
    db.prepare('UPDATE bills SET status = ? WHERE id = ?').run(next, id)
    if (bill.visit_id) db.prepare('UPDATE visits SET payment_status = ? WHERE id = ?').run(next, bill.visit_id)
    return next
  })
  res.status(201).json({ bill: { id, status } })
}))

moduleRouter.get('/billing/report', requirePermission('billing.read'), wrap((req, res) => {
  const from = String(req.query.from ?? '')
  const to = String(req.query.to ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return fail(res, 400, 'Choose a start date and an end date.')
  }
  const fromIso = new Date(`${from}T00:00:00`).toISOString()
  const toIso = new Date(`${to}T23:59:59.999`).toISOString()
  const rows = db.prepare(`
    SELECT pay.paid_at, pay.amount_cents, pay.method, b.description, p.full_name, p.registration_number
    FROM payments pay
    JOIN bills b ON b.id = pay.bill_id
    JOIN patients p ON p.id = b.patient_id
    WHERE pay.paid_at >= ? AND pay.paid_at <= ?
    ORDER BY pay.paid_at
    LIMIT 500
  `).all(fromIso, toIso)
  res.json({
    payments: rows.map((row) => ({
      paidAt: row.paid_at,
      amountCents: row.amount_cents,
      method: row.method,
      description: row.description,
      patientName: row.full_name,
      registrationNumber: row.registration_number,
    })),
  })
}))

moduleRouter.get('/reception/collections', requirePermission('patients.read'), wrap((req, res) => {
  const from = String(req.query.from ?? '')
  const to = String(req.query.to ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return fail(res, 400, 'Choose a start date and an end date.')
  }
  const fromIso = new Date(`${from}T00:00:00`).toISOString()
  const toIso = new Date(`${to}T23:59:59.999`).toISOString()

  // Consultation payments
  const consultRows = db.prepare(`
    SELECT pay.paid_at, pay.amount_cents, pay.method, 'Consultation' AS source,
           p.full_name AS patient_name, p.registration_number,
           d.full_name AS doctor_name, dep.name AS department_name,
           v.id AS visit_id
    FROM payments pay
    JOIN bills b ON b.id = pay.bill_id
    JOIN patients p ON p.id = b.patient_id
    JOIN visits v ON v.id = b.visit_id
    JOIN doctors d ON d.id = v.doctor_id
    JOIN departments dep ON dep.id = v.department_id
    WHERE pay.paid_at >= ? AND pay.paid_at <= ?
  `).all(fromIso, toIso)

  // Lab payments
  const labRows = db.prepare(`
    SELECT lp.paid_at, lp.amount_cents, lp.method, 'Lab' AS source,
           p.full_name AS patient_name, p.registration_number,
           d.full_name AS doctor_name, '' AS department_name,
           lb.order_id AS visit_id
    FROM lab_payments lp
    JOIN lab_bills lb ON lb.id = lp.bill_id
    JOIN patients p ON p.id = lb.patient_id
    LEFT JOIN doctors d ON d.id = lb.doctor_id
    WHERE lp.paid_at >= ? AND lp.paid_at <= ?
  `).all(fromIso, toIso)

  // Pharmacy payments - if we have pharmacy bills, we'd add them here
  // For now, just combine consult and lab
  const allRows = [...consultRows, ...labRows].sort((a, b) => new Date(a.paid_at) - new Date(b.paid_at))

  // Group by date
  const byDate = {}
  for (const row of allRows) {
    const date = row.paid_at.split('T')[0]
    if (!byDate[date]) byDate[date] = { total: 0, byMethod: {}, bySource: {}, byDepartment: {}, count: 0 }
    byDate[date].total += row.amount_cents
    byDate[date].count += 1
    byDate[date].byMethod[row.method] = (byDate[date].byMethod[row.method] || 0) + row.amount_cents
    byDate[date].bySource[row.source] = (byDate[date].bySource[row.source] || 0) + row.amount_cents
    byDate[date].byDepartment[row.department_name || 'General'] = (byDate[date].byDepartment[row.department_name || 'General'] || 0) + row.amount_cents
  }

  // Calculate grand totals
  const grandTotal = { total: 0, byMethod: {}, bySource: {}, byDepartment: {}, count: 0 }
  for (const date of Object.keys(byDate)) {
    grandTotal.total += byDate[date].total
    grandTotal.count += byDate[date].count
    for (const [method, amt] of Object.entries(byDate[date].byMethod)) {
      grandTotal.byMethod[method] = (grandTotal.byMethod[method] || 0) + amt
    }
    for (const [source, amt] of Object.entries(byDate[date].bySource)) {
      grandTotal.bySource[source] = (grandTotal.bySource[source] || 0) + amt
    }
    for (const [dept, amt] of Object.entries(byDate[date].byDepartment)) {
      grandTotal.byDepartment[dept] = (grandTotal.byDepartment[dept] || 0) + amt
    }
  }

  res.json({
    from,
    to,
    daily: Object.entries(byDate).map(([date, data]) => ({
      date,
      total: data.total,
      count: data.count,
      byMethod: data.byMethod,
      bySource: data.bySource,
      byDepartment: data.byDepartment,
    })).sort((a, b) => a.date.localeCompare(b.date)),
    grandTotal,
    payments: allRows.map((row) => ({
      paidAt: row.paid_at,
      amountCents: row.amount_cents,
      method: row.method,
      source: row.source,
      patientName: row.patient_name,
      registrationNumber: row.registration_number,
      doctorName: row.doctor_name || '',
      departmentName: row.department_name || '',
    })),
  })
}))

moduleRouter.get('/ward-board', requirePermission('ward.read'), wrap((req, res) => {
  const wards = db.prepare('SELECT id, name FROM wards ORDER BY name COLLATE NOCASE').all()
  const beds = db.prepare(`
    SELECT b.id, b.ward_id, b.label, a.id AS assignment_id, a.patient_id, a.started_at,
           p.full_name, p.registration_number
    FROM beds b
    LEFT JOIN bed_assignments a ON a.bed_id = b.id AND a.ended_at IS NULL
    LEFT JOIN patients p ON p.id = a.patient_id
    ORDER BY b.ward_id, b.label
  `).all()
  const notes = db.prepare(`
    SELECT n.id, n.patient_id, n.note, n.recorded_at, p.full_name AS patient_name, u.full_name AS recorded_by
    FROM nursing_notes n
    JOIN patients p ON p.id = n.patient_id
    LEFT JOIN users u ON u.id = n.recorded_by
    ORDER BY n.id DESC
    LIMIT 30
  `).all()
  res.json({
    wards,
    beds: beds.map((bed) => ({
      id: bed.id,
      wardId: bed.ward_id,
      label: bed.label,
      assignmentId: bed.assignment_id,
      patientId: bed.patient_id,
      patientName: bed.full_name || '',
      registrationNumber: bed.registration_number || '',
      startedAt: bed.started_at,
    })),
    notes: notes.map((note) => ({
      id: note.id,
      patientId: note.patient_id,
      patientName: note.patient_name,
      note: note.note,
      recordedAt: note.recorded_at,
      recordedBy: note.recorded_by || '',
    })),
  })
}))

moduleRouter.post('/wards', requirePermission('hospital.write'), wrap((req, res) => {
  const name = requiredText(req.body?.name, 'ward name', 80)
  if (name.error) return fail(res, 400, name.error)
  if (db.prepare('SELECT id FROM wards WHERE lower(name) = lower(?)').get(name.value)) {
    return fail(res, 409, 'That ward already exists.')
  }
  const result = db.prepare('INSERT INTO wards (name) VALUES (?)').run(name.value)
  res.status(201).json({ ward: { id: Number(result.lastInsertRowid), name: name.value } })
}))

moduleRouter.post('/beds', requirePermission('hospital.write'), wrap((req, res) => {
  const wardId = Number(req.body?.wardId)
  const label = requiredText(req.body?.label, 'bed label', 40)
  if (label.error) return fail(res, 400, label.error)
  if (!db.prepare('SELECT id FROM wards WHERE id = ?').get(wardId)) return fail(res, 400, 'Choose a ward.')
  try {
    const result = db.prepare('INSERT INTO beds (ward_id, label) VALUES (?, ?)').run(wardId, label.value)
    res.status(201).json({ bed: { id: Number(result.lastInsertRowid), wardId, label: label.value } })
  } catch (err) {
    if (String(err.message || err).includes('UNIQUE')) return fail(res, 409, 'That bed already exists in this ward.')
    throw err
  }
}))

moduleRouter.post('/bed-assignments', requirePermission('ward.write'), wrap((req, res) => {
  const bedId = Number(req.body?.bedId)
  const patientId = Number(req.body?.patientId)
  if (!db.prepare('SELECT id FROM beds WHERE id = ?').get(bedId)) return fail(res, 400, 'Choose a bed.')
  if (!db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId)) return fail(res, 400, 'Choose a patient.')
  const open = db.prepare('SELECT id FROM bed_assignments WHERE bed_id = ? AND ended_at IS NULL').get(bedId)
  if (open) return fail(res, 400, 'That bed is already occupied.')
  const now = new Date().toISOString()
  const result = db.prepare(`
    INSERT INTO bed_assignments (bed_id, patient_id, started_at, notes) VALUES (?, ?, ?, '')
  `).run(bedId, patientId, now)
  res.status(201).json({ assignment: { id: Number(result.lastInsertRowid), bedId, patientId, startedAt: now } })
}))

moduleRouter.post('/bed-assignments/:id/release', requirePermission('ward.write'), wrap((req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT id, ended_at FROM bed_assignments WHERE id = ?').get(id)
  if (!current) return fail(res, 404, 'Assignment not found.')
  if (current.ended_at) return fail(res, 400, 'This bed is already free.')
  const now = new Date().toISOString()
  db.prepare('UPDATE bed_assignments SET ended_at = ? WHERE id = ?').run(now, id)
  res.json({ assignment: { id, endedAt: now } })
}))

moduleRouter.post('/nursing-notes', requirePermission('ward.write'), wrap((req, res) => {
  const patientId = Number(req.body?.patientId)
  const note = requiredText(req.body?.note, 'note', 2000)
  if (note.error) return fail(res, 400, note.error)
  if (!db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId)) return fail(res, 400, 'Choose a patient.')
  const assignment = db.prepare(`
    SELECT id FROM bed_assignments WHERE patient_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1
  `).get(patientId)
  const now = new Date().toISOString()
  const result = db.prepare(`
    INSERT INTO nursing_notes (patient_id, assignment_id, note, recorded_by, recorded_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(patientId, assignment?.id || null, note.value, req.user.id, now)
  res.status(201).json({ note: { id: Number(result.lastInsertRowid), patientId, note: note.value, recordedAt: now } })
}))
