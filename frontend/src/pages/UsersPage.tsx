import React, { useEffect, useState } from 'react';
import { History, KeyRound, Plus, Shield, ShieldOff, Trash2, UserCheck, UserX, X, Edit } from 'lucide-react';
import { apiFetch } from '../services/api';
import { ConfirmDialog } from '../components/ui/Dialog';

interface RoleOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

interface UserRecord {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  mustChangePassword?: boolean;
  activeSessionsCount?: number;
  lastLoginAt: string | null;
  roles: Array<{ id: string; code: string; name: string }>;
  staff?: {
    id: string;
    employeeCode: string;
    jobTitle: string;
    department?: { id: string; name: string } | null;
  } | null;
}

interface ActivityEntry {
  id: string;
  action: string;
  entityType: string;
  ipAddress: string | null;
  createdAt: string;
}

export function UsersPage() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState('RECEPTIONIST');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resetBanner, setResetBanner] = useState<{
    username: string;
    tempPassword: string;
    mustChangePassword: boolean;
    expiresAt: string;
    copied?: boolean;
  } | null>(null);
  const [activityModal, setActivityModal] = useState<{
    username: string;
    items: ActivityEntry[];
  } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<UserRecord | null>(null);
  const [removing, setRemoving] = useState(false);
  const [editTarget, setEditTarget] = useState<UserRecord | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRoleCode, setEditRoleCode] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editing, setEditing] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [u, r] = await Promise.all([
        apiFetch<UserRecord[]>('/users'),
        apiFetch<RoleOption[]>('/users/roles'),
      ]);
      setUsers(u);
      setRoles(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          username,
          fullName,
          email,
          password,
          roleCode,
          mustChangePassword,
        }),
      });
      setShowCreate(false);
      setUsername('');
      setFullName('');
      setEmail('');
      setPassword('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (user: UserRecord) => {
    setError(null);
    try {
      await apiFetch(`/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleResetPassword = async (user: UserRecord) => {
    setError(null);
    try {
      const res = await apiFetch<{
        username: string;
        tempPassword: string;
        mustChangePassword: boolean;
        expiresAt: string;
      }>(`/users/${user.id}/reset-password`, { method: 'POST' });
      setResetBanner(res);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue reset token');
    }
  };

  const handleRevokeSessions = async (user: UserRecord) => {
    setError(null);
    try {
      await apiFetch(`/users/${user.id}/revoke-sessions`, { method: 'POST' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke sessions');
    }
  };

  const handleRemove = (user: UserRecord) => setRemoveTarget(user);

  const handleEdit = (user: UserRecord) => {
    setEditTarget(user);
    setEditUsername(user.username);
    setEditFullName(user.fullName);
    setEditEmail(user.email ?? '');
    setEditPhone(user.phone ?? '');
    setEditRoleCode(user.roles[0]?.code ?? '');
    setEditPassword('');
    setError(null);
  };

  const doEdit = async () => {
    if (!editTarget || editing) return;
    setEditing(true);
    setError(null);
    try {
      const body: Record<string, any> = {};
      if (editUsername !== editTarget.username) body.username = editUsername;
      if (editFullName !== editTarget.fullName) body.fullName = editFullName;
      if (editEmail !== (editTarget.email ?? '')) body.email = editEmail || undefined;
      if (editPhone !== (editTarget.phone ?? '')) body.phone = editPhone || undefined;
      if (editRoleCode !== editTarget.roles[0]?.code) body.roleCode = editRoleCode;
      if (editPassword) body.password = editPassword;

      if (Object.keys(body).length === 0) {
        setEditTarget(null);
        return;
      }

      await apiFetch(`/users/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    } finally {
      setEditing(false);
    }
  };

  const doRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    setError(null);
    try {
      await apiFetch(`/users/${removeTarget.id}`, { method: 'DELETE' });
      setRemoveTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove user');
    } finally {
      setRemoving(false);
    }
  };

  const handleViewActivity = async (user: UserRecord) => {
    setError(null);
    try {
      const items = await apiFetch<ActivityEntry[]>(`/users/${user.id}/activity`);
      setActivityModal({ username: user.username, items });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load activity');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">User Management</h1>
          <p className="text-sm text-slate-500">
            Manage hospital login accounts and role-based access control
          </p>
        </div>
        <button
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          New User
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {resetBanner && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">
              Temporary password issued for @{resetBanner.username}
            </span>
            <button
              onClick={() => setResetBanner(null)}
              className="text-amber-700 hover:text-amber-900"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-amber-800">
            Share this securely. The user must change it at next sign-in, and all
            active sessions were revoked.
          </p>
          <div className="flex items-center gap-2">
            <div className="font-mono text-sm bg-white px-3 py-2 rounded border border-amber-200 break-all flex-1">
              {resetBanner.tempPassword}
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(resetBanner.tempPassword);
                  setResetBanner((prev) => (prev ? { ...prev, copied: true } : prev));
                } catch {
                  /* clipboard unavailable */
                }
              }}
              className="shrink-0 px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              {resetBanner.copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Username *
            </label>
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. nurse01"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Full Name *
            </label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@cloudhospital.local"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Role *
            </label>
            <select
              value={roleCode}
              onChange={(e) => setRoleCode(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Temporary Password (min 8 chars) *
            </label>
            <input
              required
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={mustChangePassword}
                onChange={(e) => setMustChangePassword(e.target.checked)}
              />
              Require password change on first login
            </label>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 text-white text-sm font-semibold"
            >
              {submitting ? 'Saving...' : 'Create Account'}
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">Full Name</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Sessions</th>
              <th className="px-4 py-3">Last Login</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  Loading users...
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {u.username}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <div>{u.fullName}</div>
                    {u.staff?.department && (
                      <div className="text-[11px] text-slate-400">
                        {u.staff.department.name}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {u.roles.map((r) => (
                      <span
                        key={r.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-medical-50 text-medical-700 text-xs font-medium mr-1"
                      >
                        <Shield className="w-3 h-3" />
                        {r.name}
                      </span>
                    ))}
                  </td>
                  <td className="px-4 py-3 space-y-1">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        u.isActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {u.isActive ? 'Active' : 'Disabled'}
                    </span>
                    {u.mustChangePassword && (
                      <div className="text-[11px] text-amber-600 font-medium">
                        Temp password
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {u.activeSessionsCount ?? 0} active
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {u.lastLoginAt
                      ? new Date(u.lastLoginAt).toLocaleString()
                      : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                      <button
                        onClick={() => handleEdit(u)}
                        title="Edit user details"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        onClick={() => handleResetPassword(u)}
                        title="Issue single-use password reset token"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                        Reset
                      </button>
                      <button
                        onClick={() => handleRevokeSessions(u)}
                        title="Revoke active sessions"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <ShieldOff className="w-3.5 h-3.5 text-slate-600" />
                        Revoke
                      </button>
                      <button
                        onClick={() => handleViewActivity(u)}
                        title="View account activity"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <History className="w-3.5 h-3.5 text-medical-600" />
                        Activity
                      </button>
                      <button
                        onClick={() => toggleStatus(u)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {u.isActive ? (
                          <>
                            <UserX className="w-3.5 h-3.5 text-red-600" />
                            Disable
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Enable
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => handleRemove(u)}
                        title="Remove this user permanently"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {activityModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="px-5 py-4 border-b flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">
                Account Activity — @{activityModal.username}
              </h3>
              <button
                onClick={() => setActivityModal(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-slate-100 text-sm">
              {activityModal.items.length === 0 ? (
                <p className="text-slate-400 text-center py-6">No audit activity recorded.</p>
              ) : (
                activityModal.items.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-mono text-xs font-semibold text-medical-700">
                        {item.action}
                      </span>
                      <span className="text-xs text-slate-500 ml-2">
                        ({item.entityType})
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 text-right">
                      {new Date(item.createdAt).toLocaleString()}
                      {item.ipAddress ? ` • ${item.ipAddress}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md">
            <div className="px-5 py-4 border-b flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">Edit User — @{editTarget.username}</h3>
              <button
                onClick={() => setEditTarget(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void doEdit();
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Username *
                </label>
                <input
                  required
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Full Name *
                </label>
                <input
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="user@cloudhospital.local"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Phone
                </label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Role *
                </label>
                <select
                  value={editRoleCode}
                  onChange={(e) => setEditRoleCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  New Password (min 8 chars, leave blank to keep)
                </label>
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  minLength={8}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="submit"
                  disabled={editing}
                  className="px-4 py-2 rounded-lg bg-medical-600 hover:bg-medical-700 text-white text-sm font-semibold"
                >
                  {editing ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(o) => {
          if (!o && !removing) setRemoveTarget(null);
        }}
        title="Remove user?"
        message={
          removeTarget
            ? `Remove user @${removeTarget.username}? This disables the account and revokes all sessions. This cannot be undone from the UI.`
            : ''
        }
        confirmLabel="Remove user"
        danger
        busy={removing}
        onConfirm={() => void doRemove()}
      />
    </div>
  );
}
