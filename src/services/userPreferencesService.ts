import {doc, getDoc, onSnapshot, serverTimestamp, setDoc, Timestamp, updateDoc} from 'firebase/firestore';
import {
  auth,
  db,
  getImpersonatedUserEmail,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {isValidEmailAddress, MAX_DEPARTMENT_NAME_LENGTH, normalizeEmail} from '../utils/accessControl';

const USER_PREFERENCES_COLLECTION = 'userPreferences';

export const EXPLORER_COLUMN_KEYS = [
  'id',
  'subject',
  'agent',
  'type',
  'priority',
  'status',
  'state',
  'group',
  'source',
  'requester',
  'createdAt',
  'dueBy',
  'firstResponseHours',
  'resolutionHours',
  'sla',
] as const;

export type ExplorerColumnKey = (typeof EXPLORER_COLUMN_KEYS)[number];

export const EXPLORER_MIN_COLUMN_WIDTH = 72;
export const EXPLORER_MAX_COLUMN_WIDTH = 720;
export const EXPLORER_MAX_HIDDEN_COLUMNS = EXPLORER_COLUMN_KEYS.length - 1;

const VALID_COLUMN_KEY_SET = new Set<string>(EXPLORER_COLUMN_KEYS);

export interface ExplorerColumnPreferences {
  order: ExplorerColumnKey[];
  hiddenColumns: ExplorerColumnKey[];
  widths: Partial<Record<ExplorerColumnKey, number>>;
}

export interface RemoteExplorerColumnPreferences extends ExplorerColumnPreferences {
  updatedAt: string | null;
}

function timestampToIso(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as {toDate: unknown}).toDate === 'function'
  ) {
    try {
      return (value as {toDate: () => Date}).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

export function sanitizeExplorerColumnPreferences(
  raw: unknown,
  minWidths?: Partial<Record<ExplorerColumnKey, number>>
): ExplorerColumnPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  // Order: deduplicated valid keys, padded with any missing default keys.
  const seenOrder = new Set<ExplorerColumnKey>();
  const order: ExplorerColumnKey[] = [];
  if (Array.isArray(obj.order)) {
    for (const item of obj.order) {
      if (typeof item === 'string' && VALID_COLUMN_KEY_SET.has(item)) {
        const key = item as ExplorerColumnKey;
        if (!seenOrder.has(key)) {
          seenOrder.add(key);
          order.push(key);
        }
      }
    }
  }
  for (const key of EXPLORER_COLUMN_KEYS) {
    if (!seenOrder.has(key)) order.push(key);
  }

  // Hidden columns: deduplicated valid keys, leaving at least 1 column visible.
  const seenHidden = new Set<ExplorerColumnKey>();
  const hiddenColumns: ExplorerColumnKey[] = [];
  if (Array.isArray(obj.hiddenColumns)) {
    for (const item of obj.hiddenColumns) {
      if (typeof item === 'string' && VALID_COLUMN_KEY_SET.has(item)) {
        const key = item as ExplorerColumnKey;
        if (!seenHidden.has(key) && hiddenColumns.length < EXPLORER_MAX_HIDDEN_COLUMNS) {
          seenHidden.add(key);
          hiddenColumns.push(key);
        }
      }
    }
  }

  // Widths: integer pixel bounds matching Firestore rules [72, 720].
  const widths: Partial<Record<ExplorerColumnKey, number>> = {};
  if (obj.widths && typeof obj.widths === 'object') {
    const rawWidths = obj.widths as Record<string, unknown>;
    for (const key of EXPLORER_COLUMN_KEYS) {
      const value = rawWidths[key];
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        const minW = Math.max(EXPLORER_MIN_COLUMN_WIDTH, minWidths?.[key] ?? EXPLORER_MIN_COLUMN_WIDTH);
        widths[key] = Math.min(EXPLORER_MAX_COLUMN_WIDTH, Math.max(minW, Math.round(value)));
      }
    }
  }

  return {order, hiddenColumns, widths};
}

export function serializeExplorerColumnPreferences(prefs: ExplorerColumnPreferences): string {
  const sanitized = sanitizeExplorerColumnPreferences(prefs);
  const sortedWidths: Record<string, number> = {};
  for (const key of EXPLORER_COLUMN_KEYS) {
    const val = sanitized.widths[key];
    if (val !== undefined) {
      sortedWidths[key] = val;
    }
  }
  const hiddenSorted = [...sanitized.hiddenColumns].sort();
  return JSON.stringify({
    order: sanitized.order,
    hiddenColumns: hiddenSorted,
    widths: sortedWidths,
  });
}

