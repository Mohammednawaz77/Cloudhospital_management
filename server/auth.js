import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import { db, loadUser } from './db.js'
import { fail } from './http.js'

const SESSION_MS = 12 * 60 * 60 * 1000
const failures = new Map()
const DUMMY_HASH = bcrypt.hashSync('not-a-real-account-password', 10)

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function cookies(req) {
  const out = {}
  const header = req.headers.cookie || ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim())
  }
  return out
}

function clientIp(req) {
  return req.socket?.remoteAddress || 'local'
}

function tooManyAttempts(ip) {
  const now = Date.now()
  const recent = (failures.get(ip) || []).filter((time) => now - time < 15 * 60 * 1000)
  failures.set(ip, recent)
  return recent.length >= 10
}

function recordFailure(ip) {
  const recent = failures.get(ip) || []
  recent.push(Date.now())
  failures.set(ip, recent)
}

export function publicSession(user) {
  const hospital = db.prepare('SELECT name, currency_label FROM hospital_settings WHERE id = 1').get()
  return {
    user: {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      roleName: user.role_name,
      doctorId: user.doctor_id,
      permissions: [...user.permissions].sort(),
    },
    hospital: {
      name: hospital?.name || '',
      currencyLabel: hospital?.currency_label || '',
    },
  }
}

function setCookie(res, token) {
  const maxAge = Math.floor(SESSION_MS / 1000)
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`)
}

function clearCookie(res) {
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0')
}

export function login(req, res) {
  const ip = clientIp(req)
  if (tooManyAttempts(ip)) return fail(res, 429, 'Too many sign-in attempts. Wait 15 minutes and try again.')

  const username = String(req.body?.username ?? '').trim().toLowerCase()
  const password = String(req.body?.password ?? '')
  const row = db.prepare(`
    SELECT u.id, u.password_hash, u.active
    FROM users u
    WHERE u.username = ?
  `).get(username)
  const matches = bcrypt.compareSync(password, row ? row.password_hash : DUMMY_HASH)
  if (!row || !matches) {
    recordFailure(ip)
    return fail(res, 401, 'Incorrect username or password.')
  }
  if (!row.active) return fail(res, 403, 'This account is disabled. Ask a Super Admin.')

  const user = loadUser(row.id)
  if (!user) return fail(res, 403, 'This account is disabled. Ask a Super Admin.')

  const token = crypto.randomBytes(32).toString('hex')
  const expires = new Date(Date.now() + SESSION_MS).toISOString()
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), user.id, expires)
  setCookie(res, token)
  failures.delete(ip)
  return res.json(publicSession(user))
}

export function logout(req, res) {
  const token = cookies(req).sid
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  clearCookie(res)
  return res.json({ ok: true })
}

export function requireAuth(req, res, next) {
  const token = cookies(req).sid
  if (!token) return fail(res, 401, 'Sign in required.')
  const session = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(hashToken(token))
  if (!session || session.expires_at < new Date().toISOString()) {
    if (session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
    clearCookie(res)
    return fail(res, 401, 'Sign in required.')
  }
  const user = loadUser(session.user_id)
  if (!user) {
    clearCookie(res)
    return fail(res, 401, 'Sign in required.')
  }
  req.user = user
  req.sessionToken = token
  return next()
}

export function requirePermission(...keys) {
  return (req, res, next) => {
    if (!req.user) return fail(res, 401, 'Sign in required.')
    const allowed = keys.some((key) => req.user.permissions.has(key))
    if (!allowed) return fail(res, 403, 'You do not have access to this action.')
    return next()
  }
}

export function changePassword(req, res) {
  const current = String(req.body?.currentPassword ?? '')
  const nextPassword = String(req.body?.newPassword ?? '')
  if (nextPassword.length < 8 || nextPassword.length > 100) {
    return fail(res, 400, 'The new password must be at least 8 characters.')
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id)
  if (!bcrypt.compareSync(current, row.password_hash)) return fail(res, 400, 'The current password is incorrect.')
  if (current === nextPassword) return fail(res, 400, 'Choose a different password.')
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(nextPassword, 10), req.user.id)
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id)
  clearCookie(res)
  return res.json({ ok: true })
}
