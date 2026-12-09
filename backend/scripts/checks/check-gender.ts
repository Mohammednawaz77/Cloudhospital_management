import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // Check all gender-specific tests
  const tests = await prisma.labTest.findMany({
    where: {
      OR: [
        { parameters: { some: { name: { contains: '(Male)' } } } },
        { parameters: { some: { name: { contains: '(Female)' } } } }
      ]
    },
    include: { parameters: true }
  });
  
  for (const test of tests) {
    console.log(`${test.code}: ${test.name}`);
    for (const param of test.parameters) {
      console.log(`  ${param.name}: min=${param.normalMin}, max=${param.normalMax}, unit=${param.unit}, ref=${param.referenceRange}`);
    }
  }
  
  await prisma.$disconnect();
}

main();