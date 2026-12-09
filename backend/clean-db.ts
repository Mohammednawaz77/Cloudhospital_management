import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Starting database cleanup...');

  // Delete in reverse dependency order to respect foreign keys
  await prisma.payment.deleteMany();
  console.log('Deleted payments');

  await prisma.invoiceItem.deleteMany();
  console.log('Deleted invoice items');

  await prisma.invoice.deleteMany();
  console.log('Deleted invoices');

  await prisma.pharmacySaleItem.deleteMany();
  console.log('Deleted pharmacy sale items');

  await prisma.pharmacySale.deleteMany();
  console.log('Deleted pharmacy sales');

  await prisma.prescriptionItem.deleteMany();
  await prisma.prescription.deleteMany();
  console.log('Deleted prescriptions');

  await prisma.labOrderItem.deleteMany();
  await prisma.labOrder.deleteMany();
  console.log('Deleted lab orders');

  await prisma.consultation.deleteMany();
  console.log('Deleted consultations');

  await prisma.encounter.deleteMany();
  console.log('Deleted encounters');

  await prisma.appointment.deleteMany();
  console.log('Deleted appointments');

  await prisma.stockMovement.deleteMany();
  await prisma.medicineBatch.deleteMany();
  console.log('Deleted stock movements and batches');

  await prisma.patient.deleteMany();
  console.log('Deleted patients');

  // Reset sequences for sequential IDs
  console.log('Resetting sequences...');
  await prisma.$executeRaw`ALTER SEQUENCE "Patient_id_seq" RESTART WITH 1;`;
  await prisma.$executeRaw`ALTER SEQUENCE "Encounter_id_seq" RESTART WITH 1;`;
  await prisma.$executeRaw`ALTER SEQUENCE "Appointment_id_seq" RESTART WITH 1;`;
  await prisma.$executeRaw`ALTER SEQUENCE "Invoice_id_seq" RESTART WITH 1;`;
  await prisma.$executeRaw`ALTER SEQUENCE "LabOrder_id_seq" RESTART WITH 1;`;
  await prisma.$executeRaw`ALTER SEQUENCE "PharmacySale_id_seq" RESTART WITH 1;`;

  console.log('Cleanup completed successfully!');
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});