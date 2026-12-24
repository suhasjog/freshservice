import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {auth, db, getImpersonatedUserEmail, handleFirestoreError, OperationType} from '../firebase';
import type {AppSettings, WorkspaceViewId} from '../types/ticket';
import {
  type AuthorizedGroupRecord,
  type AuthorizedUserRecord,
  isPrimaryOwnerEmail,
  isValidEmailAddress,
  MAX_DOMAIN_LENGTH,
  MAX_GROUP_MEMBERS,
  MAX_HIDDEN_VIEWS,
  normalizeEmail,
  sanitizeDepartmentList,
  sanitizeDisplayName,
  type UserRole,
} from '../utils/accessControl';

const AUTHORIZED_USERS_COLLECTION = 'authorizedUsers';
const AUTHORIZED_GROUPS_COLLECTION = 'authorizedGroups';
const APP_CONFIG_COLLECTION = 'appConfig';
const SETTINGS_DOC_ID = 'settings';

const VALID_VIEW_IDS: readonly WorkspaceViewId[] = [
  'overview',
  'simple',
  'queue',
  'executive',
  'workload',
  'forecast',
  'hygiene',
  'explorer',
];

function timestampToIso(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as {toDate: unknown}).toDate === 'function') {
    try {
      return (value as {toDate: () => Date}).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

export function subscribeAuthorizedUsers(
  onUpdate: (users: AuthorizedUserRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, AUTHORIZED_USERS_COLLECTION), orderBy('email'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AuthorizedUserRecord[] = [];
      for (const snap of snapshot.docs) {
        const data = snap.data() as Record<string, unknown>;
        const email = normalizeEmail(typeof data.email === 'string' ? data.email : snap.id);
        if (!email || isPrimaryOwnerEmail(email)) continue;
        const role: UserRole = data.role === 'admin' ? 'admin' : 'user';
        const allDepartments = Boolean(data.allDepartments);
        const departments = allDepartments
          ? []
          : sanitizeDepartmentList(Array.isArray(data.departments) ? (data.departments as string[]) : []);
        const sourceGroup =
          typeof data.sourceGroup === 'string' && data.sourceGroup.trim()
            ? normalizeEmail(data.sourceGroup)
            : null;
        list.push({
          email,
          displayName: typeof data.displayName === 'string' ? data.displayName : '',
          role,
          allDepartments,
          departments,
          sourceGroup,
          addedByEmail: typeof data.addedByEmail === 'string' ? data.addedByEmail : '',
          addedByUid: typeof data.addedByUid === 'string' ? data.addedByUid : '',
          updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
        });
      }
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, AUTHORIZED_USERS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export interface UpsertAuthorizedUserInput {
  email: string;
  displayName?: string;
  role: UserRole;
  allDepartments: boolean;
  departments: string[];
}

export async function addAuthorizedUser(input: UpsertAuthorizedUserInput): Promise<void> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before adding or editing users.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const email = normalizeEmail(input.email);
  if (!isValidEmailAddress(email)) {
    throw new Error('Enter a valid Google Workspace email address.');
  }
  if (isPrimaryOwnerEmail(email)) {
    throw new Error('The primary owner account already has permanent admin access.');
  }

  const role: UserRole = input.role === 'admin' ? 'admin' : 'user';
  const allDepartments = Boolean(input.allDepartments);
  const departments = allDepartments ? [] : sanitizeDepartmentList(input.departments);
  if (!allDepartments && departments.length === 0) {
    throw new Error('Select at least one department or choose All Departments.');
  }

  const docPath = `${AUTHORIZED_USERS_COLLECTION}/${email}`;
  const ref = doc(db, AUTHORIZED_USERS_COLLECTION, email);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      throw new Error(`${email} is already in the approved users list.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already in the approved users list')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  try {
    await setDoc(ref, {
      email,
      displayName: sanitizeDisplayName(input.displayName),
      role,
      allDepartments,
      departments,
      addedByEmail: normalizeEmail(currentUser.email),
      addedByUid: currentUser.uid,
      updatedByUid: currentUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateAuthorizedUser(
  rawEmail: string,
  input: Omit<UpsertAuthorizedUserInput, 'email'>
): Promise<void> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before adding or editing users.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const email = normalizeEmail(rawEmail);
  if (!isValidEmailAddress(email) || isPrimaryOwnerEmail(email)) {
    throw new Error('This user account cannot be modified.');
  }

  const role: UserRole = input.role === 'admin' ? 'admin' : 'user';
  const callerEmail = normalizeEmail(currentUser.email);
  if (email === callerEmail && role !== 'admin') {
    throw new Error('You cannot remove your own admin role.');
  }

  const allDepartments = Boolean(input.allDepartments);
  const departments = allDepartments ? [] : sanitizeDepartmentList(input.departments);
  if (!allDepartments && departments.length === 0) {
    throw new Error('Select at least one department or choose All Departments.');
  }

  const docPath = `${AUTHORIZED_USERS_COLLECTION}/${email}`;
  try {
    await updateDoc(doc(db, AUTHORIZED_USERS_COLLECTION, email), {
      displayName: sanitizeDisplayName(input.displayName),
      role,
      allDepartments,
      departments,
      updatedByUid: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function removeAuthorizedUser(rawEmail: string): Promise<void> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before removing users.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const email = normalizeEmail(rawEmail);
  if (!isValidEmailAddress(email) || isPrimaryOwnerEmail(email)) {
    throw new Error('The primary owner account cannot be removed.');
  }
  if (email === normalizeEmail(currentUser.email)) {
    throw new Error('You cannot remove your own account.');
  }

  const docPath = `${AUTHORIZED_USERS_COLLECTION}/${email}`;
  try {
    await deleteDoc(doc(db, AUTHORIZED_USERS_COLLECTION, email));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeAuthorizedGroups(
  onUpdate: (groups: AuthorizedGroupRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, AUTHORIZED_GROUPS_COLLECTION), orderBy('email'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AuthorizedGroupRecord[] = [];
      for (const snap of snapshot.docs) {
        const data = snap.data() as Record<string, unknown>;
        const email = normalizeEmail(typeof data.email === 'string' ? data.email : snap.id);
        if (!email || isPrimaryOwnerEmail(email)) continue;
        const role: UserRole = data.role === 'admin' ? 'admin' : 'user';
        const allDepartments = Boolean(data.allDepartments);
        const departments = allDepartments
          ? []
          : sanitizeDepartmentList(Array.isArray(data.departments) ? (data.departments as string[]) : []);
        const memberCount =
          typeof data.memberCount === 'number' && Number.isFinite(data.memberCount)
            ? Math.max(0, Math.min(MAX_GROUP_MEMBERS, Math.round(data.memberCount)))
            : 0;
        list.push({
          email,
          displayName: typeof data.displayName === 'string' ? data.displayName : '',
          role,
          allDepartments,
          departments,
          memberCount,
          lastSyncedAt: timestampToIso(data.lastSyncedAt),
          addedByEmail: typeof data.addedByEmail === 'string' ? data.addedByEmail : '',
          addedByUid: typeof data.addedByUid === 'string' ? data.addedByUid : '',
          updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
        });
      }
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, AUTHORIZED_GROUPS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addAuthorizedGroup(input: UpsertAuthorizedUserInput): Promise<void> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before managing Google Groups.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const email = normalizeEmail(input.email);
  if (!isValidEmailAddress(email)) {
    throw new Error('Enter a valid Google Group email address.');
  }
  if (isPrimaryOwnerEmail(email)) {
    throw new Error('The primary owner email cannot be used as a Google Group rule.');
  }

  const role: UserRole = input.role === 'admin' ? 'admin' : 'user';
  const allDepartments = Boolean(input.allDepartments);
  const departments = allDepartments ? [] : sanitizeDepartmentList(input.departments);
  if (!allDepartments && departments.length === 0) {
    throw new Error('Select at least one department or choose All Departments.');
  }

  const docPath = `${AUTHORIZED_GROUPS_COLLECTION}/${email}`;
  const ref = doc(db, AUTHORIZED_GROUPS_COLLECTION, email);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      throw new Error(`${email} is already configured as a Google Group rule.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already configured')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  try {
    await setDoc(ref, {
      email,
      displayName: sanitizeDisplayName(input.displayName),
      role,
      allDepartments,
      departments,
      memberCount: 0,
      lastSyncedAt: serverTimestamp(),
      addedByEmail: normalizeEmail(currentUser.email),
      addedByUid: currentUser.uid,
      updatedByUid: currentUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateAuthorizedGroup(
  rawEmail: string,
  input: Omit<UpsertAuthorizedUserInput, 'email'>,
  options: {
    propagateToMembers: boolean;
    existingUsers: readonly AuthorizedUserRecord[];
  }
): Promise<{updatedMembers: number}> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before managing Google Groups.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const groupEmail = normalizeEmail(rawEmail);
  if (!isValidEmailAddress(groupEmail) || isPrimaryOwnerEmail(groupEmail)) {
    throw new Error('This Google Group rule cannot be modified.');
  }

  const role: UserRole = input.role === 'admin' ? 'admin' : 'user';
  const allDepartments = Boolean(input.allDepartments);
  const departments = allDepartments ? [] : sanitizeDepartmentList(input.departments);
  if (!allDepartments && departments.length === 0) {
    throw new Error('Select at least one department or choose All Departments.');
  }

  const groupPath = `${AUTHORIZED_GROUPS_COLLECTION}/${groupEmail}`;
  const groupRef = doc(db, AUTHORIZED_GROUPS_COLLECTION, groupEmail);
  try {
    await updateDoc(groupRef, {
      displayName: sanitizeDisplayName(input.displayName),
      role,
      allDepartments,
      departments,
      updatedByUid: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, groupPath);
  }

  if (!options.propagateToMembers) {
    return {updatedMembers: 0};
  }

  const callerEmail = normalizeEmail(currentUser.email);
  const targets = options.existingUsers.filter(
    (u) =>
      normalizeEmail(u.sourceGroup) === groupEmail &&
      !isPrimaryOwnerEmail(u.email) &&
      u.email !== groupEmail
  );

  let updatedMembers = 0;
  for (let i = 0; i < targets.length; i += 400) {
    const chunk = targets.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const member of chunk) {
      // Never demote the signed-in admin's own role via group propagation.
      const effectiveRole: UserRole = member.email === callerEmail ? member.role : role;
      batch.update(doc(db, AUTHORIZED_USERS_COLLECTION, member.email), {
        role: effectiveRole,
        allDepartments,
        departments,
        updatedByUid: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      updatedMembers += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, AUTHORIZED_USERS_COLLECTION);
    }
  }

  return {updatedMembers};
}

export async function removeAuthorizedGroup(
  rawEmail: string,
  options: {
    removeSyncedMembers: boolean;
    existingUsers: readonly AuthorizedUserRecord[];
  }
): Promise<{removedMembers: number}> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before managing Google Groups.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const groupEmail = normalizeEmail(rawEmail);
  if (!isValidEmailAddress(groupEmail) || isPrimaryOwnerEmail(groupEmail)) {
    throw new Error('This Google Group rule cannot be removed.');
  }

  const callerEmail = normalizeEmail(currentUser.email);
  let removedMembers = 0;

  if (options.removeSyncedMembers) {
    const targets = options.existingUsers.filter(
      (u) =>
        normalizeEmail(u.sourceGroup) === groupEmail &&
        !isPrimaryOwnerEmail(u.email) &&
        u.email !== callerEmail
    );
    for (let i = 0; i < targets.length; i += 400) {
      const chunk = targets.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const member of chunk) {
        batch.delete(doc(db, AUTHORIZED_USERS_COLLECTION, member.email));
        removedMembers += 1;
      }
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, AUTHORIZED_USERS_COLLECTION);
      }
    }
  }

  const groupPath = `${AUTHORIZED_GROUPS_COLLECTION}/${groupEmail}`;
  try {
    await deleteDoc(doc(db, AUTHORIZED_GROUPS_COLLECTION, groupEmail));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, groupPath);
  }

  return {removedMembers};
}

export interface GroupSyncPreview {
  toAdd: string[];
  toAdopt: string[];
  toUpdate: string[];
  unchangedGroupMembers: string[];
  preservedIndividual: string[];
  toRemove: string[];
  protectedSelfOrOwner: string[];
}

function sameDepartments(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map((d) => d.trim().toLowerCase()));
  return b.every((d) => setA.has(d.trim().toLowerCase()));
}

function mergeDepartments(existing: readonly string[], toAdd: readonly string[]): string[] {
  return sanitizeDepartmentList([...existing, ...toAdd]);
}

function subtractDepartments(existing: readonly string[], toRemove: readonly string[]): string[] {
  const removeSet = new Set(toRemove.map((d) => d.trim().toLowerCase()).filter(Boolean));
  return sanitizeDepartmentList(
    existing.filter((d) => !removeSet.has(d.trim().toLowerCase()))
  );
}

async function recalculateAndSaveGroupCounts(
  groupEmails: Iterable<string>,
  projectedUsers: readonly Pick<AuthorizedUserRecord, 'email' | 'sourceGroup'>[],
  updatedByUid: string
): Promise<void> {
  const uniqueGroups = Array.from(
    new Set(
      Array.from(groupEmails)
        .map((e) => normalizeEmail(e))
        .filter((e) => isValidEmailAddress(e) && !isPrimaryOwnerEmail(e))
    )
  );
  if (uniqueGroups.length === 0) return;

  const counts = new Map<string, number>();
  for (const u of projectedUsers) {
    const src = normalizeEmail(u.sourceGroup);
    if (!src) continue;
    counts.set(src, (counts.get(src) || 0) + 1);
  }

  for (const groupEmail of uniqueGroups) {
    const ref = doc(db, AUTHORIZED_GROUPS_COLLECTION, groupEmail);
    const groupPath = `${AUTHORIZED_GROUPS_COLLECTION}/${groupEmail}`;
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) continue;
      const memberCount = Math.min(MAX_GROUP_MEMBERS, counts.get(groupEmail) ?? 0);
      await updateDoc(ref, {
        memberCount,
        updatedByUid,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, groupPath);
    }
  }
}

