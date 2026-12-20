const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function threeDigits(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest > 0) parts.push(twoDigits(rest));
  return parts.join(' ');
}

/** Indian numbering system: ... crore, lakh, thousand, hundred. */
export function amountInWords(amount: number): string {
  if (!Number.isFinite(amount)) return 'Zero';
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  const groups: Array<[number, string]> = [
    [10000000, 'Crore'],
    [100000, 'Lakh'],
    [1000, 'Thousand'],
    [100, 'Hundred'],
  ];

  const parts: string[] = [];
  let remaining = rupees;
  for (const [div, label] of groups) {
    const qty = Math.floor(remaining / div);
    if (qty > 0) {
      if (div === 100) parts.push(`${twoDigits(qty)} ${label}`);
      else parts.push(`${threeDigits(qty)} ${label}`);
      remaining %= div;
    }
  }
  if (parts.length === 0 && rupees > 0) parts.push(twoDigits(rupees));
  if (parts.length === 0) parts.push('Zero');

  const result = `${parts.join(' ')} Rupees`;
  return amount < 0 ? `Negative ${result}` : result;
}

export function formatAmountInWords(amount: number): string {
  const paise = Math.round((Math.abs(amount) - Math.floor(Math.abs(amount))) * 100);
  const base = amountInWords(amount);
  if (paise === 0) return base;
  return `${base} and ${twoDigits(paise)} Paise`;
}