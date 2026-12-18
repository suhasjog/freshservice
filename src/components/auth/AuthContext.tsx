import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {onAuthStateChanged, signInWithPopup, signOut, type User} from 'firebase/auth';
import {doc, onSnapshot} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  setImpersonatedUserEmail,
} from '../../firebase';
import {clearSparklineAnomalyCache} from '../charts/DailySparkline';
import {
  type AuthorizedUserRecord,
  canAssumeIdentity,
  type EffectiveUserAccess,
  isPrimaryOwnerEmail,
  isValidEmailAddress,
  normalizeEmail,
  sanitizeDepartmentList,
  type UserRole,
} from '../../utils/accessControl';

const IMPERSONATION_STORAGE_KEY = 'freshops_impersonate_v1';
const WORKSPACE_URL_PARAMS = [
  'view',
  'dept',
  'gran',
  'period',
  'focusChart',
  'chart',
  'drill',
  'explorer',
] as const;

export interface StartImpersonationResult {
  ok: boolean;
  error?: string;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  accessLoading: boolean;
  access: EffectiveUserAccess | null;
  realAccess: EffectiveUserAccess | null;
  isAuthorized: boolean;
  isAdmin: boolean;
  realIsAdmin: boolean;
  isPrimaryOwner: boolean;
  isImpersonating: boolean;
  isResolvingImpersonation: boolean;
  impersonationNotice: string | null;
  authError: string | null;
  isSigningIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
  startImpersonation: (target: AuthorizedUserRecord) => StartImpersonationResult;
  stopImpersonation: () => void;
  clearImpersonationNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function clearAiInsightsSessionCache(): void {
  clearSparklineAnomalyCache();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith('freshops_ai_insights_')) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

function clearWorkspaceUrlParams(): void {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of WORKSPACE_URL_PARAMS) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const qs = url.searchParams.toString();
      window.history.replaceState(null, '', `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`);
    }
  } catch {
    // Ignore history restrictions inside sandboxed frames
  }
}

