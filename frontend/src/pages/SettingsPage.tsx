import React, { useEffect, useRef, useState } from 'react';
import { Save, ShieldCheck, ShieldOff } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { HospitalSettings } from '../types/auth';

export function SettingsPage() {
  const { hospital, refreshHospital, user, refreshUser } = useAuth();
  const [form, setForm] = useState<HospitalSettings>(hospital);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canManageTotp = Boolean(
    user?.roles.includes('SUPER_ADMIN') || user?.roles.includes('ACCOUNTANT'),
  );
  const [setupData, setSetupData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [enableCode, setEnableCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);
  const [totpMessage, setTotpMessage] = useState<string | null>(null);

  const startTotpSetup = async () => {
    setTotpBusy(true);
    setTotpError(null);
    setTotpMessage(null);
    try {
      const data = await apiFetch<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup', {
        method: 'POST',
      });
      setSetupData(data);
      setEnableCode('');
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Failed to start two-factor setup');
    } finally {
      setTotpBusy(false);
    }
  };

  const enableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpBusy(true);
    setTotpError(null);
    try {
      await apiFetch('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: enableCode.trim() }),
      });
      setSetupData(null);
      setEnableCode('');
      setTotpMessage('Two-factor authentication is enabled. You will be asked for a code at your next sign-in.');
      await refreshUser();
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Failed to enable two-factor authentication');
    } finally {
      setTotpBusy(false);
    }
  };

  const cancelTotpSetup = () => {
    // Abandon local setup only. The pending secret stays inactive
    // (totpEnabled remains false) and is overwritten by the next setup.
    setSetupData(null);
    setEnableCode('');
    setTotpError(null);
  };

  const disableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpBusy(true);
    setTotpError(null);
    setTotpMessage(null);
    try {
      await apiFetch('/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword, code: disableCode.trim() }),
      });
      setDisablePassword('');
      setDisableCode('');
      setTotpMessage('Two-factor authentication has been disabled.');
      await refreshUser();
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Failed to disable two-factor authentication');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select an image file.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 256;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        setForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    setForm(hospital);
  }, [hospital]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await apiFetch('/settings/hospital', {
        method: 'PATCH',
        body: JSON.stringify({
          hospitalName: form.hospitalName,
          tagline: form.tagline || '',
          registrationNumber: form.registrationNumber || '',
          addressLine1: form.addressLine1 || '',
          addressLine2: form.addressLine2 || '',
          city: form.city || '',
          state: form.state || '',
          postalCode: form.postalCode || '',
          country: form.country || 'India',
          phone: form.phone || '',
          email: form.email || '',
          website: form.website || '',
          logoUrl: form.logoUrl || '',
          currencyCode: form.currencyCode || 'INR',
          currencySymbol: form.currencySymbol || '₹',
          timezone: form.timezone || 'Asia/Kolkata',
        }),
      });
      await refreshHospital();
      setMessage('Hospital settings saved to PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Hospital Settings</h1>
        <p className="text-sm text-slate-500">
          Configure hospital identity, address, and PDF/invoice branding
        </p>
      </div>

      {message && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Hospital Name *
            </label>
            <input
              required
              value={form.hospitalName || ''}
              onChange={(e) => setForm({ ...form, hospitalName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Tagline
            </label>
            <input
              value={form.tagline || ''}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Registration Number
            </label>
            <input
              value={form.registrationNumber || ''}
              onChange={(e) =>
                setForm({ ...form, registrationNumber: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Phone *
            </label>
            <input
              required
              value={form.phone || ''}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Address Line 1 *
            </label>
            <input
              required
              value={form.addressLine1 || ''}
              onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              City *
            </label>
            <input
              required
              value={form.city || ''}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              State *
            </label>
            <input
              required
              value={form.state || ''}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Postal Code *
            </label>
            <input
              required
              value={form.postalCode || ''}
              onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Currency Symbol *
            </label>
            <input
              required
              value={form.currencySymbol || '₹'}
              onChange={(e) =>
                setForm({ ...form, currencySymbol: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Hospital Logo
            </label>
            <div className="flex items-center gap-4">
              {form.logoUrl ? (
                <img
                  src={form.logoUrl}
                  alt="Hospital logo preview"
                  className="w-16 h-16 object-contain rounded border border-slate-200 bg-white"
                />
              ) : (
                <div className="w-16 h-16 rounded border border-dashed border-slate-300 bg-slate-50" />
              )}
              <div className="flex flex-col gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLogoChange}
                  className="text-sm"
                />
                {form.logoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ ...form, logoUrl: '' });
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="text-xs text-red-600 hover:text-red-700 font-medium self-start"
                  >
                    Remove logo
                  </button>
                )}
                <p className="text-xs text-slate-400">PNG or JPG, under 1.5 MB.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 text-white text-sm font-semibold"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {canManageTotp && (
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-medical-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-semibold text-slate-900">Two-Factor Authentication</h2>
              <p className="text-sm text-slate-500">
                {user?.totpEnabled
                  ? 'Enabled for this account. A 6-digit authenticator code is required after your password at sign-in.'
                  : 'Not enabled. Add an authenticator app code at sign-in for extra protection (required for SUPER_ADMIN and ACCOUNTANT accounts).'}
              </p>
            </div>
          </div>

          {totpError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{totpError}</div>
          )}
          {totpMessage && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{totpMessage}</div>
          )}

          {!user?.totpEnabled && !setupData && (
            <button
              type="button"
              onClick={() => void startTotpSetup()}
              disabled={totpBusy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              <ShieldCheck className="w-4 h-4" />
              {totpBusy ? 'Starting setup…' : 'Set up two-factor authentication'}
            </button>
          )}

          {!user?.totpEnabled && setupData && (
            <form onSubmit={enableTotp} className="space-y-3 rounded-xl border border-medical-100 bg-medical-50/50 p-4">
              <p className="text-sm text-slate-700">
                Add this secret key to your authenticator app (Google Authenticator, Authy, etc.), then enter the
                6-digit code it shows to finish enabling:
              </p>
              <code className="block select-all rounded-lg bg-white border border-medical-100 px-3 py-2 text-sm font-mono tracking-widest text-slate-900">
                {setupData.secret}
              </code>
              <div>
                <label htmlFor="totp-enable-code" className="block text-xs font-medium text-slate-600 mb-1">
                  Verification code *
                </label>
                <input
                  id="totp-enable-code"
                  required
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={enableCode}
                  onChange={(e) => setEnableCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full sm:w-64 px-3 py-2 rounded-lg border border-slate-300 text-sm tracking-[0.3em]"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={totpBusy || enableCode.length !== 6}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {totpBusy ? 'Enabling…' : 'Enable two-factor authentication'}
                </button>
                <button
                  type="button"
                  onClick={cancelTotpSetup}
                  disabled={totpBusy}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel setup
                </button>
              </div>
            </form>
          )}

          {user?.totpEnabled && (
            <form onSubmit={disableTotp} className="space-y-3 rounded-xl border border-red-100 bg-red-50/40 p-4">
              <p className="text-sm text-slate-700">
                To disable, confirm your current password and enter the current authenticator code.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="totp-disable-password" className="block text-xs font-medium text-slate-600 mb-1">
                    Current password *
                  </label>
                  <input
                    id="totp-disable-password"
                    required
                    type="password"
                    autoComplete="current-password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="totp-disable-code" className="block text-xs font-medium text-slate-600 mb-1">
                    Authenticator code *
                  </label>
                  <input
                    id="totp-disable-code"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={disableCode}
                    onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm tracking-[0.3em]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={totpBusy || disableCode.length !== 6 || !disablePassword}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                <ShieldOff className="w-4 h-4" />
                {totpBusy ? 'Disabling…' : 'Disable two-factor authentication'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
