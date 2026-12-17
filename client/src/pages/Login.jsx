import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Button, Field } from '../components.jsx'
import { IconLock } from '../icons'

export function Login() {
  const { setSession } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!username.trim() || !password) {
      setError('Enter your username and password.')
      return
    }
    setBusy(true)
    try {
      const session = await api('/api/auth/login', { method: 'POST', body: { username, password } })
      setSession(session)
    } catch (err) {
      setError(err.message || 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <div className="login-aside">
        <div className="la-brand">
          <div className="logo-mark">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 6v12M6 12h12" /></svg>
          </div>
          CloudHospital
        </div>
        <div>
          <h2>Care that runs smoothly, for everyone.</h2>
          <p>One calm workspace for reception, doctors, labs, pharmacy, wards and accounts.</p>
        </div>
        <div className="muted" style={{ color: '#cfe0f2', fontSize: '0.85rem' }}>Secure staff access only</div>
      </div>
      <div className="login-main">
        <form className="login-card card card-pad-lg" onSubmit={submit}>
          <div className="lc-head">
            <h1>Staff sign in</h1>
            <p>Use the account provided by your administrator.</p>
          </div>
          <div className="form">
            {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
            <Field label="Username" required>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
                placeholder="e.g. admin"
              />
            </Field>
            <Field label="Password" required>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Your password"
              />
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={busy} icon={IconLock}>
              Sign in
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}