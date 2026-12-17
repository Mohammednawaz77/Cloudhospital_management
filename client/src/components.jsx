import { Component, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth.jsx'
import { HOME, NAV } from './roles.js'
import {
  IconAlert, IconBed, IconBox, IconCalendar, IconCheck, IconChevronLeft, IconFile, IconFlask,
  IconGrid, IconHospital, IconInfo, IconLogout, IconMenu, IconPill, IconReceipt, IconSearch,
  IconSettings, IconStethoscope, IconUserPlus, IconUsers, IconX,
} from './icons'

const NAV_ICONS = {
  '/admin': IconGrid,
  '/admin/hospital': IconSettings,
  '/admin/departments': IconHospital,
  '/admin/doctors': IconStethoscope,
  '/admin/employees': IconUsers,
  '/reception': IconGrid,
  '/reception/register': IconUserPlus,
  '/reception/search': IconSearch,
  '/reception/appointments': IconCalendar,
  '/doctor': IconGrid,
  '/doctor/patients': IconUsers,
  '/doctor/today': IconCalendar,
  '/lab': IconGrid,
  '/lab/orders': IconFlask,
  '/pharmacy': IconGrid,
  '/pharmacy/dispense': IconPill,
  '/inventory': IconGrid,
  '/inventory/stock': IconBox,
  '/inventory/suppliers': IconBox,
  '/billing': IconGrid,
  '/billing/bills': IconReceipt,
  '/billing/report': IconFile,
  '/ward': IconGrid,
  '/ward/board': IconBed,
}

function iconFor(to) {
  return NAV_ICONS[to] || IconGrid
}

export function Layout({ children }) {
  const { user, hospital, setSession } = useAuth()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const links = NAV[user.role] || []

  useEffect(() => { setOpen(false) }, [location.pathname])

  async function signOut() {
    try { await api('/api/auth/logout', { method: 'POST' }) } catch { /* ignore */ }
    setSession(null)
  }

  const current = links.find(([to]) => location.pathname === to || location.pathname.startsWith(to + '/'))
  const title = current ? current[1] : 'CloudHospital'
  const initials = (user.fullName || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  return (
    <div className={`app-shell${open ? ' nav-open' : ''}`}>
      <div className="nav-scrim no-print" onClick={() => setOpen(false)} />
      <aside className="sidebar no-print">
        <div className="sidebar-head">
          <div className="logo-mark"><IconHospitalMark /></div>
          <div className="logo-text">
            <b>CloudHospital</b>
            <small>{hospital.name || 'Staff system'}</small>
          </div>
        </div>
        <nav className="sidebar-nav">
          {links.map(([to, label], i) => {
            const Icon = iconFor(to)
            const firstOfGroup = i === 0 || !isRelated(links[i - 1][0], to)
            return (
              <div key={to}>
                {firstOfGroup && i !== 0 ? <div className="nav-group-label">Manage</div> : null}
                <NavLink to={to} end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                  <Icon /> <span>{label}</span>
                </NavLink>
              </div>
            )
          })}
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{initials}</div>
            <div className="meta">
              <b>{user.fullName}</b>
              <small>{user.roleName}</small>
            </div>
          </div>
          <NavLink to="/account" className="btn btn-block btn-sm">Account &amp; password</NavLink>
          <button className="btn btn-block btn-sm" type="button" onClick={signOut} style={{ marginTop: 8 }}>
            <IconLogout width={16} height={16} /> Sign out
          </button>
        </div>
      </aside>
      <div className="app-body">
        <header className="topbar no-print">
          <button className="icon-btn hamburger" type="button" aria-label="Menu" onClick={() => setOpen((v) => !v)}>
            <IconMenu />
          </button>
          <div className="crumbs">
            <small>{user.roleName}</small>
            <b>{title}</b>
          </div>
          <div className="spacer" />
          <div className="top-actions">
            <span className="avatar" title={user.fullName}>{initials}</span>
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}

function isRelated(a, b) {
  const root = (p) => '/' + p.split('/')[1]
  return root(a) === root(b)
}

function IconHospitalMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6v12M6 12h12" />
    </svg>
  )
}

export function Page({ title, intro, actions, children }) {
  return (
    <main className="page">
      <div className="page-head">
        <div className="titles">
          <h1>{title}</h1>
          {intro ? <p className="lede">{intro}</p> : null}
        </div>
        {actions ? <div className="head-actions">{actions}</div> : null}
      </div>
      {children}
    </main>
  )
}

export function Alert({ kind = 'error', children }) {
  if (!children) return null
  const Icon = kind === 'ok' ? IconCheck : kind === 'info' ? IconInfo : IconAlert
  return <div className={`alert alert-${kind}`} role="alert"><Icon width={18} height={18} />{children}</div>
}

export function Spinner({ size = 18 }) {
  return <span className="spinner" style={{ width: size, height: size }} />
}

export function Button({ variant = 'default', size, loading, block, icon: Icon, children, className = '', disabled, ...rest }) {
  const cls = [
    'btn',
    variant !== 'default' ? `btn-${variant}` : '',
    size ? `btn-${size}` : '',
    block ? 'btn-block' : '',
    className,
  ].filter(Boolean).join(' ')
  return (
    <button className={cls} disabled={disabled || loading} {...rest}>
      {loading ? <Spinner size={15} /> : Icon ? <Icon width={16} height={16} /> : null}
      {children}
    </button>
  )
}

export function Field({ label, required, hint, error, children, className = '' }) {
  return (
    <div className={`field${error ? ' invalid' : ''} ${className}`}>
      {label ? <label>{label}{required ? <span className="req">*</span> : null}</label> : null}
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  )
}

export function Badge({ status, children }) {
  const label = children || (status ? status.charAt(0).toUpperCase() + status.slice(1) : '')
  return <span className={`pill pill-${status}`}>{label}</span>
}

export function EmptyState({ icon: Icon, title, message, action }) {
  return (
    <div className="empty-state">
      {Icon ? <div className="es-icon"><Icon width={24} height={24} /></div> : null}
      {title ? <h3>{title}</h3> : null}
      {message ? <p>{message}</p> : null}
      {action}
    </div>
  )
}

export function LoadingState({ label = 'Loading…' }) {
  return <div className="loading-state"><Spinner /> <span className="muted">{label}</span></div>
}

export function Table({ head, children }) {
  return (
    <div className="table-wrap">
      <table>
        {head ? <thead><tr>{head.map((h, i) => <th key={i} className={h.num ? 'num' : ''}>{h.label}</th>)}</tr></thead> : null}
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Pager({ page, hasMore, onPage }) {
  return (
    <div className="pager">
      <Button size="sm" icon={IconChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="muted">Page {page}</span>
      <Button size="sm" disabled={!hasMore} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  )
}

export function Dialog({ title, children, footer, onClose, icon: Icon }) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="overlay no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="dialog" role="dialog" aria-modal="true">
        <div className="dialog-head">
          {Icon ? <Icon width={20} height={20} /> : null}
          <h3>{title}</h3>
          <button className="icon-btn" type="button" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close"><IconX width={18} height={18} /></button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer ? <div className="dialog-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

export function ConfirmDialog({ title = 'Are you sure?', message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, loading, onConfirm, onClose }) {
  return (
    <Dialog
      title={title}
      icon={danger ? IconAlert : undefined}
      onClose={onClose}
      footer={<>
        <Button onClick={onClose} disabled={loading}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </>}
    >
      <p style={{ margin: 0 }}>{message}</p>
    </Dialog>
  )
}

/* ---------- Toast system ---------- */
const ToastCtx = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const remove = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const push = useCallback((message, kind = 'info', ms = 4000) => {
    const id = Math.random().toString(36).slice(2)
    setToasts((list) => [...list, { id, message, kind }])
    if (ms) setTimeout(() => remove(id), ms)
  }, [remove])

  const value = useMemo(() => ({
    success: (m) => push(m, 'ok'),
    error: (m) => push(m, 'error', 6000),
    info: (m) => push(m, 'info'),
  }), [push])

  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-stack no-print">
        {toasts.map((t) => {
          const Icon = t.kind === 'ok' ? IconCheck : t.kind === 'error' ? IconAlert : IconInfo
          return (
            <div key={t.id} className={`toast toast-${t.kind}`} role="status">
              <Icon width={18} height={18} />
              <span>{t.message}</span>
              <button className="t-close" type="button" onClick={() => remove(t.id)} aria-label="Dismiss"><IconX width={15} height={15} /></button>
            </div>
          )
        })}
      </div>
    </ToastCtx.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastCtx)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error, info) {
    console.error('CloudHospital UI error:', error, info)
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>
          <h2 style={{ color: '#b42318' }}>Something broke on this page</h2>
          <pre style={{ whiteSpace: 'pre-wrap', background: '#fdecec', padding: 16, borderRadius: 8, overflow: 'auto' }}>
            {String(this.state.error?.stack || this.state.error?.message || this.state.error)}
          </pre>
          <button onClick={() => { this.setState({ error: null }) }} style={{ padding: '8px 14px', cursor: 'pointer' }}>Try again</button>
        </div>
      )
    }
    return this.props.children
  }
}

export function PatientPicker({ onSelect }) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedId, setSelectedId] = useState(null)

  async function search(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const data = await api(`/api/patients?q=${encodeURIComponent(query.trim())}`)
      setItems(data.items)
      if (!data.items.length) setError('No matching patients.')
    } catch (err) {
      setItems([])
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <form className="inline-form" onSubmit={search}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, mobile, or patient ID" aria-label="Search patients" />
        <Button type="submit" variant="primary" loading={busy}>Find</Button>
      </form>
      {error ? <p className="empty">{error}</p> : null}
      <ul className="pick-list">
        {items.map((patient) => (
          <li key={patient.id}>
            <button
              type="button"
              className={`btn ${selectedId === patient.id ? 'picked' : ''}`}
              onClick={() => { setSelectedId(patient.id); onSelect(patient) }}
            >
              {patient.fullName} · {patient.registrationNumber} · {patient.mobile}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}