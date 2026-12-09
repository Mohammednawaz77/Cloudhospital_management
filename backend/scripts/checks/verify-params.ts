import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // Check gender-specific tests
  const hb = await prisma.labTest.findUnique({
    where: { code: 'HB' },
    include: { parameters: true }
  });
  console.log('HB (Haemoglobin):', hb?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  const hdl = await prisma.labTest.findUnique({
    where: { code: 'HDL' },
    include: { parameters: true }
  });
  console.log('HDL:', hdl?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  const creat = await prisma.labTest.findUnique({
    where: { code: 'CREAT' },
    include: { parameters: true }
  });
  console.log('CREAT:', creat?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  // Check qualitative test
  const hiv = await prisma.labTest.findUnique({
    where: { code: 'HIV' },
    include: { parameters: true }
  });
  console.log('HIV:', hiv?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  // Check numeric range test
  const chol = await prisma.labTest.findUnique({
    where: { code: 'CHOL' },
    include: { parameters: true }
  });
  console.log('CHOL:', chol?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  // Check less-than test
  const tg = await prisma.labTest.findUnique({
    where: { code: 'TG' },
    include: { parameters: true }
  });
  console.log('TG:', tg?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  // Check greater-than test
  const egfr = await prisma.labTest.findUnique({
    where: { code: 'eGFR' },
    include: { parameters: true }
  });
  console.log('eGFR:', egfr?.parameters.map(p => ({ name: p.name, min: p.normalMin, max: p.normalMax, unit: p.unit, ref: p.referenceRange })));
  
  await prisma.$disconnect();
}

main();