export function subscribeUserExplorerColumnPrefs(
  rawEmail: string,
  onUpdate: (prefs: RemoteExplorerColumnPreferences | null) => void,
  onError?: (err: Error) => void
): () => void {
  if (getImpersonatedUserEmail()) {
    return () => {};
  }
  const email = normalizeEmail(rawEmail);
  const currentEmail = normalizeEmail(auth.currentUser?.email || '');
  if (!isValidEmailAddress(email) || email !== currentEmail) {
    return () => {};
  }

  const docPath = `${USER_PREFERENCES_COLLECTION}/${email}`;
  return onSnapshot(
    doc(db, USER_PREFERENCES_COLLECTION, email),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const data = snapshot.data() as Record<string, unknown>;
      const sanitized = sanitizeExplorerColumnPreferences({
        order: data.explorerColumnOrder,
        hiddenColumns: data.explorerHiddenColumns,
        widths: data.explorerColumnWidths,
      });
      onUpdate({
        ...sanitized,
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

export async function saveUserExplorerColumnPrefs(
  rawEmail: string,
  prefs: ExplorerColumnPreferences
): Promise<void> {
  if (getImpersonatedUserEmail()) {
    return;
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    return;
  }

  const email = normalizeEmail(rawEmail);
  const callerEmail = normalizeEmail(currentUser.email);
  if (!isValidEmailAddress(email) || email !== callerEmail) {
    return;
  }

  const sanitized = sanitizeExplorerColumnPreferences(prefs);
  const cleanWidths: Record<string, number> = {};
  for (const key of EXPLORER_COLUMN_KEYS) {
    const val = sanitized.widths[key];
    if (val !== undefined) {
      cleanWidths[key] = Math.min(
        EXPLORER_MAX_COLUMN_WIDTH,
        Math.max(EXPLORER_MIN_COLUMN_WIDTH, Math.round(val))
      );
    }
  }

  const docPath = `${USER_PREFERENCES_COLLECTION}/${email}`;
  try {
    await setDoc(
      doc(db, USER_PREFERENCES_COLLECTION, email),
      {
        explorerColumnOrder: sanitized.order,
        explorerHiddenColumns: sanitized.hiddenColumns,
        explorerColumnWidths: cleanWidths,
        updatedAt: serverTimestamp(),
        updatedByUid: currentUser.uid,
      },
      {merge: true}
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

const MAX_SELECTED_DEPARTMENTS = 50;

function sanitizeSelectedDepartment(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_DEPARTMENT_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeSelectedDepartments(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = sanitizeSelectedDepartment(item);
    if (!cleaned || cleaned.toLowerCase() === 'all') continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key) && out.length < MAX_SELECTED_DEPARTMENTS) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

export function subscribeUserDepartmentPref(
  rawEmail: string,
  onUpdate: (selectedDepartment: string | null) => void,
  onError?: (err: Error) => void
): () => void {
  if (getImpersonatedUserEmail()) {
    return () => {};
  }
  const email = normalizeEmail(rawEmail);
  const currentEmail = normalizeEmail(auth.currentUser?.email || '');
  if (!isValidEmailAddress(email) || email !== currentEmail) {
    return () => {};
  }

  const docPath = `${USER_PREFERENCES_COLLECTION}/${email}`;
  return onSnapshot(
    doc(db, USER_PREFERENCES_COLLECTION, email),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const data = snapshot.data() as Record<string, unknown>;
      onUpdate(sanitizeSelectedDepartment(data.selectedDepartment));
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

export function subscribeUserDepartmentsPref(
  rawEmail: string,
  onUpdate: (selectedDepartments: string[] | null) => void,
  onError?: (err: Error) => void
): () => void {
  if (getImpersonatedUserEmail()) {
    return () => {};
  }
  const email = normalizeEmail(rawEmail);
  const currentEmail = normalizeEmail(auth.currentUser?.email || '');
  if (!isValidEmailAddress(email) || email !== currentEmail) {
    return () => {};
  }

  const docPath = `${USER_PREFERENCES_COLLECTION}/${email}`;
  return onSnapshot(
    doc(db, USER_PREFERENCES_COLLECTION, email),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const data = snapshot.data() as Record<string, unknown>;
      const multi = sanitizeSelectedDepartments(data.selectedDepartments);
      if (multi !== null) {
        onUpdate(multi);
        return;
      }
      const legacySingle = sanitizeSelectedDepartment(data.selectedDepartment);
      if (legacySingle) {
        onUpdate(legacySingle.toLowerCase() === 'all' ? [] : [legacySingle]);
        return;
      }
      onUpdate(null);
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

export async function saveUserDepartmentPref(
  rawEmail: string,
  department: string
): Promise<void> {
  const cleaned = sanitizeSelectedDepartment(department);
  if (!cleaned) return;
  await saveUserDepartmentsPref(rawEmail, cleaned.toLowerCase() === 'all' ? [] : [cleaned]);
}

export async function saveUserDepartmentsPref(
  rawEmail: string,
  departments: string[]
): Promise<void> {
  if (getImpersonatedUserEmail()) {
    return;
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    return;
  }

  const email = normalizeEmail(rawEmail);
  const callerEmail = normalizeEmail(currentUser.email);
  if (!isValidEmailAddress(email) || email !== callerEmail) {
    return;
  }

  const selectedDepartments = sanitizeSelectedDepartments(departments) ?? [];
  const selectedDepartment =
    selectedDepartments.length === 1 ? selectedDepartments[0] : 'All';

  const docPath = `${USER_PREFERENCES_COLLECTION}/${email}`;
  const ref = doc(db, USER_PREFERENCES_COLLECTION, email);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        selectedDepartment,
        selectedDepartments,
        updatedAt: serverTimestamp(),
        updatedByUid: currentUser.uid,
      });
    } else {
      await setDoc(ref, {
        explorerColumnOrder: [...EXPLORER_COLUMN_KEYS],
        explorerHiddenColumns: [],
        explorerColumnWidths: {},
        selectedDepartment,
        selectedDepartments,
        updatedAt: serverTimestamp(),
        updatedByUid: currentUser.uid,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}


