export const PRIMARY_OWNER_EMAIL = 'sujog@cccfpd.org';

// Must stay strictly synchronized with firebase-blueprint.json and firestore.rules
export const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
export const MIN_EMAIL_LENGTH = 5;
export const MAX_EMAIL_LENGTH = 128;
export const MAX_DISPLAY_NAME_LENGTH = 80;
export const MAX_DEPARTMENTS = 50;
export const MAX_DEPARTMENT_NAME_LENGTH = 80;
export const MAX_DOMAIN_LENGTH = 120;
export const MAX_HIDDEN_VIEWS = 7;
export const MAX_GROUP_MEMBERS = 500;

export const DEFAULT_GOOGLE_GROUPS: ReadonlyArray<{email: string; displayName: string}> = [
  {email: 'is@cccfpd.org', displayName: 'Information Services (IS)'},
];

export type UserRole = 'admin' | 'user';

export interface AuthorizedUserRecord {
  email: string;
  displayName: string;
  role: UserRole;
  allDepartments: boolean;
  departments: string[];
  sourceGroup?: string | null;
  addedByEmail: string;
  addedByUid: string;
  updatedByUid: string;
  createdAt: string | null;
  updatedAt: string | null;
  isPrimaryOwner?: boolean;
}

export interface AuthorizedGroupRecord {
  email: string;
  displayName: string;
  role: UserRole;
  allDepartments: boolean;
  departments: string[];
  memberCount: number;
  lastSyncedAt: string | null;
  addedByEmail: string;
  addedByUid: string;
  updatedByUid: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface EffectiveUserAccess {
  email: string;
  displayName: string;
  role: UserRole;
  isPrimaryOwner: boolean;
  allDepartments: boolean;
  departments: string[];
}

export function normalizeEmail(raw: string | null | undefined): string {
  return (raw || '').trim().toLowerCase();
}

export function isValidEmailAddress(raw: string): boolean {
  const email = normalizeEmail(raw);
  if (email.length < MIN_EMAIL_LENGTH || email.length > MAX_EMAIL_LENGTH) return false;
  if (email.includes('..')) return false;
  return EMAIL_REGEX.test(email);
}

export function isPrimaryOwnerEmail(raw: string | null | undefined): boolean {
  return normalizeEmail(raw) === PRIMARY_OWNER_EMAIL;
}

export function sanitizeDisplayName(raw: string | null | undefined): string {
  return (raw || '').trim().replace(/\s+/g, ' ').slice(0, MAX_DISPLAY_NAME_LENGTH);
}

export function sanitizeDepartmentList(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().replace(/\s+/g, ' ').slice(0, MAX_DEPARTMENT_NAME_LENGTH);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= MAX_DEPARTMENTS) break;
  }
  return cleaned;
}

export function isDepartmentAllowed(
  ticketGroup: string | null | undefined,
  access: Pick<EffectiveUserAccess, 'allDepartments' | 'departments'> | null
): boolean {
  if (!access) return false;
  if (access.allDepartments) return true;
  const normalizedGroup = (ticketGroup || '').trim().toLowerCase();
  if (!normalizedGroup) return false;
  return access.departments.some((d) => d.trim().toLowerCase() === normalizedGroup);
}

type DepartmentAccessScope = Pick<EffectiveUserAccess, 'allDepartments' | 'departments'>;

function findDepartmentMatch(candidate: string, options: readonly string[]): string | null {
  const normalized = candidate.trim().toLowerCase();
  if (!normalized) return null;
  return options.find((opt) => opt.trim().toLowerCase() === normalized) ?? null;
}

export function getInitialDepartmentSelection(
  access: DepartmentAccessScope,
  preferred: string,
  requested?: string | null
): string {
  const cleanRequested = (requested || '').trim();
  if (access.allDepartments) {
    return cleanRequested || preferred;
  }
  if (access.departments.length === 1) {
    return access.departments[0];
  }
  if (cleanRequested && cleanRequested !== 'All') {
    const matched = findDepartmentMatch(cleanRequested, access.departments);
    if (matched) return matched;
  }
  if (preferred !== 'All') {
    const matchedPreferred = findDepartmentMatch(preferred, access.departments);
    if (matchedPreferred) return matchedPreferred;
  }
  return 'All';
}

export function resolveAllowedDepartment(
  requested: string,
  departmentOptions: readonly string[],
  access: DepartmentAccessScope,
  options?: {allowPartial?: boolean}
): string {
  if (!access.allDepartments) {
    if (departmentOptions.length === 1) return departmentOptions[0];
    if (requested === 'All') return 'All';
    const exact = findDepartmentMatch(requested, departmentOptions);
    if (exact) return exact;
    if (options?.allowPartial && requested.trim()) {
      const needle = requested.trim().toLowerCase();
      const partial = departmentOptions.find((opt) => opt.toLowerCase().includes(needle));
      if (partial) return partial;
    }
    return departmentOptions.length > 0 ? 'All' : requested;
  }

  if (requested === 'All') return 'All';
  const exact = findDepartmentMatch(requested, departmentOptions);
  if (exact) return exact;
  if (options?.allowPartial && requested.trim()) {
    const needle = requested.trim().toLowerCase();
    const partial = departmentOptions.find((opt) => opt.toLowerCase().includes(needle));
    if (partial) return partial;
  }
  return requested;
}

