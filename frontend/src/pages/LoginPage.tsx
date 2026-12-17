import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Building2, Lock, User, AlertCircle, CheckCircle2, ShieldCheck, KeyRound } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ApiError } from '../services/api';

export function LoginPage() {
  const { user, hospital, login, verifyTotp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const loggedOut = (location.state as { loggedOut?: boolean } | null)?.loggedOut;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [totpChallenge, setTotpChallenge] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (totpChallenge) {
        await verifyTotp(totpChallenge, totpCode.trim(), rememberMe);
        navigate('/', { replace: true });
        return;
      }
      const result = await login(username, password, rememberMe);
      if (result.requiresTotp) {
        setTotpChallenge(result.totpChallenge);
        setTotpCode('');
        return;
      }
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please ensure the backend is running.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden flex items-center justify-center bg-gradient-to-br from-navy-900 via-[#0B3B36] to-medical-700 p-4">
      <div aria-hidden className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-medical-400/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-sky-400/20 blur-3xl" />
      <div className="relative w-full max-w-md bg-white/95 backdrop-blur rounded-3xl shadow-2xl shadow-slate-950/30 border border-white/50 ring-1 ring-white/40 overflow-hidden">
        <div className="bg-gradient-to-r from-navy-900 via-[#0C3B36] to-medical-800 px-8 py-7 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-medical-500 flex items-center justify-center shadow-lg">
              <Building2 className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                {hospital.hospitalName || 'CloudHospital'}
              </h1>
              <p className="text-xs text-slate-300">
                {hospital.tagline || 'Hospital Management & Operations ERP'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {totpChallenge ? 'Two-Factor Verification' : 'Staff Sign In'}
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {totpChallenge
                ? 'Enter the 6-digit code from your authenticator app to finish signing in.'
                : 'Enter your assigned hospital credentials to continue.'}
            </p>
          </div>

          {loggedOut && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>You have been signed out successfully.</span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {totpChallenge ? (
            <div className="space-y-1.5">
              <label
                htmlFor="totpCode"
                className="block text-sm font-medium text-slate-700"
              >
                Verification Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="totpCode"
                  type="text"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="• • • • • •"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm tracking-[0.3em] focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
                />
              </div>
              <p className="flex items-center gap-1.5 text-xs text-slate-400 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-medical-600" />
                This account has two-factor authentication enabled.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="username"
                  className="block text-sm font-medium text-slate-700"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. admin01"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-slate-700"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
                  />
                </div>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={submitting || (totpChallenge ? totpCode.length !== 6 : false)}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-medical-600 to-medical-500 hover:from-medical-700 hover:to-medical-600 disabled:opacity-60 text-white font-semibold text-sm transition-all shadow-lg shadow-medical-600/25"
          >
            {submitting
              ? totpChallenge
                ? 'Verifying...'
                : 'Signing in...'
              : totpChallenge
                ? 'Verify & Sign In'
                : 'Sign In'}
          </button>

          {totpChallenge && (
            <button
              type="button"
              onClick={() => {
                setTotpChallenge(null);
                setTotpCode('');
                setError(null);
                setPassword('');
              }}
              className="w-full text-center text-xs text-slate-500 hover:text-medical-600 font-medium"
            >
              Back to sign in
            </button>
          )}

          <label className="flex items-center gap-2 text-sm text-slate-600 select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-medical-600 focus:ring-medical-500"
            />
            Remember me on this computer
          </label>

          <div className="text-center pt-1">
            <Link
              to="/reset-password"
              className="text-xs text-medical-600 hover:underline font-medium"
            >
              Have a one-time password reset token?
            </Link>
          </div>

          <p className="text-xs text-center text-slate-400">
            Authorized hospital personnel only. All actions are audited.
          </p>
        </form>
      </div>
    </div>
  );
}
