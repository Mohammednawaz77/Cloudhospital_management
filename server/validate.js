export function requiredText(value, label, max) {
  const text = String(value ?? '').trim()
  if (!text) return { error: `Enter the ${label}.` }
  if (text.length > max) return { error: `The ${label} must be ${max} characters or fewer.` }
  return { value: text }
}

export function optionalText(value, label, max) {
  const text = String(value ?? '').trim()
  if (text.length > max) return { error: `The ${label} must be ${max} characters or fewer.` }
  return { value: text }
}

export function username(value) {
  const text = String(value ?? '').trim().toLowerCase()
  if (!/^[a-z0-9._-]{3,40}$/.test(text)) {
    return { error: 'Usernames use 3–40 letters, numbers, dots, hyphens, or underscores.' }
  }
  return { value: text }
}

export function password(value, label = 'password') {
  const text = String(value ?? '')
  if (text.length < 8) return { error: `The ${label} must be at least 8 characters.` }
  if (text.length > 100) return { error: `The ${label} must be 100 characters or fewer.` }
  return { value: text }
}

export function moneyToCents(value, label) {
  if (value === '' || value == null) return { error: `Enter the ${label}.` }
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0 || amount > 1000000) {
    return { error: `Enter a valid ${label}.` }
  }
  return { value: Math.round(amount * 100) }
}

export function optionalMoney(value, label) {
  if (value === '' || value == null) return { value: null }
  return moneyToCents(value, label)
}

export function normalizeMobile(value) {
  const raw = String(value ?? '').trim()
  const plus = raw.startsWith('+')
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return { error: 'Enter a valid mobile number (7–15 digits).' }
  return { value: (plus ? '+' : '') + digits }
}

export function likeContains(value) {
  return `%${String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
}

export function pageQuery(req, size = 25) {
  const raw = Number.parseInt(req.query.page, 10)
  const page = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 10000) : 1
  return { page, size, offset: (page - 1) * size, limit: size + 1 }
}

export function pageResult(rows, page, size) {
  return { items: rows.slice(0, size), page, hasMore: rows.length > size }
}

export function positiveInt(value, label) {
  const n = Number(value)
  if (!Number.isInteger(n) || n <= 0) return { error: `Choose a valid ${label}.` }
  return { value: n }
}

export function idParam(value) {
  const n = Number(value)
  if (!Number.isInteger(n) || n <= 0) return null
  return n
}
