import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const labCategoryCount = await prisma.labCategory.count();
  const labTestCount = await prisma.labTest.count();
  const labTestParameterCount = await prisma.labTestParameter.count();
  
  console.log('LabCategory: ' + labCategoryCount);
  console.log('LabTest: ' + labTestCount);
  console.log('LabTestParameter: ' + labTestParameterCount);
  
  // Show categories with test counts
  const categories = await prisma.labCategory.findMany({
    include: { _count: { select: { tests: true } } }
  });
  for (const c of categories) {
    console.log(`  ${c.name}: ${c._count.tests} tests`);
  }
  
  await prisma.$disconnect();
}

main();