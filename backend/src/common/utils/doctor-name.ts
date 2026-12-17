export function formatDoctorName(firstName?: string | null, lastName?: string | null): string {
  const full = `${firstName ?? ''} ${lastName ?? ''}`.trim();
  if (!full) return '';
  return /^dr\.?\s/i.test(full) ? full : `Dr. ${full}`;
}