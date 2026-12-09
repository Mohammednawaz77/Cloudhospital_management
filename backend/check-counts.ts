import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const patientCount = await prisma.patient.count();
  const encounterCount = await prisma.encounter.count();
  const appointmentCount = await prisma.appointment.count();
  const invoiceCount = await prisma.invoice.count();
  const labOrderCount = await prisma.labOrder.count();
  const pharmacySaleCount = await prisma.pharmacySale.count();
  const medicineCount = await prisma.medicine.count();
  const labTestCount = await prisma.labTest.count();
  
  console.log('Patient: ' + patientCount);
  console.log('Encounter: ' + encounterCount);
  console.log('Appointment: ' + appointmentCount);
  console.log('Invoice: ' + invoiceCount);
  console.log('LabOrder: ' + labOrderCount);
  console.log('PharmacySale: ' + pharmacySaleCount);
  console.log('Medicine: ' + medicineCount);
  console.log('LabTest: ' + labTestCount);
  
  await prisma.$disconnect();
}

main();