export function computeGroupSyncPreview(
  group: Pick<AuthorizedGroupRecord, 'email' | 'role' | 'allDepartments' | 'departments'>,
  parsedEmails: readonly string[],
  existingUsers: readonly AuthorizedUserRecord[],
  options: {pruneRemoved: boolean; adoptExisting?: boolean; callerEmail: string}
): GroupSyncPreview {
  const groupEmail = normalizeEmail(group.email);
  const callerEmail = normalizeEmail(options.callerEmail);
  const adoptExisting = Boolean(options.adoptExisting);
  const existingByEmail = new Map<string, AuthorizedUserRecord>();
  for (const u of existingUsers) {
    existingByEmail.set(normalizeEmail(u.email), u);
  }

  const incomingSet = new Set<string>();
  const toAdd: string[] = [];
  const toAdopt: string[] = [];
  const toUpdate: string[] = [];
  const unchangedGroupMembers: string[] = [];
  const preservedIndividual: string[] = [];
  const protectedSelfOrOwner: string[] = [];

  for (const raw of parsedEmails) {
    const email = normalizeEmail(raw);
    if (!isValidEmailAddress(email) || email === groupEmail) continue;
    if (isPrimaryOwnerEmail(email)) {
      protectedSelfOrOwner.push(email);
      continue;
    }
    incomingSet.add(email);
    const existing = existingByEmail.get(email);
    if (!existing) {
      toAdd.push(email);
      continue;
    }
    if (normalizeEmail(existing.sourceGroup) !== groupEmail) {
      if (adoptExisting) {
        toAdopt.push(email);
      } else {
        preservedIndividual.push(email);
      }
      continue;
    }
    const desiredRole: UserRole = email === callerEmail ? existing.role : group.role;
    const needsUpdate =
      existing.role !== desiredRole ||
      existing.allDepartments !== group.allDepartments ||
      (!group.allDepartments && !sameDepartments(existing.departments, group.departments));
    if (needsUpdate) {
      toUpdate.push(email);
    } else {
      unchangedGroupMembers.push(email);
    }
  }

  const toRemove: string[] = [];
  if (options.pruneRemoved) {
    for (const u of existingUsers) {
      const email = normalizeEmail(u.email);
      if (normalizeEmail(u.sourceGroup) !== groupEmail) continue;
      if (incomingSet.has(email)) continue;
      if (isPrimaryOwnerEmail(email) || email === callerEmail) {
        protectedSelfOrOwner.push(email);
        continue;
      }
      toRemove.push(email);
    }
  }

  return {
    toAdd,
    toAdopt,
    toUpdate,
    unchangedGroupMembers,
    preservedIndividual,
    toRemove,
    protectedSelfOrOwner: Array.from(new Set(protectedSelfOrOwner)),
  };
}

