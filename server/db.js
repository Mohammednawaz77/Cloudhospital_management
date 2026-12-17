import fs from 'fs'
import path from 'path'
import bcrypt from 'bcryptjs'
import { DatabaseSync } from 'node:sqlite'

const ROLE_NAMES = {
  super_admin: 'Super Admin',
  receptionist: 'Receptionist',
  doctor: 'Doctor',
  lab_technician: 'Lab Technician',
  lab_admin: 'Lab Admin',
  pharmacist: 'Pharmacist',
  inventory_manager: 'Inventory Manager',
  accountant: 'Accountant',
  ward_staff: 'Ward/Nursing Staff',
}

const PERMISSIONS = {
  'hospital.read': 'View hospital details',
  'hospital.write': 'Update hospital settings',
  'employees.read': 'View employees',
  'employees.write': 'Create and update employees',
  'departments.read': 'View departments',
  'departments.write': 'Manage departments',
  'doctors.read': 'View doctors',
  'doctors.write': 'Manage doctors',
  'patients.read': 'View patients',
  'patients.create': 'Register patients',
  'appointments.read': 'View appointments',
  'appointments.write': 'Manage appointments',
  'visits.read': 'View visits and print sheets',
  'lab.read': 'View lab orders',
  'lab.order': 'Create lab orders',
  'lab.collect': 'Record sample collection',
  'lab.result': 'Enter lab results',
  'lab.verify': 'Verify lab results',
  'lab.manage': 'Manage lab tests, categories, parameters',
  'lab.billing': 'Manage lab billing',
  'pharmacy.read': 'View the pharmacy queue',
  'pharmacy.dispense': 'Dispense medicines',
  'inventory.read': 'View inventory',
  'inventory.write': 'Manage inventory',
  'billing.read': 'View bills',
  'billing.write': 'Record payments',
  'ward.read': 'View wards and beds',
  'ward.write': 'Assign beds and record nursing notes',
}

const ROLE_PERMISSIONS = {
  super_admin: Object.keys(PERMISSIONS),
  receptionist: [
    'hospital.read', 'departments.read', 'doctors.read', 'patients.read', 'patients.create',
    'appointments.read', 'appointments.write', 'visits.read',
  ],
  doctor: [
    'hospital.read', 'departments.read', 'doctors.read', 'patients.read',
    'appointments.read', 'visits.read', 'lab.read', 'lab.order',
  ],
  lab_technician: ['hospital.read', 'lab.read', 'lab.collect', 'lab.result'],
  lab_admin: ['hospital.read', 'lab.read', 'lab.verify', 'lab.manage', 'lab.billing'],
  pharmacist: ['hospital.read', 'pharmacy.read', 'pharmacy.dispense', 'inventory.read'],
  inventory_manager: ['hospital.read', 'inventory.read', 'inventory.write'],
  accountant: ['hospital.read', 'billing.read', 'billing.write', 'patients.read'],
  ward_staff: ['hospital.read', 'ward.read', 'ward.write', 'patients.read', 'visits.read'],
}

function openDatabase() {
  const dbPath = path.resolve(process.env.DB_PATH || './data/cloudhospital.db')
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const database = new DatabaseSync(dbPath)
  database.exec('PRAGMA foreign_keys = ON')
  database.exec('PRAGMA journal_mode = WAL')
  database.exec('PRAGMA busy_timeout = 5000')
  return database
}

