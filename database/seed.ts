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
      update: { fullName: u.fullName, email: u.email, isActive: true },
      create: {
        username: u.username,
        fullName: u.fullName,
        email: u.email,
        passwordHash,
        isActive: true,
        // Phase 3: seeded dev credentials must be rotated on first login.
        mustChangePassword: true,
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

  const hemaCat = await prisma.labCategory.upsert({
    where: { code: 'HEMA' },
    update: {},
    create: { code: 'HEMA', name: 'Hematology' },
  });
  const bioCat = await prisma.labCategory.upsert({
    where: { code: 'BIOCHEM' },
    update: {},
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

  const existingCbc = await prisma.labTest.findUnique({ where: { code: 'CBC' } });
  if (!existingCbc) {
    await prisma.labTest.create({
      data: {
        categoryId: hemaCat.id,
        code: 'CBC',
        name: 'Complete Blood Count',
        sampleType: 'EDTA Blood',
        price: 450,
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
        price: 180,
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
