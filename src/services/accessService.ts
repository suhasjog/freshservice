import {
  collection,
  deleteDoc,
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
} from 'firebase/firestore';
import {auth, db, getImpersonatedUserEmail, handleFirestoreError, OperationType} from '../firebase';
import type {AppSettings, WorkspaceViewId} from '../types/ticket';
import {
  type AuthorizedUserRecord,
  isPrimaryOwnerEmail,
  isValidEmailAddress,
  MAX_DOMAIN_LENGTH,
  MAX_HIDDEN_VIEWS,
  normalizeEmail,
  sanitizeDepartmentList,
  sanitizeDisplayName,
  type UserRole,
} from '../utils/accessControl';

const AUTHORIZED_USERS_COLLECTION = 'authorizedUsers';
const APP_CONFIG_COLLECTION = 'appConfig';
const SETTINGS_DOC_ID = 'settings';

const VALID_VIEW_IDS: readonly WorkspaceViewId[] = [
  'overview',
  'simple',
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
        list.push({
          email,
          displayName: typeof data.displayName === 'string' ? data.displayName : '',
          role,
          allDepartments,
          departments,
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