export function clampDepartmentFilterList(
  selected: readonly string[] | null,
  allowedOptions: readonly string[],
  access: DepartmentAccessScope
): string[] | null {
  if (selected === null || access.allDepartments) {
    return selected === null ? null : [...selected];
  }
  if (allowedOptions.length <= 1) {
    return null;
  }
  if (selected.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const next: string[] = [];
  for (const item of selected) {
    const matched = findDepartmentMatch(item, allowedOptions);
    if (!matched) continue;
    const key = matched.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(matched);
  }
  if (next.length === 0 || next.length === allowedOptions.length) {
    return null;
  }
  return next;
}

export function clampSingleDepartmentFilter(
  selected: string,
  allowedOptions: readonly string[],
  access: DepartmentAccessScope
): string {
  if (selected === 'All' || access.allDepartments) return selected;
  if (allowedOptions.length <= 1) return 'All';
  return findDepartmentMatch(selected, allowedOptions) ?? 'All';
}

export function canAssumeIdentity(
  actor: Pick<EffectiveUserAccess, 'email' | 'role' | 'allDepartments' | 'departments'> | null,
  target: Pick<EffectiveUserAccess, 'email' | 'role' | 'allDepartments' | 'departments'>
): {allowed: boolean; reason?: string} {
  if (!actor || actor.role !== 'admin') {
    return {allowed: false, reason: 'Only administrators can view as another user.'};
  }
  const targetEmail = normalizeEmail(target.email);
  if (!isValidEmailAddress(targetEmail)) {
    return {allowed: false, reason: 'Invalid user email address.'};
  }
  if (isPrimaryOwnerEmail(targetEmail)) {
    return {allowed: false, reason: 'Cannot assume the primary owner account.'};
  }
  if (targetEmail === normalizeEmail(actor.email)) {
    return {allowed: false, reason: 'You are already viewing your own account.'};
  }
  if (!target.allDepartments && target.departments.length === 0) {
    return {allowed: false, reason: 'This user has no assigned departments.'};
  }
  if (!actor.allDepartments) {
    if (target.allDepartments) {
      return {allowed: false, reason: 'This user has access to all departments.'};
    }
    const coversAll = target.departments.every((dept) => isDepartmentAllowed(dept, actor));
    if (!coversAll) {
      return {
        allowed: false,
        reason: 'This user has access to departments outside your assigned scope.',
      };
    }
  }
  return {allowed: true};
}

export interface ParsedGroupMembersResult {
  emails: string[];
  skippedInvalid: number;
  skippedExcluded: number;
  truncated: boolean;
}

export function parseGroupMemberEmails(
  rawText: string,
  options?: {excludeEmails?: readonly string[]}
): ParsedGroupMembersResult {
  const excluded = new Set<string>(
    (options?.excludeEmails ?? []).map((e) => normalizeEmail(e)).filter(Boolean)
  );
  excluded.add(PRIMARY_OWNER_EMAIL);

  const seen = new Set<string>();
  const emails: string[] = [];
  let skippedInvalid = 0;
  let skippedExcluded = 0;
  let truncated = false;

  // Process line-by-line (and semicolon-delimited pastes) so CSV columns like
  // "Member Type,Member Role" (USER, MEMBER, OWNER) are not flagged as invalid lines.
  const lines = rawText
    .split(/[\r\n;]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const EMAIL_EXTRACT_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

  for (const line of lines) {
    const matches = line.match(EMAIL_EXTRACT_RE);
    if (!matches || matches.length === 0) {
      // Skip obvious CSV header lines silently (e.g. "Group Email [Required],Member Email,...")
      if (
        !/^(email|member|group|role|status|name|first name|last name|user|address)/i.test(line)
      ) {
        skippedInvalid += 1;
      }
      continue;
    }

    for (const match of matches) {
      const normalized = normalizeEmail(match);
      if (!isValidEmailAddress(normalized)) {
        skippedInvalid += 1;
        continue;
      }
      if (excluded.has(normalized)) {
        skippedExcluded += 1;
        continue;
      }
      if (seen.has(normalized)) {
        continue;
      }
      if (emails.length >= MAX_GROUP_MEMBERS) {
        truncated = true;
        continue;
      }
      seen.add(normalized);
      emails.push(normalized);
    }
  }

  return {emails, skippedInvalid, skippedExcluded, truncated};
}
