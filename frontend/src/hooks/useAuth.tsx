import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setCsrfToken } from '../services/api';
import { AuthUser, HospitalSettings } from '../types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  hospital: HospitalSettings;
  loading: boolean;
  login: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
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
    } catch {
      setCsrfToken(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    Promise.all([refreshUser(), refreshHospital()]).finally(() => {
      setLoading(false);
    });
  }, [refreshUser, refreshHospital]);

  const login = async (username: string, password: string, rememberMe = false) => {
    const data = await apiFetch<{ user: AuthUser; csrfToken?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, rememberMe }),
    });
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    setUser(data.user);
    void refreshHospital();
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
