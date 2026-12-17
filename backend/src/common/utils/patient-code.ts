export async function nextPatientCode(client: any): Promise<string> {
  const existing = await client.patient.findMany({
    where: { patientCode: { startsWith: 'PAT-' } },
    select: { patientCode: true },
  });
  let max = 0;
  for (const p of existing) {
    const m = /^PAT-(\d+)$/.exec(p.patientCode);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  let n = max + 1;
  let code = `PAT-${String(n).padStart(3, '0')}`;
  while (await client.patient.findFirst({ where: { patientCode: code }, select: { id: true } })) {
    n += 1;
    code = `PAT-${String(n).padStart(3, '0')}`;
  }
  return code;
}