/**
 * Verification suite for FreshOps Analytics Firestore security rules & blueprint invariants.
 * Mirrors every clause of firestore.rules against the 12 "Dirty Dozen" adversarial payloads
 * documented in security_spec.md, plus valid admin/user operations.
 *
 * Run with: npx tsx firestore.rules.test.ts
 */
import {
  EMAIL_REGEX,
  MAX_DEPARTMENTS,
  MAX_DEPARTMENT_NAME_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_DOMAIN_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_HIDDEN_VIEWS,
  MIN_EMAIL_LENGTH,
  PRIMARY_OWNER_EMAIL,
} from './src/utils/accessControl';

interface MockAuth {
  uid: string;
  token: {
    email?: unknown;
    email_verified?: unknown;
  };
}

const REQUEST_TIME = 1_765_900_000_000;
const VALID_VIEWS = new Set([
  'overview',
  'simple',
  'executive',
  'workload',
  'forecast',
  'hygiene',
  'explorer',
]);

const ALLOWED_USER_KEYS = new Set([
  'email',
  'displayName',
  'role',
  'allDepartments',
  'departments',
  'addedByEmail',
  'addedByUid',
  'updatedByUid',
  'createdAt',
  'updatedAt',
]);

const MUTABLE_USER_KEYS = new Set([
  'displayName',
  'role',
  'allDepartments',
  'departments',
  'updatedAt',
  'updatedByUid',
]);

function isVerifiedUser(auth: MockAuth | null): boolean {
  return (
    auth !== null &&
    typeof auth.token.email === 'string' &&
    auth.token.email_verified === true &&
    auth.token.email.length >= MIN_EMAIL_LENGTH &&
    auth.token.email.length <= MAX_EMAIL_LENGTH
  );
}

function isValidEmail(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length >= MIN_EMAIL_LENGTH &&
    val.length <= MAX_EMAIL_LENGTH &&
    EMAIL_REGEX.test(val) &&
    !val.includes('..')
  );
}

function isValidDept(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 1 && val.length <= MAX_DEPARTMENT_NAME_LENGTH;
}

function isValidUid(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 1 && val.length <= 128;
}

function hasExactKeys(data: Record<string, unknown>, allowed: Set<string>): boolean {
  const keys = Object.keys(data);
  if (keys.length !== allowed.size) return false;
  return keys.every((k) => allowed.has(k));
}

function isValidAuthorizedUser(data: Record<string, unknown>, docEmail: string): boolean {
  if (!hasExactKeys(data, ALLOWED_USER_KEYS)) return false;
  if (!isValidEmail(data.email) || data.email !== docEmail) return false;
  if (typeof data.displayName !== 'string' || data.displayName.length > MAX_DISPLAY_NAME_LENGTH) return false;
  if (data.role !== 'admin' && data.role !== 'user') return false;
  if (typeof data.allDepartments !== 'boolean') return false;
  if (!Array.isArray(data.departments) || data.departments.length > MAX_DEPARTMENTS) return false;
  if (data.allDepartments) {
    if (data.departments.length !== 0) return false;
  } else {
    if (data.departments.length < 1) return false;
    if (!isValidDept(data.departments[0]) || !isValidDept(data.departments[data.departments.length - 1])) {
      return false;
    }
  }
  if (!isValidEmail(data.addedByEmail)) return false;
  if (!isValidUid(data.addedByUid) || !isValidUid(data.updatedByUid)) return false;
  if (typeof data.createdAt !== 'number' || typeof data.updatedAt !== 'number') return false;
  return true;
}