function readSavedImpersonation(actorEmail: string): string | null {
  try {
    const raw = sessionStorage.getItem(IMPERSONATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {actor?: unknown; target?: unknown} | null;
    if (!parsed || typeof parsed.actor !== 'string' || typeof parsed.target !== 'string') {
      return null;
    }
    const actor = normalizeEmail(parsed.actor);
    const target = normalizeEmail(parsed.target);
    if (actor !== normalizeEmail(actorEmail)) return null;
    if (!isValidEmailAddress(target) || isPrimaryOwnerEmail(target) || target === actor) {
      return null;
    }
    return target;
  } catch {
    return null;
  }
}

function writeSavedImpersonation(actorEmail: string, targetEmail: string): void {
  try {
    sessionStorage.setItem(
      IMPERSONATION_STORAGE_KEY,
      JSON.stringify({actor: normalizeEmail(actorEmail), target: normalizeEmail(targetEmail)})
    );
  } catch {
    // Ignore storage quota / sandbox errors
  }
}

function removeSavedImpersonation(): void {
  try {
    sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

function parseAccessDocument(
  email: string,
  data: Record<string, unknown>,
  fallbackName = ''
): EffectiveUserAccess | null {
  const role: UserRole = data.role === 'admin' ? 'admin' : 'user';
  const allDepartments = Boolean(data.allDepartments);
  const departments = allDepartments
    ? []
    : sanitizeDepartmentList(Array.isArray(data.departments) ? (data.departments as string[]) : []);
  if (!allDepartments && departments.length === 0) {
    return null;
  }
  const storedName = typeof data.displayName === 'string' ? data.displayName.trim() : '';
  return {
    email,
    displayName: storedName || fallbackName || email,
    role,
    isPrimaryOwner: false,
    allDepartments,
    departments,
  };
}

function friendlyAuthError(error: unknown): string | null {
  const code =
    error && typeof error === 'object' && 'code' in error ? String((error as {code: unknown}).code) : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return null;
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized in Firebase Authentication settings.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google sign-in. Check your connection and try again.';
  }
  return error instanceof Error ? error.message : 'Unable to complete Google sign-in. Please try again.';
}

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [realAccessLoading, setRealAccessLoading] = useState(false);
  const [realAccess, setRealAccess] = useState<EffectiveUserAccess | null>(null);
  const [impersonatedEmail, setImpersonatedEmail] = useState<string | null>(null);
  const [impersonatedAccess, setImpersonatedAccess] = useState<EffectiveUserAccess | null>(null);
  const [impersonationNotice, setImpersonationNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const realAccessRef = useRef<EffectiveUserAccess | null>(null);
  realAccessRef.current = realAccess;
  const impersonatedEmailRef = useRef<string | null>(null);
  impersonatedEmailRef.current = impersonatedEmail;
  const restoredForActorRef = useRef<string | null>(null);

  const clearImpersonationInternal = useCallback((notice?: string) => {
    const hadImpersonation = Boolean(impersonatedEmailRef.current);
    impersonatedEmailRef.current = null;
    setImpersonatedUserEmail(null);
    removeSavedImpersonation();
    setImpersonatedEmail(null);
    setImpersonatedAccess(null);
    if (hadImpersonation) {
      clearAiInsightsSessionCache();
    }
    if (notice) {
      setImpersonationNotice(notice);
    }
  }, []);

  useEffect(() => {
    return () => {
      setImpersonatedUserEmail(null);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        restoredForActorRef.current = null;
        setRealAccess(null);
        setRealAccessLoading(false);
        clearImpersonationInternal();
        setImpersonationNotice(null);
      }
    });
    return unsubscribe;
  }, [clearImpersonationInternal]);

  const uid = user?.uid ?? null;
  const userEmailRaw = user?.email ?? null;
  const userEmailVerified = Boolean(user?.emailVerified);
  const userDisplayName = user?.displayName ?? '';

  useEffect(() => {
    if (!authReady || !uid) {
      restoredForActorRef.current = null;
      setRealAccess(null);
      setRealAccessLoading(false);
      clearImpersonationInternal();
      return;
    }

    const email = normalizeEmail(userEmailRaw);
    if (!email || !userEmailVerified) {
      restoredForActorRef.current = null;
      setRealAccess(null);
      setRealAccessLoading(false);
      clearImpersonationInternal();
      setAuthError('A verified Google Workspace email address is required to access this portal.');
      return;
    }

    setAuthError(null);

    const restoreSavedForAdmin = (nextReal: EffectiveUserAccess) => {
      const actorChanged = restoredForActorRef.current !== nextReal.email;
      if (actorChanged) {
        restoredForActorRef.current = nextReal.email;
        if (impersonatedEmailRef.current) {
          clearImpersonationInternal();
        }
      }
      if (nextReal.role !== 'admin') {
        if (impersonatedEmailRef.current) {
          clearImpersonationInternal('Your admin access changed. Returned to your own account.');
        } else {
          removeSavedImpersonation();
          setImpersonatedUserEmail(null);
        }
        return;
      }
      if (actorChanged) {
        const savedTarget = readSavedImpersonation(nextReal.email);
        if (savedTarget) {
          impersonatedEmailRef.current = savedTarget;
          setImpersonatedUserEmail(savedTarget);
          setImpersonatedEmail(savedTarget);
          setImpersonatedAccess(null);
        }
      }
    };

    if (isPrimaryOwnerEmail(email)) {
      const ownerAccess: EffectiveUserAccess = {
        email,
        displayName: userDisplayName || 'Primary Admin',
        role: 'admin',
        isPrimaryOwner: true,
        allDepartments: true,
        departments: [],
      };
      realAccessRef.current = ownerAccess;
      restoreSavedForAdmin(ownerAccess);
      setRealAccess(ownerAccess);
      setRealAccessLoading(false);
      return;
    }

    setRealAccessLoading(true);
    const docPath = `authorizedUsers/${email}`;
    const unsubscribe = onSnapshot(
      doc(db, 'authorizedUsers', email),
      (snapshot) => {
        if (!snapshot.exists()) {
          realAccessRef.current = null;
          setRealAccess(null);
          setRealAccessLoading(false);
          clearImpersonationInternal();
          return;
        }
        const parsed = parseAccessDocument(
          email,
          snapshot.data() as Record<string, unknown>,
          userDisplayName
        );
        if (!parsed) {
          realAccessRef.current = null;
          setRealAccess(null);
          setRealAccessLoading(false);
          clearImpersonationInternal();
          setAuthError('Your account has no assigned departments yet. Contact an administrator for access.');
          return;
        }
        realAccessRef.current = parsed;
        restoreSavedForAdmin(parsed);
        setRealAccess(parsed);
        setRealAccessLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, docPath);
        } catch {
          // Structured error logged via handleFirestoreError
        }
        realAccessRef.current = null;
        setRealAccess(null);
        setRealAccessLoading(false);
        clearImpersonationInternal();
        setAuthError('Unable to verify your workspace access right now. Please sign in again.');
      }
    );

    return unsubscribe;
  }, [authReady, uid, userEmailRaw, userEmailVerified, userDisplayName, clearImpersonationInternal]);

  const realEmail = realAccess?.email ?? null;
  const realRole = realAccess?.role ?? null;
  const realScopeKey = realAccess
    ? realAccess.allDepartments
      ? '__ALL__'
      : realAccess.departments
          .map((d) => d.trim().toLowerCase())
          .sort()
          .join('|')
    : '';

  // Keep impersonated user permissions synchronized live and exit if removed or out of scope
  useEffect(() => {
    if (!impersonatedEmail) return;
    const actor = realAccessRef.current;
    if (!actor || actor.role !== 'admin') {
      clearImpersonationInternal('Your admin access changed. Returned to your own account.');
      return;
    }
    if (
      !isValidEmailAddress(impersonatedEmail) ||
      isPrimaryOwnerEmail(impersonatedEmail) ||
      impersonatedEmail === actor.email
    ) {
      clearImpersonationInternal();
      return;
    }

    setImpersonatedUserEmail(impersonatedEmail);
    const docPath = `authorizedUsers/${impersonatedEmail}`;
    const unsubscribe = onSnapshot(
      doc(db, 'authorizedUsers', impersonatedEmail),
      (snapshot) => {
        const currentActor = realAccessRef.current;
        if (!currentActor || currentActor.role !== 'admin') {
          clearImpersonationInternal('Your admin access changed. Returned to your own account.');
          return;
        }
        if (!snapshot.exists()) {
          clearImpersonationInternal(
            `Stopped viewing as ${impersonatedEmail} because the account was removed.`
          );
          return;
        }
        const parsed = parseAccessDocument(
          impersonatedEmail,
          snapshot.data() as Record<string, unknown>
        );
        if (!parsed) {
          clearImpersonationInternal(
            `Stopped viewing as ${impersonatedEmail} because they have no assigned departments.`
          );
          return;
        }
        const check = canAssumeIdentity(currentActor, parsed);
        if (!check.allowed) {
          clearImpersonationInternal(
            check.reason
              ? `Returned to your account: ${check.reason}`
              : 'Returned to your account because permissions changed.'
          );
          return;
        }
        setImpersonatedAccess(parsed);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, docPath);
        } catch {
          // Structured error logged via handleFirestoreError
        }
        clearImpersonationInternal(
          `Unable to verify access for ${impersonatedEmail}. Returned to your account.`
        );
      }
    );

    return unsubscribe;
  }, [impersonatedEmail, realEmail, realRole, realScopeKey, clearImpersonationInternal]);

  const startImpersonation = useCallback(
    (target: AuthorizedUserRecord): StartImpersonationResult => {
      const actor = realAccessRef.current;
      const check = canAssumeIdentity(actor, target);
      if (!check.allowed || !actor) {
        return {ok: false, error: check.reason || 'Unable to view as this user.'};
      }
      const targetEmail = normalizeEmail(target.email);
      const nextAccess: EffectiveUserAccess = {
        email: targetEmail,
        displayName: target.displayName.trim() || targetEmail,
        role: target.role === 'admin' ? 'admin' : 'user',
        isPrimaryOwner: false,
        allDepartments: Boolean(target.allDepartments),
        departments: target.allDepartments ? [] : sanitizeDepartmentList(target.departments),
      };
      clearAiInsightsSessionCache();
      clearWorkspaceUrlParams();
      setImpersonationNotice(null);
      writeSavedImpersonation(actor.email, targetEmail);
      impersonatedEmailRef.current = targetEmail;
      setImpersonatedUserEmail(targetEmail);
      setImpersonatedEmail(targetEmail);
      setImpersonatedAccess(nextAccess);
      return {ok: true};
    },
    []
  );

  const stopImpersonation = useCallback(() => {
    clearWorkspaceUrlParams();
    clearImpersonationInternal();
    setImpersonationNotice(null);
  }, [clearImpersonationInternal]);

  const clearImpersonationNotice = useCallback(() => setImpersonationNotice(null), []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg = friendlyAuthError(error);
      if (msg) setAuthError(msg);
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      clearImpersonationInternal();
      setImpersonationNotice(null);
      await signOut(auth);
      realAccessRef.current = null;
      setRealAccess(null);
      clearAiInsightsSessionCache();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to sign out.');
    }
  }, [clearImpersonationInternal]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const isResolvingImpersonation = Boolean(
    realAccess &&
      impersonatedEmail &&
      (!impersonatedAccess || impersonatedAccess.email !== impersonatedEmail)
  );
  const isImpersonating = Boolean(
    realAccess &&
      realAccess.role === 'admin' &&
      impersonatedEmail &&
      impersonatedAccess &&
      impersonatedAccess.email === impersonatedEmail
  );
  const effectiveAccess = isImpersonating ? impersonatedAccess : realAccess;
  const accessLoading = realAccessLoading || isResolvingImpersonation;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      accessLoading,
      access: effectiveAccess,
      realAccess,
      isAuthorized: Boolean(user && realAccess && !isResolvingImpersonation),
      isAdmin: effectiveAccess?.role === 'admin',
      realIsAdmin: realAccess?.role === 'admin',
      isPrimaryOwner: Boolean(effectiveAccess?.isPrimaryOwner),
      isImpersonating,
      isResolvingImpersonation,
      impersonationNotice,
      authError,
      isSigningIn,
      signInWithGoogle,
      signOutUser,
      clearAuthError,
      startImpersonation,
      stopImpersonation,
      clearImpersonationNotice,
    }),
    [
      user,
      authReady,
      accessLoading,
      effectiveAccess,
      realAccess,
      isResolvingImpersonation,
      isImpersonating,
      impersonationNotice,
      authError,
      isSigningIn,
      signInWithGoogle,
      signOutUser,
      clearAuthError,
      startImpersonation,
      stopImpersonation,
      clearImpersonationNotice,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
