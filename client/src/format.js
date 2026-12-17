export function money(cents, label = '') {
  const amount = (Number(cents || 0) / 100).toFixed(2)
  return label ? `${label} ${amount}` : amount
}

export function when(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function paymentLabel(status) {
  if (status === 'paid') return 'Paid'
  if (status === 'partial') return 'Partial'
  return 'Unpaid'
}

export function todayInput() {
  const date = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function ageLabel(patient) {
  if (patient.dateOfBirth) return `${patient.ageYears} years (born ${patient.dateOfBirth})`
  if (patient.ageYears == null) return '—'
  return `${patient.ageYears} years`
}
