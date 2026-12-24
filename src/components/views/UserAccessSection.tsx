import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  addAuthorizedUser,
  bulkUpdateUsers,
  removeAuthorizedUser,
  subscribeAuthorizedGroups,
  subscribeAuthorizedUsers,
  updateAuthorizedUser,
} from '../../services/accessService';
import {
  type AuthorizedGroupRecord,
  type AuthorizedUserRecord,
  canAssumeIdentity,
  type EffectiveUserAccess,
  MAX_DEPARTMENT_NAME_LENGTH,
  MAX_DEPARTMENTS,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_EMAIL_LENGTH,
  normalizeEmail,
  PRIMARY_OWNER_EMAIL,
  type UserRole,
} from '../../utils/accessControl';
import {GoogleGroupsAccessSection} from './GoogleGroupsAccessSection';

interface UserAccessSectionProps {
  currentUserEmail: string;
  realUserEmail: string;
  realAccess: EffectiveUserAccess;
  isImpersonating?: boolean;
  onImpersonateUser?: (user: AuthorizedUserRecord) => {ok: boolean; error?: string};
  availableDepartments: string[];
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
}

function readableError(err: unknown): string {
  if (!(err instanceof Error)) return 'Unable to save changes. Please try again.';
  try {
    const parsed = JSON.parse(err.message) as {error?: string};
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied while saving to Firestore. Verify you are signed in as an admin.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message;
}

export const UserAccessSection: React.FC<UserAccessSectionProps> = ({
  currentUserEmail,
  realUserEmail,
  realAccess,
  isImpersonating = false,
  onImpersonateUser,
  availableDepartments,
}) => {
  const [users, setUsers] = useState<AuthorizedUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groups, setGroups] = useState<AuthorizedGroupRecord[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsLoadError, setGroupsLoadError] = useState<string | null>(null);

  // Add user form state
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [newAllDepts, setNewAllDepts] = useState(false);
  const [newDepts, setNewDepts] = useState<string[]>([]);
  const [customDeptDraft, setCustomDeptDraft] = useState('');
  const [extraDepartments, setExtraDepartments] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Edit / remove state
  const [searchQuery, setSearchQuery] = useState('');
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editAllDepts, setEditAllDepts] = useState(false);
  const [editDepts, setEditDepts] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(null);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);

  // Bulk selection & actions state
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [bulkPanel, setBulkPanel] = useState<
    null | 'group' | 'role' | 'add_depts' | 'remove_depts' | 'remove_users'
  >(null);
  const [bulkGroupTarget, setBulkGroupTarget] = useState('');
  const [bulkRoleTarget, setBulkRoleTarget] = useState<UserRole>('user');
  const [bulkDeptSelection, setBulkDeptSelection] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    const unsubscribe = subscribeAuthorizedUsers(
      (nextUsers) => {
        setUsers(nextUsers);
        setLoading(false);
      },
      (err) => {
        setLoadError(readableError(err));
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    setGroupsLoading(true);
    setGroupsLoadError(null);
    const unsubscribe = subscribeAuthorizedGroups(
      (nextGroups) => {
        setGroups(nextGroups);
        setGroupsLoading(false);
      },
      (err) => {
        setGroupsLoadError(readableError(err));
        setGroupsLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  const allDepartmentOptions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (dept: string) => {
      const clean = dept.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    availableDepartments.forEach(add);
    extraDepartments.forEach(add);
    users.forEach((u) => u.departments.forEach(add));
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [availableDepartments, extraDepartments, users]);

  const toggleDept = (list: string[], setList: (next: string[]) => void, dept: string) => {
    const exists = list.some((d) => d.toLowerCase() === dept.toLowerCase());
    if (exists) {
      setList(list.filter((d) => d.toLowerCase() !== dept.toLowerCase()));
    } else if (list.length < MAX_DEPARTMENTS) {
      setList([...list, dept]);
    }
  };

  const handleAddCustomDept = (target: 'new' | 'edit') => {
    const clean = customDeptDraft.trim().slice(0, MAX_DEPARTMENT_NAME_LENGTH);
    if (!clean) return;
    if (!allDepartmentOptions.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      setExtraDepartments((prev) => [...prev, clean]);
    }
    if (target === 'new') {
      if (!newDepts.some((d) => d.toLowerCase() === clean.toLowerCase())) {
        setNewDepts((prev) => [...prev, clean].slice(0, MAX_DEPARTMENTS));
      }
    } else if (!editDepts.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      setEditDepts((prev) => [...prev, clean].slice(0, MAX_DEPARTMENTS));
    }
    setCustomDeptDraft('');
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isImpersonating) return;
    setFormError(null);
    setFormSuccess(null);
    setSubmitting(true);
    try {
      const normalized = normalizeEmail(newEmail);
      await addAuthorizedUser({
        email: normalized,
        displayName: newName,
        role: newRole,
        allDepartments: newAllDepts,
        departments: newDepts,
      });
      setFormSuccess(`Added ${normalized}. They can now sign in with Google Workspace.`);
      setNewEmail('');
      setNewName('');
      setNewRole('user');
      setNewAllDepts(false);
      setNewDepts([]);
    } catch (err) {
      setFormError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (u: AuthorizedUserRecord) => {
    setListError(null);
    setConfirmRemoveEmail(null);
    setEditingEmail(u.email);
    setEditName(u.displayName);
    setEditRole(u.role);
    setEditAllDepts(u.allDepartments);
    setEditDepts([...u.departments]);
  };

  const handleSaveEdit = async (email: string) => {
    setListError(null);
    setSavingEdit(true);
    try {
      await updateAuthorizedUser(email, {
        displayName: editName,
        role: editRole,
        allDepartments: editAllDepts,
        departments: editDepts,
      });
      setEditingEmail(null);
    } catch (err) {
      setListError(readableError(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmRemove = async (email: string) => {
    setListError(null);
    setRemovingEmail(email);
    try {
      await removeAuthorizedUser(email);
      setConfirmRemoveEmail(null);
      if (editingEmail === email) setEditingEmail(null);
    } catch (err) {
      setListError(readableError(err));
    } finally {
      setRemovingEmail(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.departments.some((d) => d.toLowerCase().includes(q)) ||
        (u.sourceGroup ? u.sourceGroup.toLowerCase().includes(q) : false) ||
        u.role.includes(q)
    );
  }, [users, searchQuery]);

  const normalizedCaller = normalizeEmail(currentUserEmail);
  const normalizedRealCaller = normalizeEmail(realUserEmail);

  const validSelectedEmails = useMemo(() => {
    const existingSet = new Set(users.map((u) => u.email));
    return selectedEmails.filter((email) => existingSet.has(email));
  }, [selectedEmails, users]);

  const anySelectedInGroup = useMemo(
    () =>
      users.some(
        (u) => validSelectedEmails.includes(u.email) && Boolean(u.sourceGroup)
      ),
    [users, validSelectedEmails]
  );

  const allVisibleSelected =
    filteredUsers.length > 0 &&
    filteredUsers.every((u) => validSelectedEmails.includes(u.email));

  const formatBulkSummary = (
    verb: string,
    res: {
      affected: number;
      skippedProtected: number;
      skippedEmptyDepartments: number;
      skippedUnchanged: number;
    }
  ): string => {
    const extras: string[] = [];
    if (res.skippedProtected > 0) extras.push(`${res.skippedProtected} protected skipped`);
    if (res.skippedEmptyDepartments > 0) {
      extras.push(`${res.skippedEmptyDepartments} skipped (must keep at least 1 department)`);
    }
    if (res.skippedUnchanged > 0) extras.push(`${res.skippedUnchanged} unchanged`);
    return `${verb}: ${res.affected} user(s) updated${extras.length ? ` · ${extras.join(' · ')}` : ''}.`;
  };

  const runBulkAction = async (
    label: string,
    action: Parameters<typeof bulkUpdateUsers>[2],
    clearSelectionAfter = false
  ) => {
    if (isImpersonating || validSelectedEmails.length === 0) return;
    setListError(null);
    setBulkNotice(null);
    setBulkBusy(true);
    try {
      const res = await bulkUpdateUsers(validSelectedEmails, users, action);
      setBulkNotice(formatBulkSummary(label, res));
      setBulkPanel(null);
      setBulkDeptSelection([]);
      if (clearSelectionAfter) {
        setSelectedEmails([]);
      }
    } catch (err) {
      setListError(readableError(err));
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-sm font-display font-semibold text-md-on-surface">
          Users &amp; Department Access
        </h3>
        <p className="text-xs text-md-on-surface-variant leading-relaxed">
          Only explicitly approved Google Workspace accounts and members synced from configured
          Google Groups can sign in. Assign roles and departments individually, manage users as a
          group, or select multiple users below for bulk permission updates.
        </p>
      </div>

      {/* Google Groups Section */}
      <GoogleGroupsAccessSection
        realUserEmail={realUserEmail}
        isImpersonating={isImpersonating}
        groups={groups}
        loading={groupsLoading}
        loadError={groupsLoadError}
        users={users}
        allDepartmentOptions={allDepartmentOptions}
        onAddExtraDepartment={(dept) => {
          if (!allDepartmentOptions.some((d) => d.toLowerCase() === dept.toLowerCase())) {
            setExtraDepartments((prev) => [...prev, dept]);
          }
        }}
      />

      {/* Add User Form */}
      <form
        onSubmit={handleCreateUser}
        className={`p-4 sm:p-5 rounded-2xl border border-md-outline-variant/60 bg-md-surface-low space-y-4 ${
          isImpersonating ? 'opacity-60' : ''
        }`}
      >
        <fieldset disabled={isImpersonating} className="space-y-4 min-w-0 border-0 p-0 m-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-md-on-surface">
          <UserPlus className="w-4 h-4 text-md-primary shrink-0" />
          <span>Add approved user</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="add-user-email"
              className="block text-xs font-medium text-md-on-surface-variant"
            >
              Google Workspace email
            </label>
            <input
              id="add-user-email"
              type="email"
              required
              maxLength={MAX_EMAIL_LENGTH}
              value={newEmail}
              onChange={(e) => {
                setNewEmail(e.target.value);
                if (formError) setFormError(null);
                if (formSuccess) setFormSuccess(null);
              }}
              placeholder="name@cccfpd.org"
              className="w-full px-3 py-2 text-xs bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="add-user-name"
              className="block text-xs font-medium text-md-on-surface-variant"
            >
              Display name (optional)
            </label>
            <input
              id="add-user-name"
              type="text"
              maxLength={MAX_DISPLAY_NAME_LENGTH}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Jordan Lee"
              className="w-full px-3 py-2 text-xs bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-md-on-surface-variant">Role</span>
            <div
              role="group"
              aria-label="New user role"
              className="inline-flex w-full rounded-full p-1 bg-md-surface-container border border-md-outline-variant/60"
            >
              {(['user', 'admin'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setNewRole(r);
                    setNewAllDepts(r === 'admin');
                  }}
                  className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    newRole === r
                      ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  {r === 'admin' ? 'Admin' : 'Standard User'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-md-on-surface-variant">
              Department access
            </span>
            <div
              role="group"
              aria-label="New user department scope"
              className="inline-flex w-full rounded-full p-1 bg-md-surface-container border border-md-outline-variant/60"
            >
              <button
                type="button"
                onClick={() => setNewAllDepts(false)}
                className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                  !newAllDepts
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Specific
              </button>
              <button
                type="button"
                onClick={() => setNewAllDepts(true)}
                className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                  newAllDepts
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                All Departments
              </button>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-md-on-surface-variant leading-relaxed">
          Admins default to all departments and can manage Settings. Standard users are limited to
          their assigned departments across all dashboard filters.
        </p>

        {!newAllDepts && (
          <div className="space-y-2.5 pt-2 border-t border-md-outline-variant/50">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-md-on-surface">
                Select allowed departments
              </span>
              <span className="font-mono tabular-nums text-md-on-surface-variant">
                {newDepts.length} selected
              </span>
            </div>

            {allDepartmentOptions.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                {allDepartmentOptions.map((dept) => {
                  const checked = newDepts.some((d) => d.toLowerCase() === dept.toLowerCase());
                  return (
                    <label
                      key={dept}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-md-primary-container/60 text-md-on-primary-container font-medium'
                          : 'hover:bg-md-surface-container text-md-on-surface'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDept(newDepts, setNewDepts, dept)}
                        className="accent-[var(--md-primary)] rounded cursor-pointer"
                      />
                      <span className="truncate" title={dept}>
                        {dept}
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-md-on-surface-variant">
                No departments detected yet. Add a department name below.
              </p>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={MAX_DEPARTMENT_NAME_LENGTH}
                value={customDeptDraft}
                onChange={(e) => setCustomDeptDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomDept('new');
                  }
                }}
                placeholder="Add custom department name…"
                className="flex-1 px-3 py-1.5 text-xs bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
              />
              <button
                type="button"
                onClick={() => handleAddCustomDept('new')}
                disabled={!customDeptDraft.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 text-xs text-md-error"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}
        {formSuccess && (
          <div
            role="status"
            className="flex items-start gap-2 text-xs text-md-tertiary font-medium"
          >
            <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{formSuccess}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !newEmail.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <UserPlus className="w-3.5 h-3.5" />
            )}
            <span>{submitting ? 'Adding…' : 'Add User'}</span>
          </button>
        </div>
        </fieldset>
      </form>

      {/* Approved Users List */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs text-md-on-surface-variant tabular-nums">
              <span className="font-semibold text-md-on-surface">Approved users</span>
              <span aria-hidden="true"> · </span>
              <span>{users.length + 1} total</span>
            </div>
            {!isImpersonating && filteredUsers.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-md-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={(e) => {
                    const visibleIds = filteredUsers.map((u) => u.email);
                    setSelectedEmails((prev) =>
                      e.target.checked
                        ? Array.from(new Set([...prev, ...visibleIds]))
                        : prev.filter((id) => !visibleIds.includes(id))
                    );
                    if (!e.target.checked) setBulkPanel(null);
                  }}
                  className="accent-[var(--md-primary)] cursor-pointer"
                />
                <span>Select all{searchQuery.trim() ? ' visible' : ''}</span>
              </label>
            )}
          </div>

          {users.length >= 5 && (
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-md-outline absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by email, group, dept…"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-md-surface-lowest border border-md-outline-variant rounded-full text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
              />
            </div>
          )}
        </div>

        {/* Bulk Actions Toolbar */}
        {!isImpersonating && validSelectedEmails.length > 0 && (
          <div className="p-3.5 rounded-2xl border border-md-primary/40 bg-md-surface-lowest space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-md-on-surface tabular-nums">
                  {validSelectedEmails.length} user{validSelectedEmails.length === 1 ? '' : 's'} selected
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmails([]);
                    setBulkPanel(null);
                    setBulkDeptSelection([]);
                  }}
                  className="text-[11px] font-medium text-md-on-surface-variant hover:text-md-on-surface hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {groups.length > 0 && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => {
                      setBulkPanel((p) => (p === 'group' ? null : 'group'));
                      if (!bulkGroupTarget && groups[0]) setBulkGroupTarget(groups[0].email);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-full border cursor-pointer whitespace-nowrap ${
                      bulkPanel === 'group'
                        ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                        : 'border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                    }`}
                  >
                    Assign group
                  </button>
                )}
                {anySelectedInGroup && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => runBulkAction('Detached from group', {kind: 'detach_group'})}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer whitespace-nowrap"
                  >
                    Detach group
                  </button>
                )}
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setBulkPanel((p) => (p === 'role' ? null : 'role'))}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full border cursor-pointer whitespace-nowrap ${
                    bulkPanel === 'role'
                      ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                      : 'border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                  }`}
                >
                  Set role
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => {
                    setBulkDeptSelection([]);
                    setBulkPanel((p) => (p === 'add_depts' ? null : 'add_depts'));
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full border cursor-pointer whitespace-nowrap ${
                    bulkPanel === 'add_depts'
                      ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                      : 'border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                  }`}
                >
                  + Add depts
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => {
                    setBulkDeptSelection([]);
                    setBulkPanel((p) => (p === 'remove_depts' ? null : 'remove_depts'));
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full border cursor-pointer whitespace-nowrap ${
                    bulkPanel === 'remove_depts'
                      ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                      : 'border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                  }`}
                >
                  − Remove depts
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    runBulkAction('Granted All Departments', {kind: 'set_all_departments'})
                  }
                  className="px-2.5 py-1 text-[11px] font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer whitespace-nowrap"
                >
                  All depts
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setBulkPanel((p) => (p === 'remove_users' ? null : 'remove_users'))}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-full cursor-pointer whitespace-nowrap ${
                    bulkPanel === 'remove_users'
                      ? 'bg-md-error text-md-on-error'
                      : 'text-md-error hover:bg-md-error-container/55'
                  }`}
                >
                  Remove
                </button>
              </div>
            </div>

            {bulkPanel === 'group' && groups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-md-outline-variant/50">
                <select
                  value={bulkGroupTarget}
                  onChange={(e) => setBulkGroupTarget(e.target.value)}
                  aria-label="Target Google Group"
                  className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface"
                >
                  {groups.map((g) => (
                    <option key={g.email} value={g.email}>
                      {g.displayName ? `${g.displayName} (${g.email})` : g.email} —{' '}
                      {g.role === 'admin' ? 'Admin' : 'Standard User'},{' '}
                      {g.allDepartments ? 'All depts' : g.departments.join(', ')}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkGroupTarget}
                  onClick={() => {
                    const target = groups.find((g) => g.email === bulkGroupTarget);
                    if (target) {
                      void runBulkAction(`Assigned to ${target.email}`, {
                        kind: 'assign_group',
                        group: target,
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {bulkBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                  Apply group permissions
                </button>
              </div>
            )}

            {bulkPanel === 'role' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-md-outline-variant/50">
                <select
                  value={bulkRoleTarget}
                  onChange={(e) =>
                    setBulkRoleTarget(e.target.value === 'admin' ? 'admin' : 'user')
                  }
                  aria-label="Bulk role"
                  className="px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface"
                >
                  <option value="user">Standard User</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    runBulkAction(`Set role to ${bulkRoleTarget === 'admin' ? 'Admin' : 'Standard User'}`, {
                      kind: 'set_role',
                      role: bulkRoleTarget,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {bulkBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                  Apply role
                </button>
              </div>
            )}

            {(bulkPanel === 'add_depts' || bulkPanel === 'remove_depts') && (
              <div className="space-y-2.5 pt-2 border-t border-md-outline-variant/50">
                <div className="text-[11px] text-md-on-surface-variant">
                  {bulkPanel === 'add_depts'
                    ? 'Select department(s) to grant to the selected users (All Departments users stay unchanged):'
                    : 'Select department(s) to remove from the selected users (users must keep at least 1 department):'}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {allDepartmentOptions.map((dept) => {
                    const checked = bulkDeptSelection.some(
                      (d) => d.toLowerCase() === dept.toLowerCase()
                    );
                    return (
                      <label
                        key={dept}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] cursor-pointer transition-colors ${
                          checked
                            ? bulkPanel === 'remove_depts'
                              ? 'bg-md-error-container border-md-error text-md-on-error-container font-medium'
                              : 'bg-md-primary-container border-md-primary text-md-on-primary-container font-medium'
                            : 'bg-md-surface-low border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleDept(bulkDeptSelection, setBulkDeptSelection, dept)
                          }
                          className={
                            bulkPanel === 'remove_depts'
                              ? 'accent-[var(--md-error)] cursor-pointer'
                              : 'accent-[var(--md-primary)] cursor-pointer'
                          }
                        />
                        <span>{dept}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={bulkBusy || bulkDeptSelection.length === 0}
                    onClick={() =>
                      runBulkAction(
                        bulkPanel === 'add_depts'
                          ? `Added ${bulkDeptSelection.join(', ')}`
                          : `Removed ${bulkDeptSelection.join(', ')}`,
                        bulkPanel === 'add_depts'
                          ? {kind: 'add_departments', departments: bulkDeptSelection}
                          : {kind: 'remove_departments', departments: bulkDeptSelection}
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full hover:brightness-110 disabled:opacity-45 cursor-pointer whitespace-nowrap ${
                      bulkPanel === 'remove_depts'
                        ? 'bg-md-error text-md-on-error'
                        : 'bg-md-primary text-md-on-primary'
                    }`}
                  >
                    {bulkBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                    {bulkPanel === 'add_depts' ? 'Add selected depts' : 'Remove selected depts'}
                  </button>
                </div>
              </div>
            )}

            {bulkPanel === 'remove_users' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-md-outline-variant/50 text-xs">
                <span className="text-md-on-surface">
                  Remove {validSelectedEmails.length} selected user(s) from the workspace? (Your own
                  account is always protected.)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setBulkPanel(null)}
                    className="px-3 py-1 text-xs font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkAction('Removed users', {kind: 'remove_users'}, true)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1 text-xs font-semibold rounded-full bg-md-error text-md-on-error hover:brightness-110 disabled:opacity-50 cursor-pointer"
                  >
                    {bulkBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                    Confirm remove
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(loadError || listError) && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 rounded-xl bg-md-error-container/55 border border-md-error/35 text-xs text-md-on-error-container"
          >
            <AlertTriangle className="w-4 h-4 text-md-error shrink-0 mt-0.5" />
            <span>{loadError || listError}</span>
          </div>
        )}

        {bulkNotice && (
          <div
            role="status"
            className="flex items-start gap-2 p-3 rounded-xl bg-md-tertiary-container/45 border border-md-tertiary/35 text-xs text-md-on-tertiary-container"
          >
            <Check className="w-4 h-4 text-md-tertiary shrink-0 mt-0.5" />
            <span>{bulkNotice}</span>
          </div>
        )}

        <div className="rounded-2xl border border-md-outline-variant/60 bg-md-surface-low divide-y divide-md-outline-variant/50 overflow-hidden">
          {/* Primary Owner Row (always first, protected) */}
          <div className="px-4 py-3.5 flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-md-on-surface">
                <Shield className="w-3.5 h-3.5 text-md-primary shrink-0" />
                <span className="truncate font-mono text-xs sm:text-[13px]">
                  {PRIMARY_OWNER_EMAIL}
                </span>
              </div>
              <p className="text-xs text-md-on-surface-variant">
                Primary Admin <span aria-hidden="true">·</span> All departments{' '}
                <span aria-hidden="true">·</span> Protected owner account
              </p>
            </div>
          </div>

          {loading ? (
            <div className="px-4 py-6 flex items-center justify-center gap-2 text-xs text-md-on-surface-variant">
              <Loader2 className="w-4 h-4 animate-spin text-md-primary" />
              <span>Loading approved users…</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-md-on-surface-variant">
              {users.length === 0
                ? 'No additional users have been added yet. Add a Google Workspace email above to grant access.'
                : 'No users match your search filter.'}
            </div>
          ) : (
            filteredUsers.map((u) => {
              const isSelf = u.email === normalizedRealCaller;
              const isViewing = isImpersonating && u.email === normalizedCaller;
              const isEditing = !isImpersonating && editingEmail === u.email;
              const isConfirmingRemove = !isImpersonating && confirmRemoveEmail === u.email;
              const isRemoving = removingEmail === u.email;

              if (isEditing) {
                return (
                  <div key={u.email} className="px-4 py-4 bg-md-surface-lowest space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-md-on-surface truncate">
                        {u.email}
                      </span>
                      <span className="text-[11px] text-md-on-surface-variant">Editing access</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        maxLength={MAX_DISPLAY_NAME_LENGTH}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Display name (optional)"
                        aria-label="Edit display name"
                        className="px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface"
                      />
                      <select
                        value={editRole}
                        disabled={isSelf}
                        onChange={(e) => {
                          const nextRole: UserRole = e.target.value === 'admin' ? 'admin' : 'user';
                          setEditRole(nextRole);
                          setEditAllDepts(nextRole === 'admin');
                        }}
                        aria-label="Edit user role"
                        title={isSelf ? 'You cannot change your own admin role' : undefined}
                        className="px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface disabled:opacity-55"
                      >
                        <option value="user">Standard User</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>

                    <div className="inline-flex rounded-full p-0.5 bg-md-surface-container border border-md-outline-variant/60">
                      <button
                        type="button"
                        onClick={() => setEditAllDepts(false)}
                        className={`px-3 py-1 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap ${
                          !editAllDepts
                            ? 'bg-md-secondary-container text-md-on-secondary-container'
                            : 'text-md-on-surface-variant'
                        }`}
                      >
                        Specific Departments ({editDepts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditAllDepts(true)}
                        className={`px-3 py-1 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap ${
                          editAllDepts
                            ? 'bg-md-secondary-container text-md-on-secondary-container'
                            : 'text-md-on-surface-variant'
                        }`}
                      >
                        All Departments
                      </button>
                    </div>

                    {!editAllDepts && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-1">
                        {allDepartmentOptions.map((dept) => {
                          const checked = editDepts.some(
                            (d) => d.toLowerCase() === dept.toLowerCase()
                          );
                          return (
                            <label
                              key={dept}
                              className="flex items-center gap-2 px-2 py-1 rounded-lg text-xs hover:bg-md-surface-container cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDept(editDepts, setEditDepts, dept)}
                                className="accent-[var(--md-primary)] cursor-pointer"
                              />
                              <span className="truncate">{dept}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => setEditingEmail(null)}
                        className="px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => handleSaveEdit(u.email)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-50 cursor-pointer"
                      >
                        {savingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Save changes</span>
                      </button>
                    </div>
                  </div>
                );
              }

              const isSelected = validSelectedEmails.includes(u.email);

              return (
                <div
                  key={u.email}
                  className={`px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 transition-colors ${
                    isSelected ? 'bg-md-primary-container/25' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {!isImpersonating && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        aria-label={`Select ${u.email}`}
                        onChange={() =>
                          setSelectedEmails((prev) =>
                            isSelected
                              ? prev.filter((e) => e !== u.email)
                              : [...prev, u.email]
                          )
                        }
                        className="accent-[var(--md-primary)] mt-1 cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs sm:text-sm font-semibold text-md-on-surface truncate">
                      {u.displayName ? (
                        <>
                          <span>{u.displayName}</span>{' '}
                          <span className="font-mono text-xs font-normal text-md-on-surface-variant">
                            {u.email}
                          </span>
                        </>
                      ) : (
                        <span className="font-mono text-xs sm:text-[13px]">{u.email}</span>
                      )}
                      {isViewing && (
                        <span className="ml-1.5 text-[11px] font-medium text-md-warning">
                          (viewing)
                        </span>
                      )}
                      {isSelf && (
                        <span className="ml-1.5 text-[11px] font-normal text-md-primary">
                          (you)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-md-on-surface-variant">
                      <span
                        className={
                          u.role === 'admin' ? 'font-semibold text-md-primary' : 'font-medium'
                        }
                      >
                        {u.role === 'admin' ? 'Admin' : 'Standard User'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {u.allDepartments
                          ? 'All departments'
                          : u.departments.length > 0
                            ? u.departments.join(', ')
                            : 'No departments assigned'}
                      </span>
                    </p>
                    {(u.addedByEmail || u.sourceGroup) && (
                      <p className="text-[11px] text-md-on-surface-variant/80 tabular-nums">
                        {u.sourceGroup ? (
                          <>
                            <span>
                              via <span className="font-mono">{u.sourceGroup}</span>
                            </span>
                            {u.addedByEmail && <span aria-hidden="true"> · </span>}
                          </>
                        ) : null}
                        {u.addedByEmail ? `Added by ${u.addedByEmail}` : ''}
                        {u.createdAt ? ` · ${formatShortDate(u.createdAt)}` : ''}
                      </p>
                    )}
                  </div>
                  </div>

                  {!isImpersonating && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isConfirmingRemove ? (
                      <>
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => handleConfirmRemove(u.email)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-md-error text-md-on-error hover:brightness-110 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          {isRemoving && <Loader2 className="w-3 h-3 animate-spin" />}
                          Confirm remove
                        </button>
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => setConfirmRemoveEmail(null)}
                          className="px-2.5 py-1 text-xs font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        {!isSelf && onImpersonateUser && (() => {
                          const assumeCheck = canAssumeIdentity(realAccess, u);
                          return (
                            <button
                              type="button"
                              disabled={!assumeCheck.allowed}
                              onClick={() => {
                                setListError(null);
                                setConfirmRemoveEmail(null);
                                const result = onImpersonateUser(u);
                                if (!result.ok && result.error) {
                                  setListError(result.error);
                                }
                              }}
                              aria-label={`View workspace as ${u.email}`}
                              title={
                                assumeCheck.allowed
                                  ? `View workspace as ${u.displayName || u.email}`
                                  : assumeCheck.reason
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full text-md-primary hover:bg-md-primary-container/60 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>View as</span>
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => startEditing(u)}
                          aria-label={`Edit ${u.email}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEmail(null);
                              setConfirmRemoveEmail(u.email);
                            }}
                            aria-label={`Remove ${u.email}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full text-md-error hover:bg-md-error-container/55 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
