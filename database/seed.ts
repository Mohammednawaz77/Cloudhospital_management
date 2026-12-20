import '../backend/node_modules/dotenv/config';
import * as argon2 from '../backend/node_modules/argon2';
import { PrismaClient } from '../backend/node_modules/.prisma/client';

const prisma = new PrismaClient();

const PERMISSIONS: Array<{ code: string; module: string; description: string }> = [
  // Dashboard
  { code: 'dashboard:read', module: 'dashboard', description: 'View live hospital dashboard' },
  // Patients
  { code: 'patients:read', module: 'patients', description: 'View patient records and history' },
  { code: 'patients:write', module: 'patients', description: 'Register and update patients' },
  // Appointments & Reception
  { code: 'appointments:read', module: 'appointments', description: 'View appointments' },
  { code: 'appointments:write', module: 'appointments', description: 'Book, reschedule, and cancel appointments' },
  { code: 'reception:manage', module: 'reception', description: 'Check-in patients and manage OPD queue' },
  // OPD & Doctors
  { code: 'opd:read', module: 'opd', description: 'View OPD consultations and prescriptions' },
  { code: 'opd:write', module: 'opd', description: 'Create consultations, diagnoses, and prescriptions' },
  { code: 'doctors:read', module: 'doctors', description: 'View doctor profiles and schedules' },
  { code: 'doctors:manage', module: 'doctors', description: 'Manage doctor profiles and schedules' },
  // IPD & Wards
  { code: 'ipd:read', module: 'ipd', description: 'View admissions, wards, and bed status' },
  { code: 'ipd:write', module: 'ipd', description: 'Admit, transfer, record rounds/notes, and discharge' },
  // Laboratory
  { code: 'lab:catalog_read', module: 'laboratory', description: 'View lab test catalog' },
  { code: 'lab:catalog_write', module: 'laboratory', description: 'Create and edit lab tests and parameters' },
  { code: 'lab:order_create', module: 'laboratory', description: 'Create laboratory orders' },
  { code: 'lab:sample_manage', module: 'laboratory', description: 'Collect and process lab samples' },
  { code: 'lab:result_enter', module: 'laboratory', description: 'Enter draft laboratory results' },
  { code: 'lab:result_verify', module: 'laboratory', description: 'Verify and finalize laboratory reports' },
  // Pharmacy & Inventory
  { code: 'pharmacy:read', module: 'pharmacy', description: 'View medicine catalog and pharmacy sales' },
  { code: 'pharmacy:sell', module: 'pharmacy', description: 'Create pharmacy sales and process returns' },
  { code: 'inventory:read', module: 'inventory', description: 'View stock batches and ledger movements' },
  { code: 'inventory:write', module: 'inventory', description: 'Receive purchases and adjust stock' },
  { code: 'suppliers:manage', module: 'suppliers', description: 'Manage suppliers and purchase orders' },
  // Billing & Accounts
  { code: 'billing:read', module: 'billing', description: 'View invoices and payments' },
  { code: 'billing:write', module: 'billing', description: 'Create invoices and record payments' },
  { code: 'billing:refund', module: 'billing', description: 'Approve refunds and billing adjustments' },
  { code: 'accounts:manage', module: 'accounts', description: 'Manage expenses and financial accounts' },
  // Reports
  { code: 'reports:read', module: 'reports', description: 'View and export operational/financial reports' },
  // Administration
  { code: 'staff:manage', module: 'staff', description: 'Manage hospital staff directory' },
  { code: 'users:manage', module: 'users', description: 'Manage user accounts and role assignments' },
  { code: 'audit:read', module: 'audit', description: 'View system audit logs' },
  { code: 'settings:manage', module: 'settings', description: 'Update hospital and system settings' },
];

const ROLE_DEFINITIONS: Record<string, { name: string; description: string; permissions: string[] }> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Full system access across all hospital modules and administration. Laboratory access is limited to catalogue pricing and reporting (no order/result operations).',
    permissions: PERMISSIONS.map((p) => p.code).filter(
      (code) => !['lab:order_create', 'lab:sample_manage', 'lab:result_enter', 'lab:result_verify'].includes(code),
    ),
  },
  HOSPITAL_MANAGER: {
    name: 'Hospital Manager',
    description: 'Operational oversight, reports, staff, and settings.',
    permissions: [
      'dashboard:read', 'patients:read', 'appointments:read', 'opd:read', 'doctors:read',
      'doctors:manage', 'ipd:read', 'lab:catalog_read', 'pharmacy:read', 'inventory:read',
      'suppliers:manage', 'billing:read', 'billing:refund', 'accounts:manage', 'reports:read',
      'staff:manage', 'audit:read', 'settings:manage',
    ],
  },
  RECEPTIONIST: {
    name: 'Receptionist',
    description: 'Patient registration, appointments, check-in, and basic OPD billing.',
    permissions: [
      'dashboard:read', 'patients:read', 'patients:write', 'appointments:read',
      'appointments:write', 'reception:manage', 'doctors:read', 'ipd:read',
      'ipd:write', 'billing:read', 'billing:write',
    ],
  },
  DOCTOR: {
    name: 'Doctor',
    description: 'OPD consultations, prescriptions, IPD rounds, and lab test requests.',
    permissions: [
      'dashboard:read', 'patients:read', 'appointments:read', 'opd:read', 'opd:write',
      'doctors:read', 'ipd:read', 'ipd:write', 'lab:catalog_read', 'lab:order_create',
      'pharmacy:read',
    ],
  },
  LAB_TECHNICIAN: {
    name: 'Lab Technician',
    description: 'Sample collection, processing, and draft result entry.',
    permissions: [
      'dashboard:read', 'patients:read', 'lab:catalog_read', 'lab:sample_manage',
      'lab:result_enter',
    ],
  },
  LAB_ADMIN: {
    name: 'Lab Admin',
    description: 'Lab catalog management, result verification, and lab reporting.',
    permissions: [
      'dashboard:read', 'patients:read', 'lab:catalog_read', 'lab:catalog_write',
      'lab:order_create', 'lab:sample_manage', 'lab:result_enter', 'lab:result_verify',
      'billing:read', 'billing:write', 'billing:refund',
      'reports:read',
    ],
  },
  PHARMACIST: {
    name: 'Pharmacist',
    description: 'Medicine dispensing, walk-in/prescription sales, returns, and pharmacy invoices.',
    permissions: [
      'dashboard:read', 'patients:read', 'opd:read', 'pharmacy:read', 'pharmacy:sell',
      'inventory:read', 'inventory:write', 'billing:read', 'billing:write',
    ],
  },
  INVENTORY_MANAGER: {
    name: 'Inventory Manager',
    description: 'Suppliers, purchase orders, batch/expiry tracking, and stock ledger.',
    permissions: [
      'dashboard:read', 'pharmacy:read', 'inventory:read', 'inventory:write',
      'suppliers:manage', 'reports:read',
    ],
  },
  ACCOUNTANT: {
    name: 'Accountant',
    description: 'Central billing, payments, refunds, expenses, and financial reports.',
    permissions: [
      'dashboard:read', 'patients:read', 'billing:read', 'billing:write',
      'billing:refund', 'accounts:manage', 'reports:read',
    ],
  },
  WARD_NURSE: {
    name: 'Ward/Nursing Staff',
    description: 'Ward bed monitoring, patient vitals, nursing notes, and medication administration.',
    permissions: [
      'dashboard:read', 'patients:read', 'ipd:read', 'ipd:write', 'pharmacy:read',
    ],
  },
};

