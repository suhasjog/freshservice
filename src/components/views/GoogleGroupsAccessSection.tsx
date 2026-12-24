import React, {useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addAuthorizedGroup,
  addUsersToGroup,
  computeGroupSyncPreview,
  removeAuthorizedGroup,
  removeMembersFromGroup,
  syncAuthorizedGroupMembers,
  updateAuthorizedGroup,
} from '../../services/accessService';
import {
  type AuthorizedGroupRecord,
  type AuthorizedUserRecord,
  DEFAULT_GOOGLE_GROUPS,
  MAX_DEPARTMENT_NAME_LENGTH,
  MAX_DEPARTMENTS,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_GROUP_MEMBERS,
  normalizeEmail,
  parseGroupMemberEmails,
  type UserRole,
} from '../../utils/accessControl';

interface GoogleGroupsAccessSectionProps {
  realUserEmail: string;
  isImpersonating: boolean;
  groups: AuthorizedGroupRecord[];
  loading: boolean;
  loadError: string | null;
  users: AuthorizedUserRecord[];
  allDepartmentOptions: string[];
  onAddExtraDepartment: (dept: string) => void;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Not yet synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not yet synced';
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

export const GoogleGroupsAccessSection: React.FC<GoogleGroupsAccessSectionProps> = ({
  realUserEmail,
  isImpersonating,
  groups,
  loading,
  loadError,
  users,
  allDepartmentOptions,
  onAddExtraDepartment,
}) => {
  // Add group form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [newAllDepts, setNewAllDepts] = useState(false);
  const [newDepts, setNewDepts] = useState<string[]>([]);
  const [customDeptDraft, setCustomDeptDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Edit group state
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editAllDepts, setEditAllDepts] = useState(false);
  const [editDepts, setEditDepts] = useState<string[]>([]);
  const [propagateEdit, setPropagateEdit] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Expanded group member manager state
  const [expandedGroupEmail, setExpandedGroupEmail] = useState<string | null>(null);
  const [quickAddEmails, setQuickAddEmails] = useState('');
  const [selectedExistingToAdd, setSelectedExistingToAdd] = useState<string[]>([]);
  const [adoptExistingOnQuickAdd, setAdoptExistingOnQuickAdd] = useState(true);
  const [addingMembers, setAddingMembers] = useState(false);
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<string[]>([]);
  const [memberActionBusy, setMemberActionBusy] = useState(false);
  const [confirmRevokeMembers, setConfirmRevokeMembers] = useState(false);
  const [quickPermBusy, setQuickPermBusy] = useState(false);
  const [quickAddDept, setQuickAddDept] = useState('');

  // Sync members (CSV/paste) state
  const [syncingGroupEmail, setSyncingGroupEmail] = useState<string | null>(null);
  const [memberInput, setMemberInput] = useState('');
  const [pruneRemoved, setPruneRemoved] = useState(false);
  const [adoptExistingOnSync, setAdoptExistingOnSync] = useState(false);
  const [isApplyingSync, setIsApplyingSync] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Remove group state
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(null);
  const [removeSyncedMembers, setRemoveSyncedMembers] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const normalizedRealCaller = normalizeEmail(realUserEmail);

  const configuredEmails = useMemo(
    () => new Set(groups.map((g) => normalizeEmail(g.email))),
    [groups]
  );

  const missingSuggestedGroups = useMemo(
    () => DEFAULT_GOOGLE_GROUPS.filter((g) => !configuredEmails.has(normalizeEmail(g.email))),
    [configuredEmails]
  );

  const membersByGroup = useMemo(() => {
    const map = new Map<string, AuthorizedUserRecord[]>();
    for (const u of users) {
      const src = normalizeEmail(u.sourceGroup);
      if (!src) continue;
      const list = map.get(src) ?? [];
      list.push(u);
      map.set(src, list);
    }
    return map;
  }, [users]);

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
    onAddExtraDepartment(clean);
    if (target === 'new') {
      if (!newDepts.some((d) => d.toLowerCase() === clean.toLowerCase())) {
        setNewDepts((prev) => [...prev, clean].slice(0, MAX_DEPARTMENTS));
      }
    } else if (!editDepts.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      setEditDepts((prev) => [...prev, clean].slice(0, MAX_DEPARTMENTS));
    }
    setCustomDeptDraft('');
  };

