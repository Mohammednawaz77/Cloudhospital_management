export function generateCode(prefix: string): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  const ms = String(now.getMilliseconds()).padStart(3, '0');
  return `${prefix}-${y}${m}${d}-${rand}${ms.slice(0, 2)}`;
}

export async function nextCode(
  client: { codeCounter: { upsert: (args: any) => Promise<{ value: number }> } },
  prefix: string,
): Promise<string> {
  const counter = await client.codeCounter.upsert({
    where: { prefix },
    update: { value: { increment: 1 } },
    create: { prefix, value: 1 },
  });
  return `${prefix}-${String(counter.value).padStart(4, '0')}`;
}