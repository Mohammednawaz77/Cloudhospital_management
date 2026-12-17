import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { api } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [state, setState] = useState({ ready: false, session: null })

  useEffect(() => {
    let active = true
    api('/api/auth/me')
      .then((session) => {
        if (active) setState({ ready: true, session })
      })
      .catch(() => {
        if (active) setState({ ready: true, session: null })
      })
    return () => {
      active = false
    }
  }, [])

  const value = useMemo(() => ({
    ready: state.ready,
    user: state.session?.user || null,
    hospital: state.session?.hospital || { name: '', currencyLabel: '' },
    setSession(session) {
      setState({ ready: true, session })
    },
    setHospital(hospital) {
      setState((prev) => {
        if (!prev.session) return prev
        return { ...prev, session: { ...prev.session, hospital } }
      })
    },
    can(permission) {
      return !!state.session?.user?.permissions?.includes(permission)
    },
  }), [state])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
