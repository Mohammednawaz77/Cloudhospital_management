/**
 * PRINT-SHEET SNAPSHOT BASELINE (Phase 0, characterization tests)
 * ----------------------------------------------------------------
 * Renders the four FROZEN client print components with fixed fixture
 * data to static HTML and stores them as golden snapshots under
 * docs/baselines/print-snapshots/. Any future change to a frozen print
 * sheet (markup, wording, field order) breaks the snapshot diff.
 *
 * These components must NEVER be restyled (see PRODUCTION_READINESS
 * Section 1A). This script only READS them; it changes nothing.
 *
 * Run (PowerShell, from repo root):
 *   frontend\node_modules\.bin\esbuild.cmd frontend\scripts\print-snapshots.tsx `
 *     --bundle --platform=node --format=cjs "--define:import.meta.env={}" `
 *     --outfile=$env:TEMP\print-snapshots.bundle.cjs
 *   node $env:TEMP\print-snapshots.bundle.cjs            # (re)generate snapshots
 *   node $env:TEMP\print-snapshots.bundle.cjs --verify   # compare, exit 1 on diff
 *
 * Determinism: TZ is pinned to Asia/Kolkata and all fixture timestamps
 * are midday IST so toLocale* output is stable across machines.
 */
process.env.TZ = 'Asia/Kolkata';

import * as fs from 'fs';
import * as path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { BillPrintSheet } from '../src/components/BillPrintSheet';
import { ConsultationPrintSheet } from '../src/components/ConsultationPrintSheet';
import { LabReportPrintSheet } from '../src/components/LabReportPrintSheet';
import { PharmacyInvoicePrintSheet } from '../src/components/PharmacyInvoicePrintSheet';
import type { HospitalSettings } from '../src/types/auth';

const OUT_DIR = path.resolve(__dirname, '..', '..', 'docs', 'baselines', 'print-snapshots');

const hospital: HospitalSettings = {
  id: 'fixture-hospital',
  hospitalName: 'Cloud Hospital',
  tagline: 'Your health is our priority, always',
  registrationNumber: 'FIXTURE-REG-001',
  addressLine1: '1 Fixture Street',
  addressLine2: 'Near Fixture Square',
  city: 'Hyderabad',
  state: 'Telangana',
  postalCode: '500001',
  country: 'India',
  phone: '+91-0000000000',
  email: 'fixture@example.invalid',
  website: null,
  logoUrl: null,
  currencyCode: 'INR',
  currencySymbol: '₹',
  timezone: 'Asia/Kolkata',
};

const MIDDAY_IST = '2026-01-15T06:30:00.000Z'; // 12:00 IST