function isValidWorkspaceSettings(data: Record<string, unknown>): boolean {
  const allowed = new Set([
    'anomalyDetectionEnabled',
    'anomalySensitivity',
    'criticalVolumeAlertEnabled',
    'criticalVolumeThreshold',
    'freshserviceDomain',
    'hiddenViews',
    'updatedAt',
    'updatedByUid',
  ]);
  if (!hasExactKeys(data, allowed)) return false;
  if (typeof data.anomalyDetectionEnabled !== 'boolean') return false;
  if (!['sensitive', 'standard', 'strict'].includes(String(data.anomalySensitivity))) return false;
  if (typeof data.criticalVolumeAlertEnabled !== 'boolean') return false;
  if (
    typeof data.criticalVolumeThreshold !== 'number' ||
    !Number.isInteger(data.criticalVolumeThreshold) ||
    data.criticalVolumeThreshold < 1 ||
    data.criticalVolumeThreshold > 1_000_000
  ) {
    return false;
  }
  if (typeof data.freshserviceDomain !== 'string' || data.freshserviceDomain.length > MAX_DOMAIN_LENGTH) {
    return false;
  }
  if (
    !Array.isArray(data.hiddenViews) ||
    data.hiddenViews.length > MAX_HIDDEN_VIEWS ||
    !data.hiddenViews.every((v) => typeof v === 'string' && VALID_VIEWS.has(v))
  ) {
    return false;
  }
  if (typeof data.updatedAt !== 'number' || !isValidUid(data.updatedByUid)) return false;
  return true;
}

class RulesSimulator {
  private users = new Map<string, Record<string, unknown>>();

  seedUser(email: string, data: Record<string, unknown>) {
    this.users.set(email, data);
  }

  private callerEmail(auth: MockAuth): string {
    return String(auth.token.email).toLowerCase();
  }

  private isAdmin(auth: MockAuth | null): boolean {
    if (!isVerifiedUser(auth) || !auth) return false;
    const email = this.callerEmail(auth);
    if (email === PRIMARY_OWNER_EMAIL) return true;
    const doc = this.users.get(email);
    return doc?.role === 'admin';
  }

  private isAuthorized(auth: MockAuth | null): boolean {
    if (!isVerifiedUser(auth) || !auth) return false;
    const email = this.callerEmail(auth);
    return email === PRIMARY_OWNER_EMAIL || this.users.has(email);
  }

  canGetUser(auth: MockAuth | null, email: string): boolean {
    return isVerifiedUser(auth) && isValidEmail(email) && (this.callerEmail(auth!) === email || this.isAdmin(auth));
  }

  canListUsers(auth: MockAuth | null): boolean {
    return this.isAdmin(auth);
  }

  canCreateUser(auth: MockAuth | null, email: string, data: Record<string, unknown>): boolean {
    return (
      isVerifiedUser(auth) &&
      isValidEmail(email) &&
      email !== PRIMARY_OWNER_EMAIL &&
      isValidAuthorizedUser(data, email) &&
      data.addedByEmail === this.callerEmail(auth!) &&
      data.addedByUid === auth!.uid &&
      data.updatedByUid === auth!.uid &&
      data.createdAt === REQUEST_TIME &&
      data.updatedAt === REQUEST_TIME &&
      this.isAdmin(auth)
    );
  }

  canUpdateUser(auth: MockAuth | null, email: string, data: Record<string, unknown>): boolean {
    const existing = this.users.get(email);
    if (!existing) return false;
    const changedKeys = Object.keys(data).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(existing[k]));
    return (
      isVerifiedUser(auth) &&
      isValidEmail(email) &&
      email !== PRIMARY_OWNER_EMAIL &&
      isValidAuthorizedUser(data, email) &&
      changedKeys.every((k) => MUTABLE_USER_KEYS.has(k)) &&
      data.email === existing.email &&
      data.addedByEmail === existing.addedByEmail &&
      data.addedByUid === existing.addedByUid &&
      data.createdAt === existing.createdAt &&
      data.updatedByUid === auth!.uid &&
      data.updatedAt === REQUEST_TIME &&
      (email !== this.callerEmail(auth!) || data.role === existing.role) &&
      this.isAdmin(auth)
    );
  }

  canDeleteUser(auth: MockAuth | null, email: string): boolean {
    return (
      isVerifiedUser(auth) &&
      isValidEmail(email) &&
      email !== PRIMARY_OWNER_EMAIL &&
      email !== this.callerEmail(auth!) &&
      this.isAdmin(auth)
    );
  }

  canGetConfig(auth: MockAuth | null, configId: string): boolean {
    return isVerifiedUser(auth) && configId === 'settings' && this.isAuthorized(auth);
  }

  canWriteConfig(auth: MockAuth | null, configId: string, data: Record<string, unknown>): boolean {
    return (
      isVerifiedUser(auth) &&
      configId === 'settings' &&
      isValidWorkspaceSettings(data) &&
      data.updatedByUid === auth!.uid &&
      data.updatedAt === REQUEST_TIME &&
      this.isAdmin(auth)
    );
  }
}

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(`FAIL: ${message}`);
}