export const db = openDatabase()

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try { db.exec('ROLLBACK') } catch { /* already closed */ }
    throw err
  }
}

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hospital_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      currency_label TEXT NOT NULL DEFAULT '',
      registration_prefix TEXT NOT NULL DEFAULT 'REG',
      next_registration INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES roles(id),
      permission_id INTEGER NOT NULL REFERENCES permissions(id),
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY,
      user_id INTEGER UNIQUE REFERENCES users(id),
      department_id INTEGER NOT NULL REFERENCES departments(id),
      full_name TEXT NOT NULL,
      consultation_fee_cents INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY,
      registration_number TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      date_of_birth TEXT,
      age_years INTEGER,
      gender TEXT NOT NULL,
      mobile TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      doctor_id INTEGER NOT NULL REFERENCES doctors(id),
      department_id INTEGER NOT NULL REFERENCES departments(id),
      consultation_fee_cents INTEGER NOT NULL,
      payment_status TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT '',
      visit_at TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      doctor_id INTEGER NOT NULL REFERENCES doctors(id),
      appointment_at TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY,
      visit_id INTEGER UNIQUE REFERENCES visits(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      description TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY,
      bill_id INTEGER NOT NULL REFERENCES bills(id),
      amount_cents INTEGER NOT NULL,
      method TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id),
      paid_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_categories (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      display_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS lab_tests (
      id INTEGER PRIMARY KEY,
      category_id INTEGER NOT NULL REFERENCES lab_categories(id),
      name TEXT NOT NULL,
      short_name TEXT,
      is_panel INTEGER NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      price_cents INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS lab_parameters (
      id INTEGER PRIMARY KEY,
      test_id INTEGER NOT NULL REFERENCES lab_tests(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT '',
      reference_male TEXT,
      reference_female TEXT,
      reference_other TEXT,
      display_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      is_calculated INTEGER NOT NULL DEFAULT 0,
      calc_formula TEXT
    );

    CREATE TABLE IF NOT EXISTS lab_order_items (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
      test_id INTEGER NOT NULL REFERENCES lab_tests(id),
      parameter_id INTEGER REFERENCES lab_parameters(id),
      result_value TEXT,
      result_text TEXT
    );

    CREATE TABLE IF NOT EXISTS lab_orders (
      id INTEGER PRIMARY KEY,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      visit_id INTEGER REFERENCES visits(id),
      doctor_id INTEGER REFERENCES doctors(id),
      test_id INTEGER REFERENCES lab_tests(id),
      test_name TEXT NOT NULL,
      status TEXT NOT NULL,
      collected_at TEXT,
      collected_by INTEGER REFERENCES users(id),
      result_text TEXT NOT NULL DEFAULT '',
      result_entered_at TEXT,
      entered_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      verified_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_bills (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES lab_orders(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      doctor_id INTEGER REFERENCES doctors(id),
      total_cents INTEGER NOT NULL DEFAULT 0,
      paid_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'unpaid',
      created_at TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS lab_bill_items (
      id INTEGER PRIMARY KEY,
      bill_id INTEGER NOT NULL REFERENCES lab_bills(id) ON DELETE CASCADE,
      test_id INTEGER NOT NULL REFERENCES lab_tests(id),
      test_name TEXT NOT NULL,
      price_cents INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS lab_payments (
      id INTEGER PRIMARY KEY,
      bill_id INTEGER NOT NULL REFERENCES lab_bills(id),
      amount_cents INTEGER NOT NULL,
      method TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id),
      paid_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      strength TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'unit',
      quantity INTEGER NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL DEFAULT 0,
      supplier_id INTEGER REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS dispenses (
      id INTEGER PRIMARY KEY,
      visit_id INTEGER REFERENCES visits(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      quantity INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      dispensed_by INTEGER REFERENCES users(id),
      dispensed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wards (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS beds (
      id INTEGER PRIMARY KEY,
      ward_id INTEGER NOT NULL REFERENCES wards(id),
      label TEXT NOT NULL,
      UNIQUE (ward_id, label)
    );

    CREATE TABLE IF NOT EXISTS bed_assignments (
      id INTEGER PRIMARY KEY,
      bed_id INTEGER NOT NULL REFERENCES beds(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      started_at TEXT NOT NULL,
      ended_at TEXT,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS nursing_notes (
      id INTEGER PRIMARY KEY,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      assignment_id INTEGER REFERENCES bed_assignments(id),
      note TEXT NOT NULL,
      recorded_by INTEGER REFERENCES users(id),
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(full_name);
    CREATE INDEX IF NOT EXISTS idx_visits_patient ON visits(patient_id);
    CREATE INDEX IF NOT EXISTS idx_visits_doctor ON visits(doctor_id, visit_at);
    CREATE INDEX IF NOT EXISTS idx_appointments_when ON appointments(appointment_at);
    CREATE INDEX IF NOT EXISTS idx_appointments_doctor ON appointments(doctor_id, appointment_at);
    CREATE INDEX IF NOT EXISTS idx_bills_status ON bills(status, id);
    CREATE INDEX IF NOT EXISTS idx_lab_status ON lab_orders(status, id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_lab_categories_active ON lab_categories(active);
    CREATE INDEX IF NOT EXISTS idx_lab_tests_category ON lab_tests(category_id);
    CREATE INDEX IF NOT EXISTS idx_lab_tests_active ON lab_tests(active);
    CREATE INDEX IF NOT EXISTS idx_lab_parameters_test ON lab_parameters(test_id);
    CREATE INDEX IF NOT EXISTS idx_lab_order_items_order ON lab_order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_lab_bills_patient ON lab_bills(patient_id);
    CREATE INDEX IF NOT EXISTS idx_lab_bills_status ON lab_bills(status);
    CREATE INDEX IF NOT EXISTS idx_lab_bill_items_bill ON lab_bill_items(bill_id);
    CREATE INDEX IF NOT EXISTS idx_lab_payments_bill ON lab_payments(bill_id);
  `)
}

function seed() {
  const insertRole = db.prepare('INSERT OR IGNORE INTO roles (key, name) VALUES (?, ?)')
  for (const [key, name] of Object.entries(ROLE_NAMES)) insertRole.run(key, name)

  const insertPerm = db.prepare('INSERT OR IGNORE INTO permissions (key, description) VALUES (?, ?)')
  for (const [key, description] of Object.entries(PERMISSIONS)) insertPerm.run(key, description)

  const link = db.prepare(`
    INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id FROM roles r, permissions p WHERE r.key = ? AND p.key = ?
  `)
  for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
    for (const perm of perms) link.run(role, perm)
  }

  db.prepare('INSERT OR IGNORE INTO hospital_settings (id, name) VALUES (1, ?)').run('')

  seedLabData()

  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c
  if (userCount > 0) return

  const password = process.env.INITIAL_ADMIN_PASSWORD || 'Admin@12345'
  const role = db.prepare(`SELECT id FROM roles WHERE key = 'super_admin'`).get()
  db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role_id, active, created_at)
    VALUES ('admin', ?, 'Super Admin', ?, 1, ?)
  `).run(bcrypt.hashSync(password, 10), role.id, new Date().toISOString())

  const note = [
    'CloudHospital Super Admin',
    'Username: admin',
    `Password: ${password}`,
    'Change this password after the first sign-in.',
    'This file stays on this computer and is not part of the application code.',
  ].join('\n')
  const notePath = path.resolve(path.dirname(path.resolve(process.env.DB_PATH || './data/cloudhospital.db')), 'INITIAL_ADMIN.txt')
  fs.mkdirSync(path.dirname(notePath), { recursive: true })
  fs.writeFileSync(notePath, note, 'utf8')
  console.log('')
  console.log('Super Admin account created.')
  console.log('Username: admin')
  console.log(`Password: ${password}`)
  console.log('Change this password after you sign in.')
  console.log(`A copy is saved in ${notePath}`)
  console.log('')
}

function seedLabData() {
  const catCount = db.prepare('SELECT COUNT(*) AS c FROM lab_categories').get().c
  if (catCount > 0) return

  const insertCat = db.prepare('INSERT INTO lab_categories (name, display_order, active) VALUES (?, ?, 1)')
  const insertTest = db.prepare('INSERT INTO lab_tests (category_id, name, short_name, is_panel, display_order, active, price_cents) VALUES (?, ?, ?, ?, ?, 1, 0)')
  const insertParam = db.prepare('INSERT INTO lab_parameters (test_id, name, unit, reference_male, reference_female, reference_other, display_order, active, is_calculated, calc_formula) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')

  const hematologyCatId = insertCat.run('Hematology', 1).lastInsertRowid
  const serologyCatId = insertCat.run('Serology', 2).lastInsertRowid
  const biochemistryCatId = insertCat.run('Biochemistry', 3).lastInsertRowid

  // A) CBC (12 parameters)
  const cbcId = insertTest.run(hematologyCatId, 'Complete Blood Count (CBC)', 'CBC', 1, 1).lastInsertRowid
  const cbcParams = [
    ['Haemoglobin', 'g/dL', '13-17', '12-15', '12-17', 1, 0, ''],
    ['Total WBC Count', 'cells/cu mm', '4000-11000', '4000-11000', '4000-11000', 2, 0, ''],
    ['Neutrophils', '%', '40-75', '40-75', '40-75', 3, 0, ''],
    ['Lymphocytes', '%', '20-40', '20-40', '20-40', 4, 0, ''],
    ['Eosinophils', '%', '1-6', '1-6', '1-6', 5, 0, ''],
    ['Monocytes', '%', '2-10', '2-10', '2-10', 6, 0, ''],
    ['RBC Count', 'million/cu mm', '4.5-5.5', '3.8-4.8', '3.8-5.5', 7, 0, ''],
    ['Platelet Count', 'lakh/cu mm', '1.5-4.1', '1.5-4.1', '1.5-4.1', 8, 0, ''],
    ['PCV', '%', '40-52', '36-47', '36-52', 9, 0, ''],
    ['MCV', 'fL', '75-95', '75-95', '75-95', 10, 0, ''],
    ['MCH', 'pg', '26-32', '26-32', '26-32', 11, 0, ''],
    ['MCHC', '%', '31-35', '31-35', '31-35', 12, 0, ''],
  ]
  for (const [name, unit, refM, refF, refO, order, calc, formula] of cbcParams) {
    insertParam.run(cbcId, name, unit, refM, refF, refO, order, calc, formula)
  }

  // B) Widal (4 parameters - text values)
  const widalId = insertTest.run(serologyCatId, 'Widal Test', 'Widal', 1, 1).lastInsertRowid
  const widalParams = [
    ['S. Typhi O', '', '', '', '', 1, 0, ''],
    ['S. Typhi H', '', '', '', '', 2, 0, ''],
    ['S. Paratyphi AH', '', '', '', '', 3, 0, ''],
    ['S. Paratyphi BH', '', '', '', '', 4, 0, ''],
  ]
  for (const [name, unit, refM, refF, refO, order, calc, formula] of widalParams) {
    insertParam.run(widalId, name, unit, refM, refF, refO, order, calc, formula)
  }

  // C) Lipid Profile (8 parameters with auto-calculation)
  const lipidId = insertTest.run(biochemistryCatId, 'Lipid Profile', 'Lipid', 1, 1).lastInsertRowid
  const lipidParams = [
    ['Total Cholesterol', 'mg/dL', '<200', '<200', '<200', 1, 0, ''],
    ['Triglycerides', 'mg/dL', '<150', '<150', '<150', 2, 0, ''],
    ['HDL Cholesterol', 'mg/dL', '>40', '>50', '>40', 3, 0, ''],
    ['LDL Cholesterol', 'mg/dL', '<100', '<100', '<100', 4, 1, 'total_cholesterol - hdl - (triglycerides/5)'],
    ['VLDL Cholesterol', 'mg/dL', '5-40', '5-40', '5-40', 5, 1, 'triglycerides/5'],
    ['Non-HDL Cholesterol', 'mg/dL', '<130', '<130', '<130', 6, 1, 'total_cholesterol - hdl'],
    ['TC/HDL Ratio', '', '<5', '<5', '<5', 7, 1, 'total_cholesterol/hdl'],
    ['LDL/HDL Ratio', '', '<3.5', '<3.5', '<3.5', 8, 1, 'ldl/hdl'],
  ]
  for (const [name, unit, refM, refF, refO, order, calc, formula] of lipidParams) {
    insertParam.run(lipidId, name, unit, refM, refF, refO, order, calc, formula)
  }

  // Add a few more common tests with minimal parameters
  const urineId = insertTest.run(hematologyCatId, 'Urine Routine & Microscopy', 'Urine R/M', 1, 2).lastInsertRowid
  insertParam.run(urineId, 'Color', '', '', '', '', 1, 0, '')
  insertParam.run(urineId, 'Appearance', '', '', '', '', 2, 0, '')
  insertParam.run(urineId, 'pH', '', '', '', '', 3, 0, '')
  insertParam.run(urineId, 'Specific Gravity', '', '', '', '', 4, 0, '')
  insertParam.run(urineId, 'Protein', '', '', '', '', 5, 0, '')
  insertParam.run(urineId, 'Glucose', '', '', '', '', 6, 0, '')
  insertParam.run(urineId, 'Ketones', '', '', '', '', 7, 0, '')
  insertParam.run(urineId, 'RBC', '', '', '', '', 8, 0, '')
  insertParam.run(urineId, 'WBC', '', '', '', '', 9, 0, '')
  insertParam.run(urineId, 'Epithelial Cells', '', '', '', '', 10, 0, '')

  const lftId = insertTest.run(biochemistryCatId, 'Liver Function Test (LFT)', 'LFT', 1, 2).lastInsertRowid
  insertParam.run(lftId, 'Total Bilirubin', 'mg/dL', '0.3-1.2', '0.3-1.2', '0.3-1.2', 1, 0, '')
  insertParam.run(lftId, 'Direct Bilirubin', 'mg/dL', '<0.3', '<0.3', '<0.3', 2, 0, '')
  insertParam.run(lftId, 'Indirect Bilirubin', 'mg/dL', '', '', '', 3, 1, 'total_bilirubin - direct_bilirubin')
  insertParam.run(lftId, 'AST (SGOT)', 'U/L', '10-40', '10-40', '10-40', 4, 0, '')
  insertParam.run(lftId, 'ALT (SGPT)', 'U/L', '10-40', '10-40', '10-40', 5, 0, '')
  insertParam.run(lftId, 'ALP', 'U/L', '40-130', '40-130', '40-130', 6, 0, '')
  insertParam.run(lftId, 'Total Protein', 'g/dL', '6.0-8.3', '6.0-8.3', '6.0-8.3', 7, 0, '')
  insertParam.run(lftId, 'Albumin', 'g/dL', '3.5-5.0', '3.5-5.0', '3.5-5.0', 8, 0, '')
  insertParam.run(lftId, 'Globulin', 'g/dL', '', '', '', 9, 1, 'total_protein - albumin')
  insertParam.run(lftId, 'A/G Ratio', '', '', '', '', 10, 1, 'albumin/globulin')

  const kftId = insertTest.run(biochemistryCatId, 'Kidney Function Test (KFT)', 'KFT', 1, 3).lastInsertRowid
  insertParam.run(kftId, 'Urea', 'mg/dL', '15-45', '15-45', '15-45', 1, 0, '')
  insertParam.run(kftId, 'Creatinine', 'mg/dL', '0.7-1.3', '0.6-1.1', '0.6-1.3', 2, 0, '')
  insertParam.run(kftId, 'Uric Acid', 'mg/dL', '3.5-7.2', '2.6-6.0', '2.6-7.2', 3, 0, '')
  insertParam.run(kftId, 'Sodium', 'mmol/L', '135-145', '135-145', '135-145', 4, 0, '')
  insertParam.run(kftId, 'Potassium', 'mmol/L', '3.5-5.0', '3.5-5.0', '3.5-5.0', 5, 0, '')
  insertParam.run(kftId, 'Chloride', 'mmol/L', '98-107', '98-107', '98-107', 6, 0, '')

  const bloodSugarId = insertTest.run(biochemistryCatId, 'Blood Sugar (Fasting/PP)', 'BS', 1, 4).lastInsertRowid
  insertParam.run(bloodSugarId, 'Fasting', 'mg/dL', '70-100', '70-100', '70-100', 1, 0, '')
  insertParam.run(bloodSugarId, 'Post Prandial', 'mg/dL', '<140', '<140', '<140', 2, 0, '')
  insertParam.run(bloodSugarId, 'Random', 'mg/dL', '<200', '<200', '<200', 3, 0, '')

  const hba1cId = insertTest.run(biochemistryCatId, 'HbA1c', 'HbA1c', 0, 5).lastInsertRowid
  insertParam.run(hba1cId, 'HbA1c', '%', '<5.7', '<5.7', '<5.7', 1, 0, '')
}

let permissionCache = null

export function permissionsForRole(roleKey) {
  if (!permissionCache) {
    permissionCache = new Map()
    const rows = db.prepare(`
      SELECT r.key AS role, p.key AS permission
      FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id
      JOIN permissions p ON p.id = rp.permission_id
    `).all()
    for (const row of rows) {
      if (!permissionCache.has(row.role)) permissionCache.set(row.role, new Set())
      permissionCache.get(row.role).add(row.permission)
    }
  }
  return permissionCache.get(roleKey) || new Set()
}

export function loadUser(userId) {
  const user = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.active, r.key AS role, r.name AS role_name, d.id AS doctor_id
    FROM users u
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN doctors d ON d.user_id = u.id
    WHERE u.id = ?
  `).get(userId)
  if (!user || !user.active) return null
  user.permissions = permissionsForRole(user.role)
  return user
}

migrate()
seed()
db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(new Date().toISOString())