function renderAll(): Record<string, string> {
  const consultation = renderToStaticMarkup(
    <ConsultationPrintSheet
      hospital={hospital}
      visit={{
        patient: {
          id: 'fixture-patient',
          patientCode: 'PAT-FIXTURE-1',
          firstName: 'Fixture',
          lastName: 'Patient',
          ageYears: 34,
          gender: 'Male',
          phone: '+91-9999999999',
        },
        appointment: { id: 'fixture-appt', appointmentCode: 'APT-FIXTURE-1', scheduledAt: MIDDAY_IST },
        doctor: {
          id: 'fixture-doctor',
          name: 'Dr. Fixture Doctor',
          qualification: 'MBBS, MD',
          specialization: 'General Medicine',
          departmentName: 'Medicine',
        },
        billing: {
          invoiceNumber: 'INV-FIXTURE-1',
          receiptNumber: 'RCPT-FIXTURE-1',
          consultationFee: 500,
          amountPaid: 500,
          balance: 0,
          paymentStatus: 'PAID',
          paymentMethod: 'Cash',
        },
      }}
    />,
  );

  const bill = renderToStaticMarkup(
    <BillPrintSheet
      hospital={hospital}
      bill={{
        invoiceNumber: 'INV-FIXTURE-1',
        date: MIDDAY_IST,
        billType: 'OPD',
        patient: {
          patientCode: 'PAT-FIXTURE-1',
          firstName: 'Fixture',
          lastName: 'Patient',
          phone: '+91-9999999999',
          ageYears: 34,
          gender: 'Male',
        },
        doctorName: 'Dr. Fixture Doctor',
        items: [
          { description: 'Consultation - General Medicine', itemType: 'CONSULTATION', quantity: 1, unitPrice: 500, lineTotal: 500 },
          { description: 'Complete Blood Count', itemType: 'LAB', quantity: 1, unitPrice: 300, lineTotal: 300 },
        ],
        subtotal: 800,
        totalAmount: 800,
        paidAmount: 500,
        balance: 300,
        status: 'PARTIAL',
        paymentMethod: 'Cash',
      }}
    />,
  );

  const labReport = renderToStaticMarkup(
    <LabReportPrintSheet
      hospital={hospital}
      order={{
        id: 'fixture-lab-order',
        orderNumber: 'LAB-FIXTURE-1',
        status: 'VERIFIED',
        orderedAt: MIDDAY_IST,
        patient: { firstName: 'Fixture', lastName: 'Patient', patientCode: 'PAT-FIXTURE-1' },
        items: [
          {
            id: 'fixture-lab-item',
            status: 'VERIFIED',
            labTest: { name: 'Complete Blood Count', code: 'CBC', sampleType: 'Blood' },
            results: [
              {
                id: 'fixture-lab-result',
                status: 'VERIFIED',
                technicianNotes: null,
                parameters: [
                  { value: '14.2', abnormalFlag: null, labTestParameter: { name: 'Hemoglobin', unit: 'g/dL', referenceRange: '13.0-17.0', normalMin: 13, normalMax: 17 } },
                  { value: '185', abnormalFlag: 'HIGH', labTestParameter: { name: 'Platelet Count', unit: 'x10^9/L', referenceRange: '150-400', normalMin: 150, normalMax: 400 } },
                  { value: '3.1', abnormalFlag: 'LOW', labTestParameter: { name: 'Neutrophils', unit: 'x10^9/L', referenceRange: '4.0-7.0', normalMin: 4, normalMax: 7 } },
                  { value: '38', abnormalFlag: 'CRITICAL', labTestParameter: { name: 'Serum Glucose', unit: 'mg/dL', referenceRange: '70-100', normalMin: 70, normalMax: 100 } },
                ],
                verifications: [{ decision: 'VERIFIED', comments: null, verifiedAt: MIDDAY_IST }],
              },
            ],
          },
        ],
      }}
    />,
  );

  const pharmacyInvoice = renderToStaticMarkup(
    <PharmacyInvoicePrintSheet
      hospital={hospital}
      sale={{
        id: 'fixture-sale',
        saleNumber: 'SALE-FIXTURE-1',
        totalAmount: '450.00',
        status: 'COMPLETED',
        soldAt: MIDDAY_IST,
        customerName: null,
        patient: { patientCode: 'PAT-FIXTURE-1', firstName: 'Fixture', lastName: 'Patient' },
        items: [
          { quantity: 2, unitPrice: '150.00', lineTotal: '300.00', medicine: { brandName: 'Paracetamol 500mg', code: 'MED-001' } },
          { quantity: 1, unitPrice: '150.00', lineTotal: '150.00', medicine: { brandName: 'Vitamin C 500mg', code: 'MED-002' } },
        ],
      }}
    />,
  );

  return {
    'consultation-print-sheet.html': consultation,
    'bill-print-sheet.html': bill,
    'lab-report-print-sheet.html': labReport,
    'pharmacy-invoice-print-sheet.html': pharmacyInvoice,
  };
}

// esbuild bundles __dirname for ESM output as the outfile dir; resolve the
// repo docs dir relative to the ORIGINAL script location via cwd fallback.
function resolveOutDir(): string {
  const fromCwd = path.resolve(process.cwd(), 'docs', 'baselines', 'print-snapshots');
  const fromBundled = path.resolve(__dirname, '..', 'docs', 'baselines', 'print-snapshots');
  return fs.existsSync(path.dirname(fromCwd)) || fs.existsSync(path.dirname(fromBundled)) ? (fs.existsSync(path.dirname(fromCwd)) ? fromCwd : fromBundled) : fromCwd;
}

function main() {
  const verify = process.argv.includes('--verify');
  const outDir = resolveOutDir();
  const rendered = renderAll();
  let failures = 0;

  for (const [name, html] of Object.entries(rendered)) {
    const file = path.join(outDir, name);
    if (verify) {
      const stored = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
      if (stored !== html) {
        failures++;
        console.log(`CHANGED  ${name}${stored === null ? ' (missing baseline)' : ''}`);
      } else {
        console.log(`OK       ${name}`);
      }
    } else {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(file, html);
      console.log(`WROTE    ${name} (${html.length} bytes)`);
    }
  }

  if (verify && failures) {
    console.log(`\nFAIL: ${failures} print snapshot(s) differ from baseline. Frozen print designs must not change without explicit approval.`);
    process.exit(1);
  }
  if (verify) console.log('\nOK: all print snapshots match baseline.');
}

main();