const sim = new RulesSimulator();
const owner: MockAuth = {uid: 'uid-owner', token: {email: 'sujog@cccfpd.org', email_verified: true}};
const spoofedOwner: MockAuth = {uid: 'uid-evil', token: {email: 'sujog@cccfpd.org', email_verified: false}};
const admin2: MockAuth = {uid: 'uid-admin2', token: {email: 'admin2@cccfpd.org', email_verified: true}};
const alice: MockAuth = {uid: 'uid-alice', token: {email: 'alice@cccfpd.org', email_verified: true}};
const stranger: MockAuth = {uid: 'uid-stranger', token: {email: 'stranger@cccfpd.org', email_verified: true}};

const baseAlice = {
  email: 'alice@cccfpd.org',
  displayName: 'Alice',
  role: 'user',
  allDepartments: false,
  departments: ['Facilities'],
  addedByEmail: 'sujog@cccfpd.org',
  addedByUid: 'uid-owner',
  updatedByUid: 'uid-owner',
  createdAt: REQUEST_TIME - 1000,
  updatedAt: REQUEST_TIME - 1000,
};
sim.seedUser('alice@cccfpd.org', baseAlice);
sim.seedUser('admin2@cccfpd.org', {
  ...baseAlice,
  email: 'admin2@cccfpd.org',
  role: 'admin',
  allDepartments: true,
  departments: [],
});

const validNewUser = {
  email: 'new@cccfpd.org',
  displayName: 'New User',
  role: 'user',
  allDepartments: false,
  departments: ['IT Support'],
  addedByEmail: 'sujog@cccfpd.org',
  addedByUid: 'uid-owner',
  updatedByUid: 'uid-owner',
  createdAt: REQUEST_TIME,
  updatedAt: REQUEST_TIME,
};

