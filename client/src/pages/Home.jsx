import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Button, Field, Page, useToast } from '../components.jsx'
import { HOME_COPY } from '../roles.js'
import {
  IconBed, IconBox, IconCalendar, IconEye, IconFile, IconFlask, IconHospital,
  IconLock, IconPill, IconReceipt, IconSearch, IconSettings, IconStethoscope,
  IconUserPlus, IconUsers,
} from '../icons'

const ICONS = {
  '/admin/hospital': IconHospital,
  '/admin/departments': IconHospital,
  '/admin/doctors': IconStethoscope,
  '/admin/employees': IconUsers,
  '/reception/register': IconUserPlus,
  '/reception/search': IconSearch,
  '/reception/appointments': IconCalendar,
  '/doctor/patients': IconUsers,
  '/doctor/today': IconCalendar,
  '/lab/orders': IconFlask,
  '/pharmacy/dispense': IconPill,
  '/inventory/stock': IconBox,
  '/inventory/suppliers': IconBox,
  '/billing/bills': IconReceipt,
  '/billing/report': IconFile,
  '/ward/board': IconBed,
}

export function RoleHome() {
  const { user } = useAuth()
  const copy = HOME_COPY[user.role] || { title: user.roleName, intro: '', cards: [] }
  return (
    <Page title={copy.title} intro={copy.intro}>
      <div className="grid">
        {copy.cards.map(([to, title, text]) => {
          const Icon = ICONS[to] || IconEye
          return (
            <Link key={to} to={to} className="card shortcut">
              <div className="sc-icon"><Icon width={22} height={22} /></div>
              <h3>{title}</h3>
              <p>{text}</p>
            </Link>
          )
        })}
      </div>
    </Page>
  )
}

export function Account() {
  const { user, setSession } = useAuth()
  const toast = useToast()
  const [currentPassword, setCurrent] = useState('')
  const [newPassword, setNew] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (newPassword.length < 8) { setError('The new password must be at least 8 characters.'); return }
    if (newPassword !== confirm) { setError('The new passwords do not match.'); return }
    setBusy(true)
    try {
      await api('/api/auth/password', { method: 'POST', body: { currentPassword, newPassword } })
      toast.success('Password changed. Please sign in again.')
      setTimeout(() => setSession(null), 600)
    } catch (err) {
      setError(err.message || 'Could not change the password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title="Account" intro="Update your sign-in password.">
      <div className="card" style={{ maxWidth: 460 }}>
        <div className="row" style={{ marginBottom: 16 }}>
          <div className="avatar">{user.fullName?.[0] || '?'}</div>
          <div>
            <b>{user.fullName}</b>
            <div className="muted" style={{ fontSize: '0.86rem' }}>@{user.username} · {user.roleName}</div>
          </div>
        </div>
        <form className="form" onSubmit={submit}>
          {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
          <Field label="Current password" required>
            <input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="New password" required hint="At least 8 characters.">
            <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} />
          </Field>
          <Field label="Confirm new password" required>
            <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" loading={busy} icon={IconLock}>Change password</Button>
        </form>
      </div>
    </Page>
  )
}