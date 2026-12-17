export const HOME = {
  super_admin: '/admin',
  receptionist: '/reception',
  doctor: '/doctor',
  lab_technician: '/lab',
  lab_admin: '/lab',
  pharmacist: '/pharmacy',
  inventory_manager: '/inventory',
  accountant: '/billing',
  ward_staff: '/ward',
}

export const NAV = {
  super_admin: [
    ['/admin', 'Dashboard'],
    ['/admin/hospital', 'Hospital'],
    ['/admin/departments', 'Departments'],
    ['/admin/doctors', 'Doctors'],
    ['/admin/employees', 'Employees'],
    ['/ward/board', 'Wards'],
  ],
  receptionist: [
    ['/reception', 'Dashboard'],
    ['/reception/register', 'Register Patient'],
    ['/reception/search', 'Patient Search'],
    ['/reception/appointments', 'Appointments'],
    ['/reception/collections', 'Collections Report'],
  ],
  doctor: [
    ['/doctor', 'Dashboard'],
    ['/doctor/patients', 'My Patients'],
    ['/doctor/today', "Today's Appointments"],
  ],
  lab_technician: [
    ['/lab', 'Dashboard'],
    ['/lab/orders', 'Lab Orders'],
  ],
  lab_admin: [
    ['/lab', 'Dashboard'],
    ['/lab/orders', 'Verify Results'],
    ['/lab/admin', 'Lab Admin'],
    ['/lab/billing', 'Lab Billing'],
  ],
  pharmacist: [
    ['/pharmacy', 'Dashboard'],
    ['/pharmacy/dispense', 'Dispense'],
  ],
  inventory_manager: [
    ['/inventory', 'Dashboard'],
    ['/inventory/stock', 'Medicines'],
    ['/inventory/suppliers', 'Suppliers'],
  ],
  accountant: [
    ['/billing', 'Dashboard'],
    ['/billing/bills', 'Bills'],
    ['/billing/report', 'Payment Report'],
  ],
  ward_staff: [
    ['/ward', 'Dashboard'],
    ['/ward/board', 'Wards and Beds'],
  ],
}

export const HOME_COPY = {
  super_admin: {
    title: 'Super Admin',
    intro: 'Set the hospital details, then add departments, doctors, and staff accounts.',
    cards: [
      ['/admin/hospital', 'Hospital details', 'Name, address, phone, and the patient ID prefix used on printed sheets.'],
      ['/admin/departments', 'Departments', 'Add the departments doctors work in.'],
      ['/admin/doctors', 'Doctors', 'Add each doctor, their fee, and their sign-in.'],
      ['/admin/employees', 'Employees', 'Create receptionist, lab, pharmacy, ward, and accounts staff.'],
    ],
  },
  receptionist: {
    title: 'Reception',
    intro: 'Register the patient, choose the doctor, confirm the fee, then print one sheet for the doctor to write on. View daily collections.',
    cards: [
      ['/reception/register', 'Register Patient', 'Enter the patient and open the print sheet.'],
      ['/reception/search', 'Patient Search', 'Find someone by name, mobile number, or patient ID.'],
      ['/reception/appointments', 'Appointments', 'Book a doctor and see who is expected.'],
      ['/reception/collections', 'Collections Report', 'Day-by-day collections by payment mode and department.'],
    ],
  },
  doctor: {
    title: 'Doctor',
    intro: 'Open the patients assigned to you, or see who is booked today. Prescriptions are written by hand on the printed sheet.',
    cards: [
      ['/doctor/patients', 'My Patients', 'People who have visited you.'],
      ['/doctor/today', "Today's Appointments", 'The bookings for today.'],
    ],
  },
  lab_technician: {
    title: 'Laboratory',
    intro: 'Mark samples as collected, then type the test result.',
    cards: [
      ['/lab/orders', 'Lab orders', 'Work through ordered and collected tests.'],
    ],
  },
  lab_admin: {
    title: 'Lab review',
    intro: 'Read entered results and verify the ones that are ready. Manage lab test catalog and billing.',
    cards: [
      ['/lab/orders', 'Results to verify', 'Open the queue of results waiting for review.'],
      ['/lab/admin', 'Lab Admin', 'Manage test categories, tests, parameters, and prices.'],
      ['/lab/billing', 'Lab Billing', 'View and print lab bill receipts.'],
    ],
  },
  pharmacist: {
    title: 'Pharmacy',
    intro: 'Find the visit, then record the medicines you handed to the patient. The prescription itself is on the printed sheet.',
    cards: [
      ['/pharmacy/dispense', 'Dispense medicine', 'Search a visit and reduce stock as you give medicine out.'],
    ],
  },
  inventory_manager: {
    title: 'Inventory',
    intro: 'Keep the medicine list, stock counts, and suppliers up to date.',
    cards: [
      ['/inventory/stock', 'Medicines', 'Add a medicine or record stock you received.'],
      ['/inventory/suppliers', 'Suppliers', 'Save supplier names and phone numbers.'],
    ],
  },
  accountant: {
    title: 'Accounts',
    intro: 'Consultation bills are created when reception registers a visit. Record payments here when the desk did not.',
    cards: [
      ['/billing/bills', 'Bills', 'See unpaid bills and record a payment.'],
      ['/billing/report', 'Payment report', 'List payments between two dates when you need them.'],
    ],
  },
  ward_staff: {
    title: 'Ward',
    intro: 'See which beds are in use, assign a patient, and write nursing notes.',
    cards: [
      ['/ward/board', 'Wards and beds', 'Occupancy, assignments, and notes.'],
    ],
  },
}

export const EMPLOYEE_ROLES = [
  ['receptionist', 'Receptionist'],
  ['lab_technician', 'Lab Technician'],
  ['lab_admin', 'Lab Admin'],
  ['pharmacist', 'Pharmacist'],
  ['inventory_manager', 'Inventory Manager'],
  ['accountant', 'Accountant'],
  ['ward_staff', 'Ward/Nursing Staff'],
  ['super_admin', 'Super Admin'],
]