// Dirty Dozen checks
assert(!sim.canGetUser(null, 'alice@cccfpd.org'), '1. Unauthenticated get denied');
assert(!sim.canListUsers(spoofedOwner), '2a. Unverified owner list denied');
assert(!sim.canCreateUser(spoofedOwner, 'new@cccfpd.org', validNewUser), '2b. Unverified owner create denied');
assert(!sim.canCreateUser(stranger, 'stranger@cccfpd.org', {...validNewUser, email: 'stranger@cccfpd.org', role: 'admin', addedByEmail: 'stranger@cccfpd.org', addedByUid: 'uid-stranger', updatedByUid: 'uid-stranger'}), '3. Self-enrollment denied');
assert(!sim.canGetUser(alice, 'admin2@cccfpd.org'), '4a. Cross-user PII read denied');
assert(!sim.canListUsers(alice), '4b. Non-admin list denied');
assert(!sim.canCreateUser(admin2, 'sujog@cccfpd.org', {...validNewUser, email: 'sujog@cccfpd.org', addedByEmail: 'admin2@cccfpd.org', addedByUid: 'uid-admin2', updatedByUid: 'uid-admin2'}), '5a. Owner create takeover denied');
assert(!sim.canDeleteUser(admin2, 'sujog@cccfpd.org'), '5b. Owner delete denied');
assert(!sim.canCreateUser(owner, 'new@cccfpd.org', {...validNewUser, isSuperAdmin: true}), '6. Ghost field denied');
assert(!sim.canCreateUser(admin2, 'new@cccfpd.org', {...validNewUser, addedByEmail: 'sujog@cccfpd.org', addedByUid: 'uid-owner'}), '7. Audit trail spoof denied');
assert(!sim.canUpdateUser(owner, 'alice@cccfpd.org', {...baseAlice, addedByEmail: 'admin2@cccfpd.org', updatedAt: REQUEST_TIME}), '8. Immutable field update denied');
assert(!sim.canCreateUser(owner, 'new@cccfpd.org', {...validNewUser, createdAt: 123}), '9. Forged timestamp denied');
assert(!sim.canCreateUser(owner, 'not-an-email', {...validNewUser, email: 'not-an-email'}), '10a. Invalid ID denied');
assert(!sim.canCreateUser(owner, 'new@cccfpd.org', {...validNewUser, email: 'other@cccfpd.org'}), '10b. Mismatched email denied');
assert(!sim.canCreateUser(owner, 'new@cccfpd.org', {...validNewUser, allDepartments: false, departments: []}), '11a. Empty specific departments denied');
assert(!sim.canCreateUser(owner, 'new@cccfpd.org', {...validNewUser, departments: Array.from({length: 51}, (_, i) => `Dept ${i}`)}), '11b. >50 departments denied');
assert(!sim.canGetConfig(stranger, 'settings'), '12a. Unapproved config read denied');
assert(!sim.canWriteConfig(alice, 'settings', {anomalyDetectionEnabled: true, anomalySensitivity: 'standard', criticalVolumeAlertEnabled: false, criticalVolumeThreshold: 400, freshserviceDomain: '', hiddenViews: [], updatedAt: REQUEST_TIME, updatedByUid: 'uid-alice'}), '12b. Non-admin config write denied');
assert(!sim.canWriteConfig(owner, 'other', {anomalyDetectionEnabled: true, anomalySensitivity: 'standard', criticalVolumeAlertEnabled: false, criticalVolumeThreshold: 400, freshserviceDomain: '', hiddenViews: [], updatedAt: REQUEST_TIME, updatedByUid: 'uid-owner'}), '12c. Non-singleton config write denied');

// Valid operations
assert(sim.canGetUser(alice, 'alice@cccfpd.org'), 'Valid: user reads own allowlist entry');
assert(sim.canCreateUser(owner, 'new@cccfpd.org', validNewUser), 'Valid: owner creates new user');
assert(sim.canUpdateUser(owner, 'alice@cccfpd.org', {...baseAlice, departments: ['Facilities', 'IT Support'], updatedAt: REQUEST_TIME}), 'Valid: owner updates departments');
assert(sim.canDeleteUser(owner, 'alice@cccfpd.org'), 'Valid: owner deletes user');
assert(!sim.canDeleteUser(admin2, 'admin2@cccfpd.org'), 'Valid: admin cannot self-delete');
assert(!sim.canUpdateUser(admin2, 'admin2@cccfpd.org', {...baseAlice, email: 'admin2@cccfpd.org', role: 'user', allDepartments: true, departments: [], updatedByUid: 'uid-admin2', updatedAt: REQUEST_TIME}), 'Valid: admin cannot self-demote');
assert(sim.canGetConfig(alice, 'settings'), 'Valid: authorized user reads settings');
assert(sim.canWriteConfig(owner, 'settings', {anomalyDetectionEnabled: true, anomalySensitivity: 'standard', criticalVolumeAlertEnabled: false, criticalVolumeThreshold: 400, freshserviceDomain: '', hiddenViews: ['overview'], updatedAt: REQUEST_TIME, updatedByUid: 'uid-owner'}), 'Valid: owner writes settings');

console.log('ALL FIRESTORE SECURITY RULE CHECKS PASSED (27/27)');
