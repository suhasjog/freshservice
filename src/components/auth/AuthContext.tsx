import React, {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {onAuthStateChanged, signInWithPopup, signOut, type User} from 'firebase/auth';
import {doc, onSnapshot} from 'firebase/firestore';
import {auth, db, googleProvider, handleFirestoreError, OperationType} from '../../firebase';
import {clearSparklineAnomalyCache} from '../charts/DailySparkline';
import {
  type EffectiveUserAccess,
  isPrimaryOwnerEmail,
  normalizeEmail,
  sanitizeDepartmentList,
  type UserRole,
} from '../../utils/accessControl';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  accessLoading: boolean;
  access: EffectiveUserAccess | null;
  isAuthorized: boolean;
  isAdmin: boolean;
  isPrimaryOwner: boolean;
  authError: string | null;
  isSigningIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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
  const [accessLoading, setAccessLoading] = useState(false);
  const [access, setAccess] = useState<EffectiveUserAccess | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setAccess(null);
        setAccessLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;
  const userEmailRaw = user?.email ?? null;
  const userEmailVerified = Boolean(user?.emailVerified);
  const userDisplayName = user?.displayName ?? '';

  useEffect(() => {
    if (!authReady || !uid) {
      setAccess(null);
      setAccessLoading(false);
      return;
    }

    const email = normalizeEmail(userEmailRaw);
    if (!email || !userEmailVerified) {
      setAccess(null);
      setAccessLoading(false);
      setAuthError('A verified Google Workspace email address is required to access this portal.');
      return;
    }

    setAuthError(null);

    if (isPrimaryOwnerEmail(email)) {
      setAccess({
        email,
        displayName: userDisplayName || 'Primary Admin',
        role: 'admin',
        isPrimaryOwner: true,
        allDepartments: true,
        departments: [],
      });
      setAccessLoading(false);
      return;
    }

    setAccessLoading(true);
    const docPath = `authorizedUsers/${email}`;
    const unsubscribe = onSnapshot(
      doc(db, 'authorizedUsers', email),
      (snapshot) => {
        if (!snapshot.exists()) {
          setAccess(null);
          setAccessLoading(false);
          return;
        }
        const data = snapshot.data() as Record<string, unknown>;
        const role: UserRole = data.role === 'admin' ? 'admin' : 'user';
        const allDepartments = Boolean(data.allDepartments);
        const departments = allDepartments
          ? []
          : sanitizeDepartmentList(Array.isArray(data.departments) ? (data.departments as string[]) : []);
        if (!allDepartments && departments.length === 0) {
          setAccess(null);
          setAccessLoading(false);
          setAuthError('Your account has no assigned departments yet. Contact an administrator for access.');
          return;
        }
        const storedName = typeof data.displayName === 'string' ? data.displayName.trim() : '';
        setAccess({
          email,
          displayName: storedName || userDisplayName || email,
          role,
          isPrimaryOwner: false,
          allDepartments,
          departments,
        });
        setAccessLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, docPath);
        } catch {
          // Structured error logged via handleFirestoreError
        }
        setAccess(null);
        setAccessLoading(false);
        setAuthError('Unable to verify your workspace access right now. Please sign in again.');
      }
    );

    return unsubscribe;
  }, [authReady, uid, userEmailRaw, userEmailVerified, userDisplayName]);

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
      await signOut(auth);
      setAccess(null);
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
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to sign out.');
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      accessLoading,
      access,
      isAuthorized: Boolean(user && access),
      isAdmin: access?.role === 'admin',
      isPrimaryOwner: Boolean(access?.isPrimaryOwner),
      authError,
      isSigningIn,
      signInWithGoogle,
      signOutUser,
      clearAuthError,
    }),
    [
      user,
      authReady,
      accessLoading,
      access,
      authError,
      isSigningIn,
      signInWithGoogle,
      signOutUser,
      clearAuthError,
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