async function main() {
  const devPassword = process.env.SEED_DEV_PASSWORD;
  if (!devPassword) {
    throw new Error('SEED_DEV_PASSWORD must be set in environment to run seed.');
  }

  console.log('Seeding CloudHospital permissions and roles...');

  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: perm,
    });
  }

  const allPerms = await prisma.permission.findMany();
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  for (const [roleCode, def] of Object.entries(ROLE_DEFINITIONS)) {
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { name: def.name, description: def.description },
      create: { code: roleCode, name: def.name, description: def.description, isSystem: true },
    });

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const rolePermData = def.permissions
      .map((code) => permByCode.get(code))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({ roleId: role.id, permissionId }));

    if (rolePermData.length > 0) {
      await prisma.rolePermission.createMany({ data: rolePermData });
    }
  }

  console.log('Seeding hospital settings and departments...');

  const existingHospital = await prisma.hospitalSetting.findFirst();
  if (!existingHospital) {
    await prisma.hospitalSetting.create({
      data: {
        hospitalName: 'CloudHospital Care Center',
        tagline: 'Compassionate Care, Modern Clinical Precision',
        registrationNumber: 'REG-CH-2026-001',
        addressLine1: '100 Health Avenue, Medical District',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'India',
        phone: '+91-80-4000-1000',
        email: 'admin@cloudhospital.local',
        currencyCode: 'INR',
        currencySymbol: '₹',
        timezone: 'Asia/Kolkata',
      },
    });
  }

  const departments = [
    { code: 'GEN_MED', name: 'General Medicine', description: 'Outpatient & Inpatient General Medicine' },
    { code: 'PEDIATRICS', name: 'Pediatrics', description: 'Child & Adolescent Care' },
    { code: 'ENT', name: 'ENT', description: 'Ear, Nose & Throat' },
    { code: 'LAB', name: 'Pathology & Diagnostics', description: 'Clinical Laboratory Services' },
    { code: 'PHARMACY', name: 'Pharmacy', description: 'Dispensary & Medical Store' },
    { code: 'ADMIN', name: 'Administration', description: 'Hospital Administration & Reception' },
  ];

  for (const dept of departments) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: { name: dept.name, description: dept.description },
      create: dept,
    });
  }

  const paymentMethods = [
    { code: 'CASH', name: 'Cash' },
    { code: 'UPI', name: 'UPI' },
    { code: 'CARD', name: 'Debit / Credit Card' },
    { code: 'BANK_TRANSFER', name: 'Bank Transfer (NEFT/IMPS)' },
  ];

  for (const pm of paymentMethods) {
    await prisma.paymentMethod.upsert({
      where: { code: pm.code },
      update: { name: pm.name },
      create: pm,
    });
  }

  console.log('Seeding 10 development user accounts...');
  const passwordHash = await argon2.hash(devPassword, { type: argon2.argon2id });

  const testUsers = [
    { username: 'admin01', fullName: 'Aarav Mehta', email: 'admin01@cloudhospital.local', roleCode: 'SUPER_ADMIN' },
    { username: 'reception01', fullName: 'Priya Nair', email: 'reception01@cloudhospital.local', roleCode: 'RECEPTIONIST' },
    { username: 'reception02', fullName: 'Rohan Sharma', email: 'reception02@cloudhospital.local', roleCode: 'RECEPTIONIST' },
    { username: 'doctor01', fullName: 'Dr. Ananya Rao', email: 'doctor01@cloudhospital.local', roleCode: 'DOCTOR' },
    { username: 'doctor02', fullName: 'Dr. Vikram Patel', email: 'doctor02@cloudhospital.local', roleCode: 'DOCTOR' },
    { username: 'lab01', fullName: 'Kavita Iyer', email: 'lab01@cloudhospital.local', roleCode: 'LAB_TECHNICIAN' },
    { username: 'labadmin01', fullName: 'Dr. Suresh Kulkarni', email: 'labadmin01@cloudhospital.local', roleCode: 'LAB_ADMIN' },
    { username: 'pharmacy01', fullName: 'Deepak Verma', email: 'pharmacy01@cloudhospital.local', roleCode: 'PHARMACIST' },
    { username: 'inventory01', fullName: 'Neha Joshi', email: 'inventory01@cloudhospital.local', roleCode: 'INVENTORY_MANAGER' },
    { username: 'accountant01', fullName: 'Manoj Gupta', email: 'accountant01@cloudhospital.local', roleCode: 'ACCOUNTANT' },
    { username: 'nurse01', fullName: 'Sunita Deshmukh', email: 'nurse01@cloudhospital.local', roleCode: 'WARD_NURSE' },
  ];

  for (const u of testUsers) {
    const user = await prisma.user.upsert({
      where: { username: u.username },
      update: {
        fullName: u.fullName,
        email: u.email,
        isActive: true,
        // Fresh start on every redeploy: reset to the dev password, clear any
        // lockout / failed attempts, and force a password rotation on next login.
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
      create: {
        username: u.username,
        fullName: u.fullName,
        email: u.email,
        passwordHash,
        isActive: true,
        // Phase 3: seeded dev credentials must be rotated on first login.
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    const role = await prisma.role.findUniqueOrThrow({ where: { code: u.roleCode } });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: role.id } },
      update: {},
      create: { userId: user.id, roleId: role.id },
    });
  }

  console.log('Seeding doctors, wards/beds, lab catalog, and pharmacy stock...');

  const genMedDept = await prisma.department.findUniqueOrThrow({ where: { code: 'GEN_MED' } });
  const pedDept = await prisma.department.findUniqueOrThrow({ where: { code: 'PEDIATRICS' } });
  const docUser1 = await prisma.user.findUniqueOrThrow({ where: { username: 'doctor01' } });
  const docUser2 = await prisma.user.findUniqueOrThrow({ where: { username: 'doctor02' } });
  const adminUser = await prisma.user.findUniqueOrThrow({ where: { username: 'admin01' } });

  const staff1 = await prisma.staff.upsert({
    where: { employeeCode: 'EMP-DOC-01' },
    update: {},
    create: {
      employeeCode: 'EMP-DOC-01',
      userId: docUser1.id,
      departmentId: genMedDept.id,
      firstName: 'Ananya',
      lastName: 'Rao',
      jobTitle: 'Senior Consultant Physician',
      phone: '+91-98450-11001',
      email: 'doctor01@cloudhospital.local',
    },
  });

  await prisma.doctor.upsert({
    where: { registrationNumber: 'KMC-2018-44102' },
    update: {},
    create: {
      staffId: staff1.id,
      departmentId: genMedDept.id,
      registrationNumber: 'KMC-2018-44102',
      specialization: 'General Medicine',
      qualification: 'MBBS, MD (Internal Medicine)',
      consultationFee: 500,
    },
  });

  const staff2 = await prisma.staff.upsert({
    where: { employeeCode: 'EMP-DOC-02' },
    update: {},
    create: {
      employeeCode: 'EMP-DOC-02',
      userId: docUser2.id,
      departmentId: pedDept.id,
      firstName: 'Vikram',
      lastName: 'Patel',
      jobTitle: 'Consultant Pediatrician',
      phone: '+91-98450-11002',
      email: 'doctor02@cloudhospital.local',
    },
  });

  await prisma.doctor.upsert({
    where: { registrationNumber: 'KMC-2019-55821' },
    update: {},
    create: {
      staffId: staff2.id,
      departmentId: pedDept.id,
      registrationNumber: 'KMC-2019-55821',
      specialization: 'Pediatrics',
      qualification: 'MBBS, MD (Pediatrics)',
      consultationFee: 600,
    },
  });

  const wardsData = [
    { code: 'WARD-GEN', name: 'General Ward A', wardType: 'GENERAL', dailyRate: 1200, beds: ['A-101', 'A-102', 'A-103', 'A-104'] },
    { code: 'WARD-PVT', name: 'Private Ward B', wardType: 'PRIVATE', dailyRate: 3000, beds: ['B-201', 'B-202', 'B-203', 'B-204'] },
    { code: 'WARD-ICU', name: 'Intensive Care Unit', wardType: 'ICU', dailyRate: 6500, beds: ['ICU-1', 'ICU-2'] },
  ];

  for (const w of wardsData) {
    const ward = await prisma.ward.upsert({
      where: { code: w.code },
      update: {},
      create: { code: w.code, name: w.name, wardType: w.wardType, dailyRate: w.dailyRate },
    });
    for (const bedNum of w.beds) {
      await prisma.bed.upsert({
        where: { wardId_bedNumber: { wardId: ward.id, bedNumber: bedNum } },
        update: {},
        create: { wardId: ward.id, bedNumber: bedNum, status: 'AVAILABLE' },
      });
    }
  }

  console.log('Seeding lab categories and test catalogue...');

  const LAB_CATALOGUE = [
    {
      category: 'Lipid Profile',
      tests: [
        { code: 'CHOL', test_name: 'Total Cholesterol', normal_reference_range: '< 200 Desirable', unit: 'mg/dL', price: 0 },
        { code: 'TG', test_name: 'Triglycerides', normal_reference_range: '< 150', unit: 'mg/dL', price: 0 },
        { code: 'HDL', test_name: 'High Density Lipoprotein', normal_reference_range: 'M >40 | F >50', unit: 'mg/dL', price: 0 },
        { code: 'LDL', test_name: 'Low Density Lipoprotein', normal_reference_range: '< 100 Optimal', unit: 'mg/dL', price: 0 },
        { code: 'VLDL', test_name: 'Very Low Density Lipoprotein', normal_reference_range: '5 - 40', unit: 'mg/dL', price: 0 },
        { code: 'TC/HDL', test_name: 'Total Chol / HDL Ratio', normal_reference_range: '< 4.5', unit: 'Ratio', price: 0 },
      ],
    },
    {
      category: 'Liver Function Test (LFT)',
      tests: [
        { code: 'BIL-T', test_name: 'Bilirubin Total', normal_reference_range: '0.2 - 1.2', unit: 'mg/dL', price: 0 },
        { code: 'BIL-D', test_name: 'Bilirubin Direct', normal_reference_range: '0.0 - 0.3', unit: 'mg/dL', price: 0 },
        { code: 'BIL-I', test_name: 'Bilirubin Indirect', normal_reference_range: '0.1 - 0.9', unit: 'mg/dL', price: 0 },
        { code: 'SGOT', test_name: 'SGOT / AST', normal_reference_range: '5 - 40', unit: 'U/L', price: 0 },
        { code: 'SGPT', test_name: 'SGPT / ALT', normal_reference_range: '5 - 40', unit: 'U/L', price: 0 },
        { code: 'ALP', test_name: 'Alkaline Phosphatase', normal_reference_range: '44 - 147', unit: 'U/L', price: 0 },
        { code: 'GGT', test_name: 'Gamma Glutamyl Transferase', normal_reference_range: 'M: 9-48 | F: 7-32', unit: 'U/L', price: 0 },
        { code: 'TP', test_name: 'Total Protein', normal_reference_range: '6.0 - 8.3', unit: 'g/dL', price: 0 },
        { code: 'ALB', test_name: 'Albumin', normal_reference_range: '3.5 - 5.0', unit: 'g/dL', price: 0 },
        { code: 'GLO', test_name: 'Globulin', normal_reference_range: '2.0 - 3.5', unit: 'g/dL', price: 0 },
        { code: 'A/G', test_name: 'Albumin / Globulin Ratio', normal_reference_range: '1.0 - 2.0', unit: 'Ratio', price: 0 },
      ],
    },
    {
      category: 'Kidney Function Test (KFT)',
      tests: [
        { code: 'UREA', test_name: 'Blood Urea', normal_reference_range: '15 - 40', unit: 'mg/dL', price: 0 },
        { code: 'BUN', test_name: 'Blood Urea Nitrogen', normal_reference_range: '7 - 20', unit: 'mg/dL', price: 0 },
        { code: 'CREAT', test_name: 'Serum Creatinine', normal_reference_range: 'M: 0.7-1.3 | F: 0.6-1.1', unit: 'mg/dL', price: 0 },
        { code: 'URIC', test_name: 'Uric Acid', normal_reference_range: 'M: 3.5-7.2 | F: 2.6-6.0', unit: 'mg/dL', price: 0 },
        { code: 'eGFR', test_name: 'Estimated GFR', normal_reference_range: '> 90 Normal', unit: 'mL/min', price: 0 },
      ],
    },
    {
      category: 'Sugar Profile',
      tests: [
        { code: 'FBS', test_name: 'Fasting Blood Sugar', normal_reference_range: '70 - 100', unit: 'mg/dL', price: 0 },
        { code: 'FUS', test_name: 'Fasting Urine Sugar', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'RBS', test_name: 'Random Blood Sugar', normal_reference_range: '70 - 140', unit: 'mg/dL', price: 0 },
        { code: 'PPBS', test_name: 'Post Prandial Blood Sugar', normal_reference_range: '70 - 140', unit: 'mg/dL', price: 0 },
        { code: 'PPUS', test_name: 'Post Prandial Urine Sugar', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'HBA1C', test_name: 'Glycated Haemoglobin', normal_reference_range: '4.0 - 5.6', unit: '%', price: 0 },
        { code: 'GTT', test_name: 'Glucose Tolerance Test', normal_reference_range: '< 140 (2hr)', unit: 'mg/dL', price: 0 },
      ],
    },
    {
      category: 'Electrolyte + Minerals',
      tests: [
        { code: 'Na+', test_name: 'Sodium', normal_reference_range: '135 - 145', unit: 'mEq/L', price: 0 },
        { code: 'K+', test_name: 'Potassium', normal_reference_range: '3.5 - 5.5', unit: 'mEq/L', price: 0 },
        { code: 'Cl-', test_name: 'Chloride', normal_reference_range: '98 - 106', unit: 'mEq/L', price: 0 },
        { code: 'HCO3', test_name: 'Bicarbonate', normal_reference_range: '22 - 28', unit: 'mEq/L', price: 0 },
        { code: 'CAL', test_name: 'Calcium Total', normal_reference_range: '8.5 - 10.5', unit: 'mg/dL', price: 0 },
        { code: 'PHOS', test_name: 'Phosphorus', normal_reference_range: '2.5 - 4.5', unit: 'mg/dL', price: 0 },
        { code: 'MAG', test_name: 'Magnesium', normal_reference_range: '1.7 - 2.2', unit: 'mg/dL', price: 0 },
        { code: 'ICAL', test_name: 'Ionised Calcium', normal_reference_range: '4.6 - 5.3', unit: 'mg/dL', price: 0 },
      ],
    },
    {
      category: 'CBC - Complete Blood Count - Part 1',
      tests: [
        { code: 'HB', test_name: 'Haemoglobin', normal_reference_range: 'M: 13-17 | F: 12-15.5', unit: 'g/dL', price: 0 },
        { code: 'RBC', test_name: 'Red Blood Cell Count', normal_reference_range: 'M: 4.5-5.5 | F: 3.8-4.8', unit: 'mill/uL', price: 0 },
        { code: 'WBC / TLC', test_name: 'Total Leucocyte Count', normal_reference_range: '4.0 - 11.0', unit: 'thou/uL', price: 0 },
        { code: 'PLT', test_name: 'Platelet Count', normal_reference_range: '1.5 - 4.5 Lakh', unit: '/uL', price: 0 },
        { code: 'PCV / HCT', test_name: 'Packed Cell Volume', normal_reference_range: 'M: 40-50 | F: 36-46', unit: '%', price: 0 },
        { code: 'MCV', test_name: 'Mean Corpuscular Volume', normal_reference_range: '80 - 100', unit: 'fL', price: 0 },
        { code: 'MCH', test_name: 'Mean Corpuscular Hb', normal_reference_range: '27 - 32', unit: 'pg', price: 0 },
        { code: 'MCHC', test_name: 'Mean Corpuscular Hb Conc.', normal_reference_range: '32 - 36', unit: 'g/dL', price: 0 },
        { code: 'RDW-CV', test_name: 'Red Cell Distribution Width', normal_reference_range: '11.5 - 14.5', unit: '%', price: 0 },
        { code: 'RDW-SD', test_name: 'RDW - Standard Deviation', normal_reference_range: '39 - 46', unit: 'fL', price: 0 },
        { code: 'MPV', test_name: 'Mean Platelet Volume', normal_reference_range: '7.5 - 11.5', unit: 'fL', price: 0 },
        { code: 'PDW', test_name: 'Platelet Distribution Width', normal_reference_range: '9.0 - 17.0', unit: 'fL', price: 0 },
        { code: 'PCT', test_name: 'Plateletcrit', normal_reference_range: '0.15 - 0.35', unit: '%', price: 0 },
        { code: 'ESR', test_name: 'Erythrocyte Sedimentation Rate', normal_reference_range: 'M: 0-15 | F: 0-20', unit: 'mm/hr', price: 0 },
      ],
    },
    {
      category: 'CBC - Differential Count',
      tests: [
        { code: 'NEUT %', test_name: 'Neutrophils %', normal_reference_range: '40 - 70', unit: '%', price: 0 },
        { code: 'LYMPH %', test_name: 'Lymphocytes %', normal_reference_range: '20 - 40', unit: '%', price: 0 },
        { code: 'MONO %', test_name: 'Monocytes %', normal_reference_range: '2 - 8', unit: '%', price: 0 },
        { code: 'EOS %', test_name: 'Eosinophils %', normal_reference_range: '1 - 6', unit: '%', price: 0 },
        { code: 'BASO %', test_name: 'Basophils %', normal_reference_range: '0 - 1', unit: '%', price: 0 },
        { code: 'NEUT #', test_name: 'Neutrophils Absolute', normal_reference_range: '2.0 - 7.0', unit: 'thou/uL', price: 0 },
        { code: 'LYMPH #', test_name: 'Lymphocytes Absolute', normal_reference_range: '1.0 - 3.0', unit: 'thou/uL', price: 0 },
        { code: 'MONO #', test_name: 'Monocytes Absolute', normal_reference_range: '0.2 - 1.0', unit: 'thou/uL', price: 0 },
        { code: 'EOS #', test_name: 'Eosinophils Absolute', normal_reference_range: '0.02 - 0.50', unit: 'thou/uL', price: 0 },
        { code: 'BASO #', test_name: 'Basophils Absolute', normal_reference_range: '0.0 - 0.10', unit: 'thou/uL', price: 0 },
        { code: 'AEC', test_name: 'Absolute Eosinophil Count', normal_reference_range: '40 - 440', unit: '/uL', price: 0 },
        { code: 'PS / PBS', test_name: 'Peripheral Smear', normal_reference_range: 'Normal Study', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Urine Routine - Physical',
      tests: [
        { code: 'U-COL', test_name: 'Colour', normal_reference_range: 'Pale Yellow to Amber', unit: '-', price: 0 },
        { code: 'U-APP', test_name: 'Appearance', normal_reference_range: 'Clear', unit: '-', price: 0 },
        { code: 'U-SG', test_name: 'Specific Gravity', normal_reference_range: '1.005 - 1.030', unit: '-', price: 0 },
        { code: 'U-PH', test_name: 'pH', normal_reference_range: '4.6 - 8.0', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Urine Routine - Blood + Sugar + Albumin',
      tests: [
        { code: 'U-BLD', test_name: 'Urine Blood', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'U-SUGAR', test_name: 'Urine Sugar / Glucose', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'U-FUS', test_name: 'Fasting Urine Sugar', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'U-PPUS', test_name: 'PP Urine Sugar', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'U-ALB', test_name: 'Urine Albumin / Protein', normal_reference_range: 'Negative / Nil', unit: '-', price: 0 },
        { code: 'U-KET', test_name: 'Ketone Bodies', normal_reference_range: 'Negative', unit: '-', price: 0 },
        { code: 'U-BIL', test_name: 'Bilirubin', normal_reference_range: 'Negative', unit: '-', price: 0 },
        { code: 'U-NIT', test_name: 'Nitrite', normal_reference_range: 'Negative', unit: '-', price: 0 },
        { code: 'U-LEU', test_name: 'Leucocyte Esterase', normal_reference_range: 'Negative', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Urine Routine - Microscopy',
      tests: [
        { code: 'U-PUS', test_name: 'Pus Cells / WBC', normal_reference_range: '0 - 5', unit: '/hpf', price: 0 },
        { code: 'U-RBC', test_name: 'RBC', normal_reference_range: '0 - 2', unit: '/hpf', price: 0 },
        { code: 'U-EPI', test_name: 'Epithelial Cells', normal_reference_range: 'Few / 0 - 5', unit: '/hpf', price: 0 },
        { code: 'U-CAST', test_name: 'Casts', normal_reference_range: 'Nil / Absent', unit: '-', price: 0 },
        { code: 'U-CRY', test_name: 'Crystals', normal_reference_range: 'Nil / Absent', unit: '-', price: 0 },
        { code: 'U-BACT', test_name: 'Bacteria', normal_reference_range: 'Nil / Absent', unit: '-', price: 0 },
        { code: 'U-YEAST', test_name: 'Yeast Cells', normal_reference_range: 'Nil / Absent', unit: '-', price: 0 },
        { code: 'U-MUC', test_name: 'Mucus', normal_reference_range: 'Nil / Absent', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Thyroid + Hormone Profile',
      tests: [
        { code: 'T3', test_name: 'Triiodothyronine Total', normal_reference_range: '80 - 200', unit: 'ng/dL', price: 0 },
        { code: 'T4', test_name: 'Thyroxine Total', normal_reference_range: '5.0 - 12.0', unit: 'ug/dL', price: 0 },
        { code: 'TSH', test_name: 'Thyroid Stimulating Hormone', normal_reference_range: '0.4 - 4.5', unit: 'uIU/mL', price: 0 },
        { code: 'FT3', test_name: 'Free T3', normal_reference_range: '2.0 - 4.4', unit: 'pg/mL', price: 0 },
        { code: 'FT4', test_name: 'Free T4', normal_reference_range: '0.9 - 1.7', unit: 'ng/dL', price: 0 },
        { code: 'BHCG', test_name: 'Beta HCG - Pregnancy', normal_reference_range: '< 5 Non-Pregnant', unit: 'mIU/mL', price: 0 },
        { code: 'PROL', test_name: 'Prolactin', normal_reference_range: 'F: 4-23 | M: 3-15', unit: 'ng/mL', price: 0 },
        { code: 'FSH', test_name: 'Follicle Stimulating Hormone', normal_reference_range: 'F: 3-10 | M: 1-10', unit: 'mIU/mL', price: 0 },
        { code: 'LH', test_name: 'Luteinizing Hormone', normal_reference_range: 'F: 2-12 | M: 1-9', unit: 'mIU/mL', price: 0 },
        { code: 'TESTO', test_name: 'Testosterone Total', normal_reference_range: 'M: 300-1000 | F: 15-70', unit: 'ng/dL', price: 0 },
      ],
    },
    {
      category: 'Serology / Infection Profile',
      tests: [
        { code: 'HIV', test_name: 'HIV I & II', normal_reference_range: 'Non-Reactive', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
        { code: 'HBSAG', test_name: 'Hepatitis B Surface Antigen', normal_reference_range: 'Non-Reactive', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
        { code: 'HCV', test_name: 'Hepatitis C Virus', normal_reference_range: 'Non-Reactive', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
        { code: 'VDRL', test_name: 'VDRL / Syphilis', normal_reference_range: 'Non-Reactive', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
        { code: 'DENGUE', test_name: 'Dengue NS1 / IgG / IgM', normal_reference_range: 'Negative', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
        { code: 'MALARIA', test_name: 'Malaria Antigen Pv / Pf', normal_reference_range: 'Negative', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
        { code: 'WIDAL', test_name: 'Widal - Typhoid', normal_reference_range: '< 1:80', unit: '', result_or_meaning: 'Titre', price: 0 },
        { code: 'CRP', test_name: 'C-Reactive Protein', normal_reference_range: '< 5.0', unit: 'mg/L', price: 0 },
        { code: 'ASO', test_name: 'ASO Titre', normal_reference_range: '< 200', unit: 'IU/mL', price: 0 },
        { code: 'RA', test_name: 'Rheumatoid Factor RA', normal_reference_range: '< 14', unit: 'IU/mL', price: 0 },
        { code: 'KOH', test_name: 'KOH Mount - Fungus', normal_reference_range: 'No Fungal Elements', unit: '-', price: 0 },
        { code: 'COVID', test_name: 'COVID RT-PCR / Antigen', normal_reference_range: 'Negative', unit: '', result_or_meaning: 'Neg / Pos', price: 0 },
      ],
    },
    {
      category: 'Coagulation',
      tests: [
        { code: 'BT', test_name: 'Bleeding Time', normal_reference_range: '2 - 7', unit: 'min', price: 0 },
        { code: 'CT', test_name: 'Clotting Time', normal_reference_range: '5 - 10', unit: 'min', price: 0 },
        { code: 'PT', test_name: 'Prothrombin Time', normal_reference_range: '11 - 13.5', unit: 'sec', price: 0 },
        { code: 'INR', test_name: 'INR', normal_reference_range: '0.8 - 1.2', unit: '-', price: 0 },
        { code: 'APTT', test_name: 'APTT', normal_reference_range: '30 - 40', unit: 'sec', price: 0 },
      ],
    },
    {
      category: 'Stool Routine (Page 11)',
      tests: [
        { code: 'STOOL-R', test_name: 'Stool Routine', normal_reference_range: 'Normal', unit: '-', price: 0 },
        { code: 'STOOL-OVA', test_name: 'Ova / Cyst', normal_reference_range: 'Absent', unit: '-', price: 0 },
        { code: 'STOOL-OB', test_name: 'Occult Blood', normal_reference_range: 'Negative', unit: '-', price: 0 },
        { code: 'STOOL-C/S', test_name: 'Stool Culture', normal_reference_range: 'No Growth', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Semen Analysis',
      tests: [
        { code: 'SEMEN', test_name: 'Semen Analysis', normal_reference_range: 'See Report', unit: '-', price: 0 },
        { code: 'SPERM', test_name: 'Sperm Count', normal_reference_range: '> 15 Million / mL', unit: 'mill/mL', price: 0 },
      ],
    },
    {
      category: 'Vitamin + Cardiac + Enzyme',
      tests: [
        { code: 'VITD', test_name: 'Vitamin D Total', normal_reference_range: '30 - 100', unit: 'ng/mL', price: 0 },
        { code: 'B12', test_name: 'Vitamin B12', normal_reference_range: '200 - 900', unit: 'pg/mL', price: 0 },
        { code: 'FOL', test_name: 'Folic Acid', normal_reference_range: '3.0 - 17.0', unit: 'ng/mL', price: 0 },
        { code: 'FERR', test_name: 'Ferritin', normal_reference_range: 'M: 30-400 | F: 13-150', unit: 'ng/mL', price: 0 },
        { code: 'IRON', test_name: 'Serum Iron', normal_reference_range: 'M: 65-175 | F: 50-170', unit: 'ug/dL', price: 0 },
        { code: 'TIBC', test_name: 'Total Iron Binding Capacity', normal_reference_range: '250 - 450', unit: 'ug/dL', price: 0 },
        { code: 'AMY', test_name: 'Amylase', normal_reference_range: '30 - 110', unit: 'U/L', price: 0 },
        { code: 'LIP', test_name: 'Lipase', normal_reference_range: '0 - 160', unit: 'U/L', price: 0 },
        { code: 'CPK', test_name: 'CPK / CK Total', normal_reference_range: 'M: 39-308 | F: 26-192', unit: 'U/L', price: 0 },
        { code: 'CKMB', test_name: 'CK-MB', normal_reference_range: '0 - 25', unit: 'U/L', price: 0 },
        { code: 'TROP-I', test_name: 'Troponin I', normal_reference_range: '< 0.04', unit: 'ng/mL', price: 0 },
        { code: 'LDH', test_name: 'LDH', normal_reference_range: '140 - 280', unit: 'U/L', price: 0 },
      ],
    },
    {
      category: 'Blood Group - ABO / Rh',
      tests: [
        { code: 'ABO', test_name: 'ABO Blood Group', normal_reference_range: 'A / B / AB / O', unit: '', sample: 'EDTA Blood', price: 0 },
        { code: 'Rh', test_name: 'Rh Factor - D Antigen', normal_reference_range: 'Positive / Negative', unit: '', sample: 'EDTA Blood', price: 0 },
        { code: 'BG', test_name: 'Blood Group ABO + Rh', normal_reference_range: 'A+ / A- / B+ / B- / AB+ / AB- / O+ / O-', unit: '', sample: 'EDTA Blood', price: 0 },
        { code: 'DU', test_name: 'Du Test / Weak D', normal_reference_range: 'Positive / Negative', unit: '', sample: 'EDTA Blood', price: 0 },
        { code: 'CROSS', test_name: 'Cross Match', normal_reference_range: 'Compatible / Incompatible', unit: '', sample: 'EDTA Blood', price: 0 },
        { code: 'ICT', test_name: 'Indirect Coombs Test', normal_reference_range: 'Negative / Positive', unit: '', sample: 'Serum', price: 0 },
        { code: 'DCT', test_name: 'Direct Coombs Test', normal_reference_range: 'Negative / Positive', unit: '', sample: 'EDTA Blood', price: 0 },
      ],
    },
    {
      category: 'Weil Felix Test - Welfelix',
      tests: [
        { code: 'WF', test_name: 'Weil Felix Test', normal_reference_range: 'Negative / < 1:80', unit: '', result_or_meaning: 'Typhus Check', price: 0 },
        { code: 'OX19', test_name: 'Proteus OX19', normal_reference_range: '< 1:80', unit: '', result_or_meaning: 'Epidemic Typhus', price: 0 },
        { code: 'OX2', test_name: 'Proteus OX2', normal_reference_range: '< 1:80', unit: '', result_or_meaning: 'Spotted Fever', price: 0 },
        { code: 'OXK', test_name: 'Proteus OXK', normal_reference_range: '< 1:80', unit: '', result_or_meaning: 'Scrub Typhus', price: 0 },
        { code: 'OX19-T', test_name: 'OX19 Titre', normal_reference_range: '1:80 = Borderline', unit: '', result_or_meaning: '1:160+ = Positive', price: 0 },
        { code: 'OX2-T', test_name: 'OX2 Titre', normal_reference_range: '1:80 = Borderline', unit: '', result_or_meaning: '1:160+ = Positive', price: 0 },
        { code: 'OXK-T', test_name: 'OXK Titre', normal_reference_range: '1:80 = Borderline', unit: '', result_or_meaning: '1:160+ = Positive', price: 0 },
      ],
    },
    {
      category: 'Stool Routine - Physical',
      tests: [
        { code: 'S-COL', test_name: 'Colour', normal_reference_range: 'Brown', unit: '-', price: 0 },
        { code: 'S-CONS', test_name: 'Consistency', normal_reference_range: 'Formed / Semi-solid', unit: '-', price: 0 },
        { code: 'S-MUC', test_name: 'Mucus', normal_reference_range: 'Absent', unit: '-', price: 0 },
        { code: 'S-BLD', test_name: 'Blood', normal_reference_range: 'Absent', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Stool Routine - Chemical',
      tests: [
        { code: 'S-OB', test_name: 'Occult Blood', normal_reference_range: 'Negative', unit: '-', price: 0 },
        { code: 'S-PH', test_name: 'pH', normal_reference_range: '6.0 - 7.5', unit: '-', price: 0 },
        { code: 'S-RED', test_name: 'Reducing Substance', normal_reference_range: 'Negative', unit: '-', price: 0 },
      ],
    },
    {
      category: 'Stool Routine - Microscopy',
      tests: [
        { code: 'S-PUS', test_name: 'Pus Cells', normal_reference_range: '0 - 2', unit: '/hpf', price: 0 },
        { code: 'S-RBC', test_name: 'RBC', normal_reference_range: '0 - 2', unit: '/hpf', price: 0 },
        { code: 'S-OVA', test_name: 'Ova / Eggs', normal_reference_range: 'Absent', unit: '-', price: 0 },
        { code: 'S-CYST', test_name: 'Cyst', normal_reference_range: 'Absent', unit: '-', price: 0 },
        { code: 'S-LARVA', test_name: 'Larva / Worm', normal_reference_range: 'Absent', unit: '-', price: 0 },
        { code: 'S-YEAST', test_name: 'Yeast Cells', normal_reference_range: 'Absent', unit: '-', price: 0 },
        { code: 'S-FAT', test_name: 'Fat Globules', normal_reference_range: 'Few', unit: '-', price: 0 },
        { code: 'S-VEG', test_name: 'Vegetable Cells', normal_reference_range: 'Few', unit: '-', price: 0 },
        { code: 'S-C/S', test_name: 'Stool Culture', normal_reference_range: 'No Growth', unit: '-', price: 0 },
      ],
    },
  ];

  function parseRange(rangeStr: string): { min: number | null; max: number | null; isQualitative: boolean; referenceRange: string } {
    const str = rangeStr.trim();
    const qualitativeKeywords = ['Negative', 'Non-Reactive', 'Absent', 'Nil', 'No Growth', 'No Fungal Elements', 'Compatible', 'Incompatible', 'Positive', 'Borderline', 'See Report', 'Normal Study'];
    const isQualitative = qualitativeKeywords.some(kw => str.toLowerCase().includes(kw.toLowerCase())) && !str.match(/^[<>]/);
    if (isQualitative) {
      return { min: null, max: null, isQualitative: true, referenceRange: str };
    }
    const lessMatch = str.match(/^<\s*([\d.]+)/);
    if (lessMatch) {
      return { min: null, max: parseFloat(lessMatch[1]), isQualitative: false, referenceRange: str };
    }
    const greaterMatch = str.match(/^>\s*([\d.]+)/);
    if (greaterMatch) {
      return { min: parseFloat(greaterMatch[1]), max: null, isQualitative: false, referenceRange: str };
    }
    const rangeMatch = str.match(/^([\d.]+)\s*-\s*([\d.]+)/);
    if (rangeMatch) {
      return { min: parseFloat(rangeMatch[1]), max: parseFloat(rangeMatch[2]), isQualitative: false, referenceRange: str };
    }
    return { min: null, max: null, isQualitative: true, referenceRange: str };
  }

  function parseGenderSpecificRange(rangeStr: string): { maleMin: number | null; maleMax: number | null; femaleMin: number | null; femaleMax: number | null; referenceRange: string } {
    const str = rangeStr.trim();
    const maleRangeMatch = str.match(/M:\s*([\d.]+)\s*-\s*([\d.]+)/i);
    const femaleRangeMatch = str.match(/F:\s*([\d.]+)\s*-\s*([\d.]+)/i);
    const maleGreaterMatch = str.match(/M\s*>\s*([\d.]+)/i);
    const femaleGreaterMatch = str.match(/F\s*>\s*([\d.]+)/i);
    const maleLessMatch = str.match(/M\s*<\s*([\d.]+)/i);
    const femaleLessMatch = str.match(/F\s*<\s*([\d.]+)/i);
    let maleMin = maleRangeMatch ? parseFloat(maleRangeMatch[1]) : (maleGreaterMatch ? parseFloat(maleGreaterMatch[1]) : null);
    let maleMax = maleRangeMatch ? parseFloat(maleRangeMatch[2]) : (maleLessMatch ? parseFloat(maleLessMatch[1]) : null);
    let femaleMin = femaleRangeMatch ? parseFloat(femaleRangeMatch[1]) : (femaleGreaterMatch ? parseFloat(femaleGreaterMatch[1]) : null);
    let femaleMax = femaleRangeMatch ? parseFloat(femaleRangeMatch[2]) : (femaleLessMatch ? parseFloat(femaleLessMatch[1]) : null);
    return { maleMin, maleMax, femaleMin, femaleMax, referenceRange: str };
  }

  function generateCategoryCode(name: string): string {
    return name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').substring(0, 30);
  }

  const hemaCat = await prisma.labCategory.upsert({
    where: { code: 'HEMA' },
    update: { name: 'Hematology' },
    create: { code: 'HEMA', name: 'Hematology' },
  });
  const bioCat = await prisma.labCategory.upsert({
    where: { code: 'BIOCHEM' },
    update: { name: 'Biochemistry' },
    create: { code: 'BIOCHEM', name: 'Biochemistry' },
  });

  for (const c of [
    { code: 'CP', name: 'Clinical Pathology' },
    { code: 'MIC', name: 'Microbiology' },
    { code: 'SER', name: 'Serology / Immunology' },
    { code: 'END', name: 'Endocrinology' },
    { code: 'URN', name: 'Urine Analysis' },
    { code: 'STL', name: 'Stool Examination' },
    { code: 'OTH', name: 'Other / Custom Tests' },
  ]) {
    const exists = await prisma.labCategory.findUnique({ where: { name: c.name } });
    if (!exists) {
      await prisma.labCategory.create({ data: c }).catch(() => undefined);
    }
  }

  for (const catData of LAB_CATALOGUE) {
    const catCode = generateCategoryCode(catData.category);
    const category = await prisma.labCategory.upsert({
      where: { code: catCode },
      update: { name: catData.category },
      create: { code: catCode, name: catData.category, description: `Lab test catalogue: ${catData.category}` },
    });

    for (const test of catData.tests) {
      const existingTest = await prisma.labTest.findUnique({ where: { code: test.code } });
      if (existingTest) {
        await prisma.labTest.update({
          where: { code: test.code },
          data: {
            name: test.test_name,
            categoryId: category.id,
            sampleType: (test as any).sample || 'Blood',
            price: test.price,
            description: (test as any).result_or_meaning || null,
            isActive: true,
          },
        });
        await prisma.labTestParameter.deleteMany({ where: { labTestId: existingTest.id } });
        await createLabTestParameters(prisma, existingTest.id, test);
      } else {
        const labTest = await prisma.labTest.create({
          data: {
            code: test.code,
            name: test.test_name,
            categoryId: category.id,
            sampleType: (test as any).sample || 'Blood',
            price: test.price,
            description: (test as any).result_or_meaning || null,
            isActive: true,
          },
        });
        await createLabTestParameters(prisma, labTest.id, test);
      }
    }
  }

  console.log('Lab test catalogue seeded.');

  async function createLabTestParameters(prisma: any, labTestId: string, test: any) {
    const rangeStr = test.normal_reference_range;
    const hasGenderSpecific = /\bM\s*[:<>]\b/.test(rangeStr) && /\bF\s*[:<>]\b/.test(rangeStr);

    if (hasGenderSpecific) {
      const parsed = parseGenderSpecificRange(rangeStr);
      if (parsed.maleMin !== null || parsed.maleMax !== null) {
        await prisma.labTestParameter.create({
          data: {
            labTestId,
            name: `${test.test_name} (Male)`,
            unit: test.unit || null,
            referenceRange: parsed.referenceRange,
            normalMin: parsed.maleMin,
            normalMax: parsed.maleMax,
            displayOrder: 1,
          },
        });
      }
      if (parsed.femaleMin !== null || parsed.femaleMax !== null) {
        await prisma.labTestParameter.create({
          data: {
            labTestId,
            name: `${test.test_name} (Female)`,
            unit: test.unit || null,
            referenceRange: parsed.referenceRange,
            normalMin: parsed.femaleMin,
            normalMax: parsed.femaleMax,
            displayOrder: 2,
          },
        });
      }
    } else {
      const parsed = parseRange(rangeStr);
      await prisma.labTestParameter.create({
        data: {
          labTestId,
          name: test.test_name,
          unit: test.unit || null,
          referenceRange: parsed.referenceRange,
          normalMin: parsed.min,
          normalMax: parsed.max,
          displayOrder: 1,
        },
      });
    }
  }

  const existingCbc = await prisma.labTest.findUnique({ where: { code: 'CBC' } });
  if (!existingCbc) {
    await prisma.labTest.create({
      data: {
        categoryId: hemaCat.id,
        code: 'CBC',
        name: 'Complete Blood Count',
        sampleType: 'EDTA Blood',
        price: 0,
        parameters: {
          create: [
            { name: 'Hemoglobin', unit: 'g/dL', referenceRange: '12.0 - 16.5', normalMin: 12.0, normalMax: 16.5, displayOrder: 1 },
            { name: 'WBC Count', unit: 'cells/uL', referenceRange: '4000 - 11000', normalMin: 4000, normalMax: 11000, displayOrder: 2 },
            { name: 'Platelets', unit: 'lakhs/uL', referenceRange: '1.5 - 4.5', normalMin: 1.5, normalMax: 4.5, displayOrder: 3 },
          ],
        },
      },
    });
  }

  const existingFbg = await prisma.labTest.findUnique({ where: { code: 'FBG' } });
  if (!existingFbg) {
    await prisma.labTest.create({
      data: {
        categoryId: bioCat.id,
        code: 'FBG',
        name: 'Fasting Blood Glucose',
        sampleType: 'Fluoride Plasma',
        price: 0,
        parameters: {
          create: [
            { name: 'Glucose (Fasting)', unit: 'mg/dL', referenceRange: '70 - 100', normalMin: 70, normalMax: 100, displayOrder: 1 },
          ],
        },
      },
    });
  }

  const supplier = await prisma.supplier.upsert({
    where: { code: 'SUP-MED01' },
    update: {},
    create: {
      code: 'SUP-MED01',
      name: 'MedSupply India Pvt Ltd',
      contactPerson: 'Rajesh Khanna',
      phone: '+91-80-2222-3344',
      gstNumber: '29AABCM1234F1Z5',
    },
  });

  const medsSeed = [
    { code: 'MED-PARA500', brandName: 'Dolo 500', genericName: 'Paracetamol', category: 'Analgesic', dosageForm: 'Tablet', strength: '500mg', taxPercent: 5, batch: 'BCH-2601', qty: 200, buy: 1.5, sell: 2.5 },
    { code: 'MED-AMOX500', brandName: 'Moxikind 500', genericName: 'Amoxicillin', category: 'Antibiotic', dosageForm: 'Capsule', strength: '500mg', taxPercent: 12, batch: 'BCH-2602', qty: 150, buy: 5.0, sell: 8.5 },
    { code: 'MED-CET10', brandName: 'Cetzine 10', genericName: 'Cetirizine', category: 'Antihistamine', dosageForm: 'Tablet', strength: '10mg', taxPercent: 5, batch: 'BCH-2603', qty: 120, buy: 1.0, sell: 2.0 },
  ];

  for (const ms of medsSeed) {
    const med = await prisma.medicine.upsert({
      where: { code: ms.code },
      update: {},
      create: {
        code: ms.code,
        brandName: ms.brandName,
        genericName: ms.genericName,
        category: ms.category,
        dosageForm: ms.dosageForm,
        strength: ms.strength,
        taxPercent: ms.taxPercent,
        reorderLevel: 20,
      },
    });

    const existingBatch = await prisma.medicineBatch.findUnique({
      where: { medicineId_batchNumber: { medicineId: med.id, batchNumber: ms.batch } },
    });
    if (!existingBatch) {
      const batch = await prisma.medicineBatch.create({
        data: {
          medicineId: med.id,
          batchNumber: ms.batch,
          expiryDate: new Date('2027-12-31'),
          purchasePrice: ms.buy,
          sellingPrice: ms.sell,
          quantityOnHand: ms.qty,
        },
      });
      await prisma.stockMovement.create({
        data: {
          medicineId: med.id,
          batchId: batch.id,
          movementType: 'PURCHASE',
          quantityDelta: ms.qty,
          balanceAfter: ms.qty,
          referenceType: 'SEED_OPENING',
          referenceId: supplier.id,
          performedById: adminUser.id,
          notes: 'Initial opening stock',
        },
      });
    }
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
