import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiFetch, setCsrfToken, SESSION_EXPIRED_EVENT } from '../services/api';
import { AuthUser, HospitalSettings } from '../types/auth';

export type LoginResult =
  | { requiresTotp: true; totpChallenge: string }
  | { requiresTotp: false };

interface AuthContextValue {
  user: AuthUser | null;
  hospital: HospitalSettings;
  loading: boolean;
  login: (username: string, password: string, rememberMe?: boolean) => Promise<LoginResult>;
  verifyTotp: (challenge: string, code: string, rememberMe?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  refreshHospital: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
  allowedPanels: Array<'LAB' | 'PHARMACY' | 'RECEPTION'>;
}

const DEFAULT_HOSPITAL: HospitalSettings = {
  hospitalName: 'CloudHospital',
  tagline: 'Hospital Management & Operations ERP',
  currencyCode: 'INR',
  currencySymbol: '₹',
  timezone: 'Asia/Kolkata',
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<AuthUser | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  const applyUser = useCallback((u: AuthUser | null) => {
    userRef.current = u;
    setUserState(u);
  }, []);
  const [hospital, setHospital] = useState<HospitalSettings>(DEFAULT_HOSPITAL);
  const [loading, setLoading] = useState(true);
  const lastAuthRefreshRef = useRef(0);

  const refreshHospital = useCallback(async () => {
    // /settings/hospital requires a session; never fire it logged-out.
    if (!userRef.current) return;
    try {
      const data = await apiFetch<HospitalSettings>('/settings/hospital');
      setHospital(data);
    } catch {
      // Keep default branding if backend is unreachable
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const data = await apiFetch<{ user: AuthUser; csrfToken?: string }>('/auth/me');
      if (data.csrfToken) setCsrfToken(data.csrfToken);
      applyUser(data.user);
      lastAuthRefreshRef.current = Date.now();
      return data.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setCsrfToken(null);
        applyUser(null);
        // Stamp even on 401: focus/visibility refreshes must not re-fire
        // /auth/me endlessly while logged out (console 401 spam).
        lastAuthRefreshRef.current = Date.now();
        return null;
      }
      // Transient/network/5xx: keep current user, still throttle retries.
      lastAuthRefreshRef.current = Date.now();
      return userRef.current;
    }
  }, [applyUser]);

  useEffect(() => {
    // No readable session cookie hint -> definitely logged out (fresh
    // browser or after logout); skip the /auth/me probe entirely so the
    // login page load stays free of a guaranteed 401 console error.
    const hasSessionHint = document.cookie
      .split(';')
      .some((c) => c.trim().startsWith('ch_csrf='));
    if (!hasSessionHint) {
      setLoading(false);
      return;
    }
    // Only check the session on mount; fetch hospital settings only when a
    // user is actually signed in (/settings/hospital requires a session,
    // so firing it logged-out just logs a guaranteed 401).
    refreshUser()
      .then((u) => {
        if (u) void refreshHospital();
      })
      .finally(() => {
        setLoading(false);
      });
  }, [refreshUser, refreshHospital]);

  useEffect(() => {
    const onSessionExpired = () => {
      setCsrfToken(null);
      applyUser(null);
      lastAuthRefreshRef.current = Date.now();
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onSessionExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onSessionExpired);
  }, [applyUser]);

  useEffect(() => {
    const refreshIfStale = () => {
      if (document.visibilityState === 'hidden') return;
      // Never probe /auth/me while logged out - guaranteed 401 per focus.
      if (!userRef.current) return;
      if (Date.now() - lastAuthRefreshRef.current < 60_000) return;
      void refreshUser();
    };
    const onVisibility = () => refreshIfStale();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refreshIfStale);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, [refreshUser]);

  const applySession = (data: { user: AuthUser; csrfToken?: string }) => {
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    applyUser(data.user);
    lastAuthRefreshRef.current = Date.now();
    void refreshHospital();
  };

  const login = async (username: string, password: string, rememberMe = false): Promise<LoginResult> => {
    const data = await apiFetch<{
      requiresTotp?: boolean;
      totpChallenge?: string;
      user?: AuthUser;
      csrfToken?: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, rememberMe }),
    });
    // Phase 3: enrolled accounts get a TOTP challenge instead of a session.
    if (data.requiresTotp && data.totpChallenge) {
      return { requiresTotp: true, totpChallenge: data.totpChallenge };
    }
    if (data.user) applySession({ user: data.user, csrfToken: data.csrfToken });
    return { requiresTotp: false };
  };

  const verifyTotp = async (challenge: string, code: string, rememberMe = false): Promise<void> => {
    const data = await apiFetch<{ user: AuthUser; csrfToken?: string }>('/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ challenge, code, rememberMe }),
    });
    applySession(data);
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      setCsrfToken(null);
      applyUser(null);
      lastAuthRefreshRef.current = Date.now();
    }
  };

  const hasPermission = (permission: string) => {
    if (!user) return false;
    return user.permissions.includes(permission);
  };

  const allowedPanels = useMemo<Array<'LAB' | 'PHARMACY' | 'RECEPTION'>>(() => {
    const roles = user?.roles ?? [];
    if (roles.some((r) => ['SUPER_ADMIN', 'HOSPITAL_MANAGER', 'ACCOUNTANT'].includes(r))) {
      return ['LAB', 'PHARMACY', 'RECEPTION'];
    }
    const panels: Array<'LAB' | 'PHARMACY' | 'RECEPTION'> = [];
    if (roles.includes('LAB_ADMIN')) panels.push('LAB');
    if (roles.some((r) => ['PHARMACIST', 'INVENTORY_MANAGER'].includes(r))) panels.push('PHARMACY');
    if (roles.includes('RECEPTIONIST')) panels.push('RECEPTION');
    return panels;
  }, [user?.roles]);

  return (
    <AuthContext.Provider
      value={{
        user,
        hospital,
        loading,
        login,
        verifyTotp,
        logout,
        refreshUser,
        refreshHospital,
        hasPermission,
        allowedPanels,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