export async function syncAuthorizedGroupMembers(
  group: AuthorizedGroupRecord,
  parsedEmails: readonly string[],
  existingUsers: readonly AuthorizedUserRecord[],
  options: {pruneRemoved: boolean; adoptExisting?: boolean}
): Promise<{added: number; adopted: number; updated: number; removed: number; memberCount: number}> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before syncing Google Group members.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const groupEmail = normalizeEmail(group.email);
  const callerEmail = normalizeEmail(currentUser.email);
  const preview = computeGroupSyncPreview(group, parsedEmails, existingUsers, {
    pruneRemoved: options.pruneRemoved,
    adoptExisting: options.adoptExisting,
    callerEmail,
  });

  const existingByEmail = new Map<string, AuthorizedUserRecord>();
  for (const u of existingUsers) {
    existingByEmail.set(normalizeEmail(u.email), u);
  }

  type Op =
    | {kind: 'add'; email: string}
    | {kind: 'adopt'; email: string; role: UserRole}
    | {kind: 'update'; email: string; role: UserRole}
    | {kind: 'delete'; email: string};

  const ops: Op[] = [
    ...preview.toAdd.map((email): Op => ({kind: 'add', email})),
    ...preview.toAdopt.map((email): Op => {
      const existing = existingByEmail.get(email);
      const role: UserRole =
        email === callerEmail && existing ? existing.role : group.role;
      return {kind: 'adopt', email, role};
    }),
    ...preview.toUpdate.map((email): Op => {
      const existing = existingByEmail.get(email);
      const role: UserRole =
        email === callerEmail && existing ? existing.role : group.role;
      return {kind: 'update', email, role};
    }),
    ...preview.toRemove.map((email): Op => ({kind: 'delete', email})),
  ];

  const cleanDepts = group.allDepartments ? [] : sanitizeDepartmentList(group.departments);
  const affectedGroups = new Set<string>([groupEmail]);
  for (const email of preview.toAdopt) {
    const prevGroup = normalizeEmail(existingByEmail.get(email)?.sourceGroup);
    if (prevGroup && prevGroup !== groupEmail) affectedGroups.add(prevGroup);
  }

  for (let i = 0; i < ops.length; i += 400) {
    const chunk = ops.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, AUTHORIZED_USERS_COLLECTION, op.email);
      if (op.kind === 'add') {
        batch.set(ref, {
          email: op.email,
          displayName: '',
          role: group.role,
          allDepartments: group.allDepartments,
          departments: cleanDepts,
          sourceGroup: groupEmail,
          addedByEmail: callerEmail,
          addedByUid: currentUser.uid,
          updatedByUid: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (op.kind === 'adopt') {
        batch.update(ref, {
          role: op.role,
          allDepartments: group.allDepartments,
          departments: cleanDepts,
          sourceGroup: groupEmail,
          updatedByUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      } else if (op.kind === 'update') {
        batch.update(ref, {
          role: op.role,
          allDepartments: group.allDepartments,
          departments: cleanDepts,
          updatedByUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, AUTHORIZED_USERS_COLLECTION);
    }
  }

  const removeSet = new Set(preview.toRemove);
  const adoptSet = new Set(preview.toAdopt);
  const projected = [
    ...existingUsers
      .filter((u) => !removeSet.has(normalizeEmail(u.email)))
      .map((u) =>
        adoptSet.has(normalizeEmail(u.email))
          ? {email: u.email, sourceGroup: groupEmail}
          : {email: u.email, sourceGroup: u.sourceGroup}
      ),
    ...preview.toAdd.map((email) => ({email, sourceGroup: groupEmail})),
  ];

  const memberCount = Math.min(
    MAX_GROUP_MEMBERS,
    projected.filter((u) => normalizeEmail(u.sourceGroup) === groupEmail).length
  );

  const groupPath = `${AUTHORIZED_GROUPS_COLLECTION}/${groupEmail}`;
  try {
    await updateDoc(doc(db, AUTHORIZED_GROUPS_COLLECTION, groupEmail), {
      memberCount,
      lastSyncedAt: serverTimestamp(),
      updatedByUid: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, groupPath);
  }

  affectedGroups.delete(groupEmail);
  if (affectedGroups.size > 0) {
    await recalculateAndSaveGroupCounts(affectedGroups, projected, currentUser.uid);
  }

  return {
    added: preview.toAdd.length,
    adopted: preview.toAdopt.length,
    updated: preview.toUpdate.length,
    removed: preview.toRemove.length,
    memberCount,
  };
}

export async function addUsersToGroup(
  group: AuthorizedGroupRecord,
  rawEmails: readonly string[],
  existingUsers: readonly AuthorizedUserRecord[],
  options?: {adoptExisting?: boolean}
): Promise<{added: number; adopted: number; skippedExisting: number}> {
  const res = await syncAuthorizedGroupMembers(group, rawEmails, existingUsers, {
    pruneRemoved: false,
    adoptExisting: options?.adoptExisting ?? true,
  });
  const skippedExisting = rawEmails.length - res.added - res.adopted;
  return {
    added: res.added,
    adopted: res.adopted,
    skippedExisting: Math.max(0, skippedExisting),
  };
}

export async function removeMembersFromGroup(
  group: AuthorizedGroupRecord,
  rawEmails: readonly string[],
  existingUsers: readonly AuthorizedUserRecord[],
  options: {mode: 'revoke_access' | 'detach_keep_access'}
): Promise<{affected: number; skippedProtected: number}> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before managing group members.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const groupEmail = normalizeEmail(group.email);
  const callerEmail = normalizeEmail(currentUser.email);
  const targetSet = new Set(rawEmails.map((e) => normalizeEmail(e)).filter(Boolean));
  const toProcess: string[] = [];
  let skippedProtected = 0;

  for (const u of existingUsers) {
    const email = normalizeEmail(u.email);
    if (!targetSet.has(email)) continue;
    if (normalizeEmail(u.sourceGroup) !== groupEmail) continue;
    if (
      isPrimaryOwnerEmail(email) ||
      (options.mode === 'revoke_access' && email === callerEmail)
    ) {
      skippedProtected += 1;
      continue;
    }
    toProcess.push(email);
  }

  for (let i = 0; i < toProcess.length; i += 400) {
    const chunk = toProcess.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const email of chunk) {
      const ref = doc(db, AUTHORIZED_USERS_COLLECTION, email);
      if (options.mode === 'revoke_access') {
        batch.delete(ref);
      } else {
        batch.update(ref, {
          sourceGroup: deleteField(),
          updatedByUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        options.mode === 'revoke_access' ? OperationType.DELETE : OperationType.UPDATE,
        AUTHORIZED_USERS_COLLECTION
      );
    }
  }

  const processedSet = new Set(toProcess);
  const projected =
    options.mode === 'revoke_access'
      ? existingUsers.filter((u) => !processedSet.has(normalizeEmail(u.email)))
      : existingUsers.map((u) =>
          processedSet.has(normalizeEmail(u.email))
            ? {email: u.email, sourceGroup: null}
            : {email: u.email, sourceGroup: u.sourceGroup}
        );

  await recalculateAndSaveGroupCounts([groupEmail], projected, currentUser.uid);

  return {affected: toProcess.length, skippedProtected};
}

export type BulkUserAction =
  | {kind: 'assign_group'; group: AuthorizedGroupRecord}
  | {kind: 'detach_group'}
  | {kind: 'set_role'; role: UserRole}
  | {kind: 'add_departments'; departments: string[]}
  | {kind: 'remove_departments'; departments: string[]}
  | {kind: 'set_all_departments'}
  | {kind: 'remove_users'};

export interface BulkUserActionResult {
  affected: number;
  skippedProtected: number;
  skippedEmptyDepartments: number;
  skippedUnchanged: number;
}

export async function bulkUpdateUsers(
  rawEmails: readonly string[],
  existingUsers: readonly AuthorizedUserRecord[],
  action: BulkUserAction
): Promise<BulkUserActionResult> {
  if (getImpersonatedUserEmail()) {
    throw new Error('Return to your own account before updating users in bulk.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    throw new Error('You must be signed in with a verified admin account.');
  }

  const callerEmail = normalizeEmail(currentUser.email);
  const selectedSet = new Set(
    rawEmails
      .map((e) => normalizeEmail(e))
      .filter((e) => isValidEmailAddress(e))
  );
  const targets = existingUsers.filter((u) => selectedSet.has(normalizeEmail(u.email)));

  let skippedProtected = 0;
  let skippedEmptyDepartments = 0;
  let skippedUnchanged = 0;
  const affectedGroups = new Set<string>();
  const ops: Array<
    | {kind: 'delete'; email: string}
    | {kind: 'update'; email: string; payload: Record<string, unknown>; nextGroup?: string | null}
  > = [];

  for (const user of targets) {
    const email = normalizeEmail(user.email);
    const prevGroup = normalizeEmail(user.sourceGroup);

    if (isPrimaryOwnerEmail(email)) {
      skippedProtected += 1;
      continue;
    }

    switch (action.kind) {
      case 'assign_group': {
        const groupEmail = normalizeEmail(action.group.email);
        if (email === groupEmail) {
          skippedProtected += 1;
          continue;
        }
        const role: UserRole = email === callerEmail ? user.role : action.group.role;
        const cleanDepts = action.group.allDepartments
          ? []
          : sanitizeDepartmentList(action.group.departments);
        if (
          prevGroup === groupEmail &&
          user.role === role &&
          user.allDepartments === action.group.allDepartments &&
          (action.group.allDepartments || sameDepartments(user.departments, cleanDepts))
        ) {
          skippedUnchanged += 1;
          continue;
        }
        if (prevGroup) affectedGroups.add(prevGroup);
        affectedGroups.add(groupEmail);
        ops.push({
          kind: 'update',
          email,
          nextGroup: groupEmail,
          payload: {
            role,
            allDepartments: action.group.allDepartments,
            departments: cleanDepts,
            sourceGroup: groupEmail,
            updatedByUid: currentUser.uid,
            updatedAt: serverTimestamp(),
          },
        });
        break;
      }

      case 'detach_group': {
        if (!prevGroup) {
          skippedUnchanged += 1;
          continue;
        }
        affectedGroups.add(prevGroup);
        ops.push({
          kind: 'update',
          email,
          nextGroup: null,
          payload: {
            sourceGroup: deleteField(),
            updatedByUid: currentUser.uid,
            updatedAt: serverTimestamp(),
          },
        });
        break;
      }

      case 'set_role': {
        if (email === callerEmail && action.role !== user.role) {
          skippedProtected += 1;
          continue;
        }
        if (user.role === action.role) {
          skippedUnchanged += 1;
          continue;
        }
        ops.push({
          kind: 'update',
          email,
          payload: {
            role: action.role,
            updatedByUid: currentUser.uid,
            updatedAt: serverTimestamp(),
          },
        });
        break;
      }

      case 'set_all_departments': {
        if (user.allDepartments) {
          skippedUnchanged += 1;
          continue;
        }
        ops.push({
          kind: 'update',
          email,
          payload: {
            allDepartments: true,
            departments: [],
            updatedByUid: currentUser.uid,
            updatedAt: serverTimestamp(),
          },
        });
        break;
      }

      case 'add_departments': {
        if (user.allDepartments) {
          skippedUnchanged += 1;
          continue;
        }
        const nextDepts = mergeDepartments(user.departments, action.departments);
        if (sameDepartments(user.departments, nextDepts)) {
          skippedUnchanged += 1;
          continue;
        }
        ops.push({
          kind: 'update',
          email,
          payload: {
            allDepartments: false,
            departments: nextDepts,
            updatedByUid: currentUser.uid,
            updatedAt: serverTimestamp(),
          },
        });
        break;
      }

      case 'remove_departments': {
        if (user.allDepartments) {
          skippedUnchanged += 1;
          continue;
        }
        const nextDepts = subtractDepartments(user.departments, action.departments);
        if (sameDepartments(user.departments, nextDepts)) {
          skippedUnchanged += 1;
          continue;
        }
        if (nextDepts.length === 0) {
          skippedEmptyDepartments += 1;
          continue;
        }
        ops.push({
          kind: 'update',
          email,
          payload: {
            allDepartments: false,
            departments: nextDepts,
            updatedByUid: currentUser.uid,
            updatedAt: serverTimestamp(),
          },
        });
        break;
      }

      case 'remove_users': {
        if (email === callerEmail) {
          skippedProtected += 1;
          continue;
        }
        if (prevGroup) affectedGroups.add(prevGroup);
        ops.push({kind: 'delete', email});
        break;
      }
    }
  }

  for (let i = 0; i < ops.length; i += 400) {
    const chunk = ops.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, AUTHORIZED_USERS_COLLECTION, op.email);
      if (op.kind === 'delete') {
        batch.delete(ref);
      } else {
        batch.update(ref, op.payload);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        action.kind === 'remove_users' ? OperationType.DELETE : OperationType.UPDATE,
        AUTHORIZED_USERS_COLLECTION
      );
    }
  }

  if (affectedGroups.size > 0 && ops.length > 0) {
    const deletedSet = new Set(
      ops.filter((o) => o.kind === 'delete').map((o) => o.email)
    );
    const groupChangeMap = new Map<string, string | null>();
    for (const o of ops) {
      if (o.kind === 'update' && o.nextGroup !== undefined) {
        groupChangeMap.set(o.email, o.nextGroup);
      }
    }
    const projected = existingUsers
      .filter((u) => !deletedSet.has(normalizeEmail(u.email)))
      .map((u) => {
        const email = normalizeEmail(u.email);
        return groupChangeMap.has(email)
          ? {email: u.email, sourceGroup: groupChangeMap.get(email) ?? null}
          : {email: u.email, sourceGroup: u.sourceGroup};
      });
    await recalculateAndSaveGroupCounts(affectedGroups, projected, currentUser.uid);
  }

  return {
    affected: ops.length,
    skippedProtected,
    skippedEmptyDepartments,
    skippedUnchanged,
  };
}

export type RemoteWorkspaceSettings = Partial<AppSettings> & {
  updatedAt?: string | null;
};

export function subscribeWorkspaceSettings(
  onUpdate: (settings: RemoteWorkspaceSettings | null) => void,
  onError?: (err: Error) => void
): () => void {
  const docPath = `${APP_CONFIG_COLLECTION}/${SETTINGS_DOC_ID}`;
  return onSnapshot(
    doc(db, APP_CONFIG_COLLECTION, SETTINGS_DOC_ID),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const data = snapshot.data() as Record<string, unknown>;
      const sensitivity =
        data.anomalySensitivity === 'sensitive' ||
        data.anomalySensitivity === 'standard' ||
        data.anomalySensitivity === 'strict'
          ? data.anomalySensitivity
          : undefined;
      const threshold =
        typeof data.criticalVolumeThreshold === 'number' &&
        Number.isFinite(data.criticalVolumeThreshold) &&
        data.criticalVolumeThreshold >= 1
          ? Math.round(data.criticalVolumeThreshold)
          : undefined;
      const hiddenViews = Array.isArray(data.hiddenViews)
        ? Array.from(
            new Set(
              data.hiddenViews.filter(
                (v): v is WorkspaceViewId =>
                  typeof v === 'string' && (VALID_VIEW_IDS as readonly string[]).includes(v)
              )
            )
          ).slice(0, MAX_HIDDEN_VIEWS)
        : undefined;
      onUpdate({
        ...(typeof data.anomalyDetectionEnabled === 'boolean'
          ? {anomalyDetectionEnabled: data.anomalyDetectionEnabled}
          : {}),
        ...(sensitivity ? {anomalySensitivity: sensitivity} : {}),
        ...(typeof data.criticalVolumeAlertEnabled === 'boolean'
          ? {criticalVolumeAlertEnabled: data.criticalVolumeAlertEnabled}
          : {}),
        ...(threshold !== undefined ? {criticalVolumeThreshold: threshold} : {}),
        ...(typeof data.freshserviceDomain === 'string'
          ? {freshserviceDomain: data.freshserviceDomain || undefined}
          : {}),
        ...(hiddenViews ? {hiddenViews} : {}),
        hygieneTabMigrated: true,
        updatedAt: timestampToIso(data.updatedAt),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, docPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveWorkspaceSettings(settings: AppSettings): Promise<void> {
  if (getImpersonatedUserEmail()) {
    return;
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) return;

  const hiddenViews = Array.from(
    new Set(
      (settings.hiddenViews ?? []).filter((v) => (VALID_VIEW_IDS as readonly string[]).includes(v))
    )
  ).slice(0, MAX_HIDDEN_VIEWS);

  const threshold = Math.min(
    1_000_000,
    Math.max(1, Math.round(Number(settings.criticalVolumeThreshold) || 400))
  );

  const docPath = `${APP_CONFIG_COLLECTION}/${SETTINGS_DOC_ID}`;
  try {
    await setDoc(doc(db, APP_CONFIG_COLLECTION, SETTINGS_DOC_ID), {
      anomalyDetectionEnabled: Boolean(settings.anomalyDetectionEnabled),
      anomalySensitivity:
        settings.anomalySensitivity === 'sensitive' || settings.anomalySensitivity === 'strict'
          ? settings.anomalySensitivity
          : 'standard',
      criticalVolumeAlertEnabled: Boolean(settings.criticalVolumeAlertEnabled),
      criticalVolumeThreshold: threshold,
      freshserviceDomain: (settings.freshserviceDomain || '').trim().slice(0, MAX_DOMAIN_LENGTH),
      hiddenViews,
      updatedAt: serverTimestamp(),
      updatedByUid: currentUser.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}