  const openPrefilledGroupForm = (email: string, displayName: string) => {
    setFormError(null);
    setStatusNotice(null);
    setNewEmail(email);
    setNewName(displayName);
    setNewRole('user');
    setNewAllDepts(false);
    setNewDepts([]);
    setShowAddForm(true);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isImpersonating) return;
    setFormError(null);
    setStatusNotice(null);
    setSubmitting(true);
    try {
      const normalized = normalizeEmail(newEmail);
      await addAuthorizedGroup({
        email: normalized,
        displayName: newName,
        role: newRole,
        allDepartments: newAllDepts,
        departments: newDepts,
      });
      setShowAddForm(false);
      setNewEmail('');
      setNewName('');
      setNewRole('user');
      setNewAllDepts(false);
      setNewDepts([]);
      setExpandedGroupEmail(normalized);
      setSelectedGroupMembers([]);
      setSelectedExistingToAdd([]);
      setQuickAddEmails('');
      setStatusNotice(`Added group rule for ${normalized}. Add members directly or sync from a CSV export.`);
    } catch (err) {
      setFormError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (g: AuthorizedGroupRecord) => {
    setActionError(null);
    setStatusNotice(null);
    setConfirmRemoveEmail(null);
    setSyncingGroupEmail(null);
    setExpandedGroupEmail(null);
    setEditingEmail(g.email);
    setEditName(g.displayName);
    setEditRole(g.role);
    setEditAllDepts(g.allDepartments);
    setEditDepts([...g.departments]);
    setPropagateEdit(true);
  };

  const handleSaveEdit = async (email: string) => {
    setActionError(null);
    setStatusNotice(null);
    setSavingEdit(true);
    try {
      const result = await updateAuthorizedGroup(
        email,
        {
          displayName: editName,
          role: editRole,
          allDepartments: editAllDepts,
          departments: editDepts,
        },
        {
          propagateToMembers: propagateEdit,
          existingUsers: users,
        }
      );
      setEditingEmail(null);
      setStatusNotice(
        result.updatedMembers > 0
          ? `Updated ${email} and applied permissions to ${result.updatedMembers} synced member(s).`
          : `Updated group rule for ${email}.`
      );
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleExpandGroup = (groupEmail: string) => {
    setActionError(null);
    setStatusNotice(null);
    setSyncingGroupEmail(null);
    setEditingEmail(null);
    setConfirmRemoveEmail(null);
    setConfirmRevokeMembers(false);
    setSelectedGroupMembers([]);
    setSelectedExistingToAdd([]);
    setQuickAddEmails('');
    setQuickAddDept('');
    setExpandedGroupEmail((prev) => (prev === groupEmail ? null : groupEmail));
  };

  const handleQuickAddMembers = async (group: AuthorizedGroupRecord) => {
    if (isImpersonating) return;
    setActionError(null);
    setStatusNotice(null);
    const parsed = parseGroupMemberEmails(quickAddEmails, {excludeEmails: [group.email]});
    const combined = Array.from(
      new Set([...parsed.emails, ...selectedExistingToAdd.map((e) => normalizeEmail(e))])
    );
    if (combined.length === 0) {
      setActionError('Enter at least one valid email address or select an existing user to add.');
      return;
    }
    setAddingMembers(true);
    try {
      const res = await addUsersToGroup(group, combined, users, {
        adoptExisting: adoptExistingOnQuickAdd,
      });
      setQuickAddEmails('');
      setSelectedExistingToAdd([]);
      const parts = [
        ...(res.added > 0 ? [`${res.added} added`] : []),
        ...(res.adopted > 0 ? [`${res.adopted} moved into group`] : []),
        ...(res.skippedExisting > 0 ? [`${res.skippedExisting} unchanged`] : []),
      ];
      setStatusNotice(`Updated ${group.email}: ${parts.join(', ') || 'no changes needed'}.`);
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setAddingMembers(false);
    }
  };

  const handleQuickRemoveMembers = async (
    group: AuthorizedGroupRecord,
    emails: string[],
    mode: 'detach_keep_access' | 'revoke_access'
  ) => {
    if (isImpersonating || emails.length === 0) return;
    setActionError(null);
    setStatusNotice(null);
    setMemberActionBusy(true);
    try {
      const res = await removeMembersFromGroup(group, emails, users, {mode});
      setSelectedGroupMembers((prev) => prev.filter((e) => !emails.includes(e)));
      setConfirmRevokeMembers(false);
      if (mode === 'revoke_access') {
        setStatusNotice(
          `Removed ${res.affected} member(s) from ${group.email} and revoked their workspace access.${
            res.skippedProtected > 0 ? ` Skipped ${res.skippedProtected} protected account(s).` : ''
          }`
        );
      } else {
        setStatusNotice(
          `Detached ${res.affected} member(s) from ${group.email}. They kept their current permissions as individual users.`
        );
      }
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setMemberActionBusy(false);
    }
  };

  const handleQuickGroupDeptAdd = async (group: AuthorizedGroupRecord, rawDept: string) => {
    const dept = rawDept.trim().slice(0, MAX_DEPARTMENT_NAME_LENGTH);
    if (!dept || isImpersonating) return;
    if (group.allDepartments) return;
    if (group.departments.some((d) => d.toLowerCase() === dept.toLowerCase())) {
      setQuickAddDept('');
      return;
    }
    setActionError(null);
    setStatusNotice(null);
    setQuickPermBusy(true);
    try {
      const nextDepts = [...group.departments, dept].slice(0, MAX_DEPARTMENTS);
      const res = await updateAuthorizedGroup(
        group.email,
        {
          displayName: group.displayName,
          role: group.role,
          allDepartments: false,
          departments: nextDepts,
        },
        {propagateToMembers: true, existingUsers: users}
      );
      setQuickAddDept('');
      onAddExtraDepartment(dept);
      setStatusNotice(
        `Added ${dept} permission to ${group.email}${
          res.updatedMembers > 0 ? ` and ${res.updatedMembers} synced member(s)` : ''
        }.`
      );
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setQuickPermBusy(false);
    }
  };

  const handleQuickGroupDeptRemove = async (group: AuthorizedGroupRecord, deptToRemove: string) => {
    if (isImpersonating || group.allDepartments) return;
    const nextDepts = group.departments.filter(
      (d) => d.toLowerCase() !== deptToRemove.toLowerCase()
    );
    if (nextDepts.length === 0) {
      setActionError('Groups must keep at least one department. Use Edit to switch to All Departments, or remove the group.');
      return;
    }
    setActionError(null);
    setStatusNotice(null);
    setQuickPermBusy(true);
    try {
      const res = await updateAuthorizedGroup(
        group.email,
        {
          displayName: group.displayName,
          role: group.role,
          allDepartments: false,
          departments: nextDepts,
        },
        {propagateToMembers: true, existingUsers: users}
      );
      setStatusNotice(
        `Removed ${deptToRemove} permission from ${group.email}${
          res.updatedMembers > 0 ? ` and ${res.updatedMembers} synced member(s)` : ''
        }.`
      );
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setQuickPermBusy(false);
    }
  };

  const startSyncing = (g: AuthorizedGroupRecord) => {
    setActionError(null);
    setStatusNotice(null);
    setEditingEmail(null);
    setConfirmRemoveEmail(null);
    setExpandedGroupEmail(null);
    if (syncingGroupEmail === g.email) {
      setSyncingGroupEmail(null);
      return;
    }
    setSyncingGroupEmail(g.email);
    setMemberInput('');
    setPruneRemoved(false);
    setAdoptExistingOnSync(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setActionError('File is too large. Upload a CSV or TXT file under 1 MB.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setMemberInput(content);
      setActionError(null);
    };
    reader.onerror = () => {
      setActionError('Unable to read that file. Please try pasting the email list directly.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const activeSyncGroup = useMemo(
    () => groups.find((g) => g.email === syncingGroupEmail) ?? null,
    [groups, syncingGroupEmail]
  );

  const parsedSyncMembers = useMemo(() => {
    if (!activeSyncGroup) return null;
    return parseGroupMemberEmails(memberInput, {excludeEmails: [activeSyncGroup.email]});
  }, [activeSyncGroup, memberInput]);

  const syncPreview = useMemo(() => {
    if (!activeSyncGroup || !parsedSyncMembers) return null;
    return computeGroupSyncPreview(activeSyncGroup, parsedSyncMembers.emails, users, {
      pruneRemoved,
      adoptExisting: adoptExistingOnSync,
      callerEmail: realUserEmail,
    });
  }, [activeSyncGroup, parsedSyncMembers, users, pruneRemoved, adoptExistingOnSync, realUserEmail]);

  const handleApplySync = async (group: AuthorizedGroupRecord) => {
    if (!parsedSyncMembers || isImpersonating) return;
    setActionError(null);
    setStatusNotice(null);
    setIsApplyingSync(true);
    try {
      const res = await syncAuthorizedGroupMembers(group, parsedSyncMembers.emails, users, {
        pruneRemoved,
        adoptExisting: adoptExistingOnSync,
      });
      setSyncingGroupEmail(null);
      setMemberInput('');
      setPruneRemoved(false);
      setAdoptExistingOnSync(false);
      const parts = [
        `${res.added} added`,
        ...(res.adopted > 0 ? [`${res.adopted} moved into group`] : []),
        `${res.updated} updated`,
        ...(res.removed > 0 ? [`${res.removed} removed`] : []),
      ];
      setStatusNotice(`Synced ${group.email}: ${parts.join(', ')}.`);
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setIsApplyingSync(false);
    }
  };

  const handleConfirmRemove = async (groupEmail: string) => {
    setActionError(null);
    setStatusNotice(null);
    setRemovingEmail(groupEmail);
    try {
      const res = await removeAuthorizedGroup(groupEmail, {
        removeSyncedMembers,
        existingUsers: users,
      });
      setConfirmRemoveEmail(null);
      setRemoveSyncedMembers(false);
      if (expandedGroupEmail === groupEmail) setExpandedGroupEmail(null);
      setStatusNotice(
        res.removedMembers > 0
          ? `Removed ${groupEmail} and ${res.removedMembers} synced member(s).`
          : `Removed group rule ${groupEmail}. Existing users were kept.`
      );
    } catch (err) {
      setActionError(readableError(err));
    } finally {
      setRemovingEmail(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-md-on-surface">
            <Users className="w-4 h-4 text-md-primary shrink-0" />
            <span>Google Groups</span>
          </div>
          <p className="text-[11px] text-md-on-surface-variant leading-relaxed">
            Manage users and permissions as a group. Expand any group to add or remove members and
            update permissions together, or sync from a Google Groups CSV export.
          </p>
        </div>

        {!isImpersonating && !showAddForm && (
          <button
            type="button"
            onClick={() => openPrefilledGroupForm('', '')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add group</span>
          </button>
        )}
      </div>

      {(loadError || actionError) && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 rounded-xl bg-md-error-container/55 border border-md-error/35 text-xs text-md-on-error-container"
        >
          <AlertTriangle className="w-4 h-4 text-md-error shrink-0 mt-0.5" />
          <span>{loadError || actionError}</span>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="flex items-start gap-2 p-3 rounded-xl bg-md-tertiary-container/45 border border-md-tertiary/35 text-xs text-md-on-tertiary-container"
        >
          <Check className="w-4 h-4 text-md-tertiary shrink-0 mt-0.5" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Add Group Form */}
      {showAddForm && !isImpersonating && (
        <form
          onSubmit={handleCreateGroup}
          className="p-4 rounded-2xl border border-md-primary/40 bg-md-surface-low space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-md-on-surface">
              Configure Google Group access rule
            </span>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError(null);
              }}
              className="text-xs text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="add-group-email"
                className="block text-xs font-medium text-md-on-surface-variant"
              >
                Google Group email
              </label>
              <input
                id="add-group-email"
                type="email"
                required
                maxLength={MAX_EMAIL_LENGTH}
                value={newEmail}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="is@cccfpd.org"
                className="w-full px-3 py-2 text-xs bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="add-group-name"
                className="block text-xs font-medium text-md-on-surface-variant"
              >
                Group label (optional)
              </label>
              <input
                id="add-group-name"
                type="text"
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Information Services (IS)"
                className="w-full px-3 py-2 text-xs bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-md-on-surface-variant">
                Role for synced members
              </span>
              <div
                role="group"
                aria-label="New group role"
                className="inline-flex w-full rounded-full p-1 bg-md-surface-container border border-md-outline-variant/60"
              >
                {(['user', 'admin'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setNewRole(r);
                      if (r === 'admin') setNewAllDepts(true);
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
                aria-label="New group department scope"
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

          {!newAllDepts && (
            <div className="space-y-2 pt-2 border-t border-md-outline-variant/50">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-md-on-surface">Select allowed departments</span>
                <span className="font-mono tabular-nums text-md-on-surface-variant">
                  {newDepts.length} selected
                </span>
              </div>

              {allDepartmentOptions.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1">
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
            <div role="alert" className="flex items-start gap-2 text-xs text-md-error">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError(null);
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !newEmail.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save group rule</span>
            </button>
          </div>
        </form>
      )}

      {/* Groups List */}
      <div className="rounded-2xl border border-md-outline-variant/60 bg-md-surface-low divide-y divide-md-outline-variant/50 overflow-hidden">
        {loading ? (
          <div className="px-4 py-4 flex items-center justify-center gap-2 text-xs text-md-on-surface-variant">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-md-primary" />
            <span>Loading Google Groups…</span>
          </div>
        ) : (
          <>
            {groups.map((g) => {
              const groupEmail = normalizeEmail(g.email);
              const groupMembers = membersByGroup.get(groupEmail) ?? [];
              const syncedCount = groupMembers.length;
              const eligibleUsersToAdd = users.filter(
                (u) => normalizeEmail(u.sourceGroup) !== groupEmail && u.email !== groupEmail
              );
              const availableDeptsToAdd = allDepartmentOptions.filter(
                (dept) => !g.departments.some((d) => d.toLowerCase() === dept.toLowerCase())
              );
              const isExpanded = !isImpersonating && expandedGroupEmail === g.email;
              const isEditing = !isImpersonating && editingEmail === g.email;
              const isSyncing = !isImpersonating && syncingGroupEmail === g.email;
              const isConfirmingRemove = !isImpersonating && confirmRemoveEmail === g.email;
              const isRemoving = removingEmail === g.email;
              const validSelectedMembers = selectedGroupMembers.filter((email) =>
                groupMembers.some((m) => m.email === email)
              );

              if (isEditing) {
                return (
                  <div key={g.email} className="px-4 py-4 bg-md-surface-lowest space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-md-on-surface truncate">
                        {g.email}
                      </span>
                      <span className="text-[11px] text-md-on-surface-variant">
                        Editing group rule
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        maxLength={MAX_DISPLAY_NAME_LENGTH}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Group label (optional)"
                        aria-label="Edit group label"
                        className="px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface"
                      />
                      <select
                        value={editRole}
                        onChange={(e) => {
                          const nextRole: UserRole = e.target.value === 'admin' ? 'admin' : 'user';
                          setEditRole(nextRole);
                          if (nextRole === 'admin') setEditAllDepts(true);
                        }}
                        aria-label="Edit group role"
                        className="px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface"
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
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-32 overflow-y-auto pr-1">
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
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            maxLength={MAX_DEPARTMENT_NAME_LENGTH}
                            value={customDeptDraft}
                            onChange={(e) => setCustomDeptDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomDept('edit');
                              }
                            }}
                            placeholder="Add custom department name…"
                            className="flex-1 px-3 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddCustomDept('edit')}
                            disabled={!customDeptDraft.trim()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest hover:bg-md-surface-container disabled:opacity-45 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </button>
                        </div>
                      </div>
                    )}

                    {syncedCount > 0 && (
                      <label className="flex items-center gap-2 text-xs text-md-on-surface cursor-pointer">
                        <input
                          type="checkbox"
                          checked={propagateEdit}
                          onChange={(e) => setPropagateEdit(e.target.checked)}
                          className="accent-[var(--md-primary)] cursor-pointer"
                        />
                        <span>
                          Apply updated role and departments to all {syncedCount} member(s)
                        </span>
                      </label>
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
                        onClick={() => handleSaveEdit(g.email)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-50 cursor-pointer"
                      >
                        {savingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Save changes</span>
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div key={g.email} className="px-4 py-3.5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs sm:text-sm font-semibold text-md-on-surface truncate">
                        {g.displayName ? (
                          <>
                            <span>{g.displayName}</span>{' '}
                            <span className="font-mono text-xs font-normal text-md-on-surface-variant">
                              {g.email}
                            </span>
                          </>
                        ) : (
                          <span className="font-mono text-xs sm:text-[13px]">{g.email}</span>
                        )}
                      </div>
                      <p className="text-xs text-md-on-surface-variant">
                        <span
                          className={
                            g.role === 'admin' ? 'font-semibold text-md-primary' : 'font-medium'
                          }
                        >
                          {g.role === 'admin' ? 'Admin' : 'Standard User'}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {g.allDepartments
                            ? 'All departments'
                            : g.departments.length > 0
                              ? g.departments.join(', ')
                              : 'No departments assigned'}
                        </span>
                      </p>
                      <p className="text-[11px] text-md-on-surface-variant/80 tabular-nums">
                        {syncedCount} member{syncedCount === 1 ? '' : 's'}
                        <span aria-hidden="true"> · </span>
                        Last synced {formatShortDate(g.lastSyncedAt)}
                      </p>
                    </div>

                    {!isImpersonating && (
                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        {isConfirmingRemove ? (
                          <div className="flex flex-col items-end gap-2">
                            {syncedCount > 0 && (
                              <label className="flex items-center gap-1.5 text-[11px] text-md-on-surface cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={removeSyncedMembers}
                                  onChange={(e) => setRemoveSyncedMembers(e.target.checked)}
                                  className="accent-[var(--md-error)] cursor-pointer"
                                />
                                <span>Also remove {syncedCount} group member(s)</span>
                              </label>
                            )}
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isRemoving}
                                onClick={() => handleConfirmRemove(g.email)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-md-error text-md-on-error hover:brightness-110 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                {isRemoving && <Loader2 className="w-3 h-3 animate-spin" />}
                                Confirm remove
                              </button>
                              <button
                                type="button"
                                disabled={isRemoving}
                                onClick={() => {
                                  setConfirmRemoveEmail(null);
                                  setRemoveSyncedMembers(false);
                                }}
                                className="px-2.5 py-1 text-xs font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer whitespace-nowrap"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleExpandGroup(g.email)}
                              aria-expanded={isExpanded}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                                isExpanded
                                  ? 'bg-md-secondary-container text-md-on-secondary-container'
                                  : 'text-md-primary hover:bg-md-primary-container/60'
                              }`}
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                              <span>Members ({syncedCount})</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => startSyncing(g)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>CSV sync</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditing(g)}
                              aria-label={`Edit ${g.email}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEmail(null);
                                setSyncingGroupEmail(null);
                                setExpandedGroupEmail(null);
                                setRemoveSyncedMembers(false);
                                setConfirmRemoveEmail(g.email);
                              }}
                              aria-label={`Remove ${g.email}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full text-md-error hover:bg-md-error-container/55 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Expanded Group Members & Quick Permissions Panel */}
                  {isExpanded && (
                    <div className="p-3.5 rounded-xl border border-md-outline-variant/70 bg-md-surface-lowest space-y-4">
                      {/* Quick Group Department Permissions */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-md-on-surface">
                            Group permissions (applies to all {syncedCount} member{syncedCount === 1 ? '' : 's'})
                          </span>
                          <span className="text-[11px] text-md-on-surface-variant">
                            Role: <strong className="text-md-on-surface">{g.role === 'admin' ? 'Admin' : 'Standard User'}</strong>
                          </span>
                        </div>

                        {g.allDepartments ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-md-on-surface-variant">
                            <span>Members have access to <strong className="text-md-on-surface">All departments</strong>.</span>
                            <button
                              type="button"
                              onClick={() => startEditing(g)}
                              className="text-xs font-medium text-md-primary hover:underline cursor-pointer"
                            >
                              Switch to specific
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {g.departments.map((dept) => {
                              const isLast = g.departments.length <= 1;
                              return (
                                <span
                                  key={dept}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-md-secondary-container text-md-on-secondary-container"
                                >
                                  <span>{dept}</span>
                                  <button
                                    type="button"
                                    disabled={quickPermBusy || isLast}
                                    onClick={() => handleQuickGroupDeptRemove(g, dept)}
                                    title={
                                      isLast
                                        ? 'Groups must keep at least one department'
                                        : `Remove ${dept} from group`
                                    }
                                    aria-label={`Remove ${dept} permission`}
                                    className="p-0.5 rounded-full hover:bg-black/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              );
                            })}

                            {availableDeptsToAdd.length > 0 && (
                              <select
                                value={quickAddDept}
                                disabled={quickPermBusy}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  setQuickAddDept(next);
                                  if (next) void handleQuickGroupDeptAdd(g, next);
                                }}
                                aria-label="Add department permission to group"
                                className="px-2.5 py-1 text-[11px] rounded-full border border-md-outline-variant bg-md-surface-low text-md-on-surface cursor-pointer"
                              >
                                <option value="">+ Add department…</option>
                                {availableDeptsToAdd.map((dept) => (
                                  <option key={dept} value={dept}>
                                    {dept}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Quick Add Users to Group */}
                      <div className="pt-3 border-t border-md-outline-variant/50 space-y-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-md-on-surface">
                          <UserPlus className="w-3.5 h-3.5 text-md-primary shrink-0" />
                          <span>Add users to {g.email}</span>
                        </div>

                        <textarea
                          rows={2}
                          value={quickAddEmails}
                          onChange={(e) => setQuickAddEmails(e.target.value)}
                          placeholder="Enter email(s) separated by commas or new lines (e.g. alice@cccfpd.org, bob@cccfpd.org)"
                          className="w-full px-3 py-2 text-xs font-mono bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface placeholder:text-md-outline focus-visible:outline-2 focus-visible:outline-md-primary"
                        />

                        {eligibleUsersToAdd.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="block text-[11px] text-md-on-surface-variant">
                              Or move existing approved users into this group:
                            </span>
                            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                              {eligibleUsersToAdd.map((u) => {
                                const checked = selectedExistingToAdd.includes(u.email);
                                return (
                                  <label
                                    key={u.email}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-md-primary-container border-md-primary text-md-on-primary-container font-medium'
                                        : 'bg-md-surface-low border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setSelectedExistingToAdd((prev) =>
                                          checked
                                            ? prev.filter((e) => e !== u.email)
                                            : [...prev, u.email]
                                        )
                                      }
                                      className="accent-[var(--md-primary)] cursor-pointer"
                                    />
                                    <span className="font-mono truncate max-w-[180px]">
                                      {u.displayName || u.email}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-[11px] text-md-on-surface-variant cursor-pointer">
                            <input
                              type="checkbox"
                              checked={adoptExistingOnQuickAdd}
                              onChange={(e) => setAdoptExistingOnQuickAdd(e.target.checked)}
                              className="accent-[var(--md-primary)] cursor-pointer"
                            />
                            <span>Apply group permissions to any existing users added</span>
                          </label>
                          <button
                            type="button"
                            disabled={
                              addingMembers ||
                              (!quickAddEmails.trim() && selectedExistingToAdd.length === 0)
                            }
                            onClick={() => handleQuickAddMembers(g)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            {addingMembers ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <UserPlus className="w-3 h-3" />
                            )}
                            <span>Add to group</span>
                          </button>
                        </div>
                      </div>

                      {/* Current Group Members List */}
                      <div className="pt-3 border-t border-md-outline-variant/50 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-md-on-surface">
                            Current members ({syncedCount})
                          </span>
                          {syncedCount > 0 && (
                            <label className="flex items-center gap-1.5 text-[11px] text-md-on-surface-variant cursor-pointer">
                              <input
                                type="checkbox"
                                checked={
                                  validSelectedMembers.length > 0 &&
                                  validSelectedMembers.length === groupMembers.length
                                }
                                onChange={(e) =>
                                  setSelectedGroupMembers(
                                    e.target.checked ? groupMembers.map((m) => m.email) : []
                                  )
                                }
                                className="accent-[var(--md-primary)] cursor-pointer"
                              />
                              <span>Select all</span>
                            </label>
                          )}
                        </div>

                        {validSelectedMembers.length > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-md-surface-container border border-md-outline-variant/60 text-xs">
                            <span className="font-medium text-md-on-surface tabular-nums">
                              {validSelectedMembers.length} selected
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {confirmRevokeMembers ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={memberActionBusy}
                                    onClick={() =>
                                      handleQuickRemoveMembers(
                                        g,
                                        validSelectedMembers,
                                        'revoke_access'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-md-error text-md-on-error hover:brightness-110 disabled:opacity-50 cursor-pointer"
                                  >
                                    {memberActionBusy && (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    )}
                                    Confirm revoke
                                  </button>
                                  <button
                                    type="button"
                                    disabled={memberActionBusy}
                                    onClick={() => setConfirmRevokeMembers(false)}
                                    className="px-2.5 py-1 text-[11px] font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-lowest cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={memberActionBusy}
                                    onClick={() =>
                                      handleQuickRemoveMembers(
                                        g,
                                        validSelectedMembers,
                                        'detach_keep_access'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-low disabled:opacity-50 cursor-pointer"
                                  >
                                    <UserMinus className="w-3 h-3" />
                                    Detach (keep access)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={memberActionBusy}
                                    onClick={() => setConfirmRevokeMembers(true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full text-md-error hover:bg-md-error-container/55 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    Revoke access
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}

                        {groupMembers.length === 0 ? (
                          <p className="text-[11px] text-md-on-surface-variant py-2">
                            No members in this group yet. Add emails above or use CSV sync.
                          </p>
                        ) : (
                          <div className="divide-y divide-md-outline-variant/40 border border-md-outline-variant/50 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                            {groupMembers.map((m) => {
                              const checked = validSelectedMembers.includes(m.email);
                              const isSelf = m.email === normalizedRealCaller;
                              return (
                                <div
                                  key={m.email}
                                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-md-surface-low/60 hover:bg-md-surface-container/50"
                                >
                                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setSelectedGroupMembers((prev) =>
                                          checked
                                            ? prev.filter((e) => e !== m.email)
                                            : [...prev, m.email]
                                        )
                                      }
                                      className="accent-[var(--md-primary)] cursor-pointer shrink-0"
                                    />
                                    <span className="truncate font-mono text-[11px] text-md-on-surface">
                                      {m.displayName ? `${m.displayName} (${m.email})` : m.email}
                                    </span>
                                    {isSelf && (
                                      <span className="text-[10px] text-md-primary shrink-0">
                                        (you)
                                      </span>
                                    )}
                                  </label>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={memberActionBusy}
                                      onClick={() =>
                                        handleQuickRemoveMembers(
                                          g,
                                          [m.email],
                                          'detach_keep_access'
                                        )
                                      }
                                      title="Remove from group while keeping current access"
                                      className="px-2 py-0.5 text-[11px] rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container cursor-pointer"
                                    >
                                      Detach
                                    </button>
                                    {!isSelf && (
                                      <button
                                        type="button"
                                        disabled={memberActionBusy}
                                        onClick={() =>
                                          handleQuickRemoveMembers(
                                            g,
                                            [m.email],
                                            'revoke_access'
                                          )
                                        }
                                        title="Remove from group and revoke workspace access"
                                        className="px-2 py-0.5 text-[11px] rounded-full text-md-error hover:bg-md-error-container/55 cursor-pointer"
                                      >
                                        Revoke
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* CSV Sync Members Inline Panel */}
                  {isSyncing && parsedSyncMembers && syncPreview && (
                    <div className="p-3.5 rounded-xl border border-md-outline-variant/70 bg-md-surface-lowest space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-md-on-surface">
                          Sync members for <span className="font-mono">{g.email}</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept=".csv,.txt,text/csv,text/plain"
                            onChange={handleFileUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer whitespace-nowrap"
                          >
                            <Upload className="w-3 h-3" />
                            Upload CSV
                          </button>
                        </div>
                      </div>

                      <textarea
                        rows={4}
                        value={memberInput}
                        onChange={(e) => setMemberInput(e.target.value)}
                        placeholder={`Paste emails (one per line, comma-separated, or Google Groups CSV export):\nalice@cccfpd.org\nbob@cccfpd.org`}
                        className="w-full px-3 py-2 text-xs font-mono bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface placeholder:text-md-outline focus-visible:outline-2 focus-visible:outline-md-primary"
                      />

                      <div className="space-y-1.5">
                        <label className="flex items-start gap-2 text-xs text-md-on-surface cursor-pointer">
                          <input
                            type="checkbox"
                            checked={adoptExistingOnSync}
                            onChange={(e) => setAdoptExistingOnSync(e.target.checked)}
                            className="accent-[var(--md-primary)] mt-0.5 cursor-pointer"
                          />
                          <span className="leading-snug">
                            Move matching individually added users into <span className="font-mono">{g.email}</span> and apply group permissions.
                          </span>
                        </label>

                        {syncedCount > 0 && (
                          <label className="flex items-start gap-2 text-xs text-md-on-surface cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pruneRemoved}
                              onChange={(e) => setPruneRemoved(e.target.checked)}
                              className="accent-[var(--md-error)] mt-0.5 cursor-pointer"
                            />
                            <span className="leading-snug">
                              Remove members previously synced from <span className="font-mono">{g.email}</span>{' '}
                              if they are missing from this list.
                            </span>
                          </label>
                        )}
                      </div>

                      {(memberInput.trim().length > 0 || pruneRemoved) && (
                        <div className="px-3 py-2 rounded-xl bg-md-surface-low border border-md-outline-variant/50 text-[11px] text-md-on-surface-variant space-y-1">
                          <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
                            <span className="text-md-tertiary font-semibold">
                              +{syncPreview.toAdd.length} to add
                            </span>
                            {syncPreview.toAdopt.length > 0 && (
                              <span className="text-md-primary font-semibold">
                                {syncPreview.toAdopt.length} to move in
                              </span>
                            )}
                            <span>{syncPreview.toUpdate.length} to update</span>
                            <span>{syncPreview.unchangedGroupMembers.length} unchanged</span>
                            {syncPreview.preservedIndividual.length > 0 && (
                              <span>
                                {syncPreview.preservedIndividual.length} individual kept
                              </span>
                            )}
                            {pruneRemoved && (
                              <span className="text-md-error font-semibold">
                                -{syncPreview.toRemove.length} to remove
                              </span>
                            )}
                          </div>
                          {(parsedSyncMembers.skippedInvalid > 0 ||
                            parsedSyncMembers.skippedExcluded > 0 ||
                            parsedSyncMembers.truncated) && (
                            <p className="text-[11px] text-md-on-surface-variant/85">
                              {parsedSyncMembers.skippedInvalid > 0
                                ? `Skipped ${parsedSyncMembers.skippedInvalid} non-email line(s). `
                                : ''}
                              {parsedSyncMembers.skippedExcluded > 0
                                ? `Skipped ${parsedSyncMembers.skippedExcluded} protected/group email(s). `
                                : ''}
                              {parsedSyncMembers.truncated
                                ? `Capped at ${MAX_GROUP_MEMBERS} members per group.`
                                : ''}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isApplyingSync}
                          onClick={() => {
                            setSyncingGroupEmail(null);
                            setMemberInput('');
                            setPruneRemoved(false);
                            setAdoptExistingOnSync(false);
                          }}
                          className="px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={
                            isApplyingSync ||
                            (syncPreview.toAdd.length === 0 &&
                              syncPreview.toAdopt.length === 0 &&
                              syncPreview.toUpdate.length === 0 &&
                              syncPreview.toRemove.length === 0)
                          }
                          onClick={() => handleApplySync(g)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-45 cursor-pointer"
                        >
                          {isApplyingSync && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>Confirm &amp; Sync</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {!showAddForm &&
              missingSuggestedGroups.map((suggested) => (
                <div
                  key={suggested.email}
                  className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-md-surface-lowest/50"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-sm font-semibold text-md-on-surface">
                      <span>{suggested.displayName}</span>{' '}
                      <span className="font-mono text-xs font-normal text-md-on-surface-variant">
                        {suggested.email}
                      </span>
                    </div>
                    <p className="text-[11px] text-md-on-surface-variant">
                      Not configured yet — choose role, departments, and add or sync members.
                    </p>
                  </div>
                  {!isImpersonating && (
                    <button
                      type="button"
                      onClick={() => openPrefilledGroupForm(suggested.email, suggested.displayName)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-md-secondary-container text-md-on-secondary-container hover:brightness-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Set up group</span>
                    </button>
                  )}
                </div>
              ))}
          </>
        )}
      </div>
    </div>
  );
};
