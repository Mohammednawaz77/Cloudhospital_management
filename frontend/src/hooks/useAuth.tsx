import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, setCsrfToken } from '../services/api';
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
  refreshUser: () => Promise<void>;
  refreshHospital: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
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
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hospital, setHospital] = useState<HospitalSettings>(DEFAULT_HOSPITAL);
  const [loading, setLoading] = useState(true);
  const lastAuthRefreshRef = useRef(0);

  const refreshHospital = useCallback(async () => {
    try {
      const data = await apiFetch<HospitalSettings>('/settings/hospital');
      setHospital(data);
    } catch {
      // Keep default branding if backend is unreachable
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: AuthUser; csrfToken?: string }>('/auth/me');
      if (data.csrfToken) setCsrfToken(data.csrfToken);
      setUser(data.user);
      lastAuthRefreshRef.current = Date.now();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setCsrfToken(null);
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    Promise.all([refreshUser(), refreshHospital()]).finally(() => {
      setLoading(false);
    });
  }, [refreshUser, refreshHospital]);

  useEffect(() => {
    const refreshIfStale = () => {
      if (document.visibilityState === 'hidden') return;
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
    setUser(data.user);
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
      setUser(null);
    }
  };

  const hasPermission = (permission: string) => {
    if (!user) return false;
    return user.permissions.includes(permission);
  };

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
