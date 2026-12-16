import React from 'react';
import {AlertTriangle, Loader2, LogOut, Moon, Shield, ShieldAlert, Sun} from 'lucide-react';
import cccfpdShieldEmblem from '../../assets/images/cccfpd_shield_emblem_1795458862781.jpg';
import {PRIMARY_OWNER_EMAIL} from '../../utils/accessControl';
import {useAuth} from './AuthContext';

interface AuthGateProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

const GoogleMark: React.FC = () => (
  <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

export const AuthGate: React.FC<AuthGateProps> = ({theme, onToggleTheme}) => {
  const {user, authReady, accessLoading, authError, isSigningIn, signInWithGoogle, signOutUser} =
    useAuth();

  const isChecking = !authReady || (Boolean(user) && accessLoading);
  const isDenied = authReady && Boolean(user) && !accessLoading;

  const handleSwitchAccount = () => {
    void signInWithGoogle();
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-md-bg text-md-on-surface">
      {/* Left Institutional Panel */}
      <aside className="lg:col-span-6 xl:col-span-7 bg-[#0B1220] text-slate-100 p-8 sm:p-12 lg:p-16 flex flex-col justify-between gap-12 border-b lg:border-b-0 lg:border-r border-slate-800/80">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl overflow-hidden border border-slate-700/80 bg-slate-900 shrink-0 flex items-center justify-center">
            <img
              src={cccfpdShieldEmblem}
              alt="Contra Costa County Fire Protection District Shield Emblem"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <Shield className="w-5 h-5 text-blue-400 sr-only" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-display font-bold tracking-tight text-white">
              FreshOps Analytics
            </div>
            <div className="text-xs text-slate-400">
              Contra Costa County Fire Protection District
            </div>
          </div>
        </div>

        <div className="max-w-xl space-y-6">
          <h1 className="text-3xl sm:text-4xl xl:text-[2.75rem] font-display font-bold tracking-tight leading-[1.12] text-white [text-wrap:balance]">
            Service desk visibility, scoped to your department.
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-lg">
            Monitor Freshservice ticket volume, SLA responsiveness, resolution hygiene, and
            battalion trends from one internal operations portal.
          </p>

          <dl className="pt-4 divide-y divide-slate-800/90 border-t border-slate-800/90 text-sm">
            <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
              <dt className="font-semibold text-white">Workspace sign-in</dt>
              <dd className="sm:col-span-2 text-slate-400">
                Single sign-on with your verified Google Workspace account.
              </dd>
            </div>
            <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
              <dt className="font-semibold text-white">Approved access only</dt>
              <dd className="sm:col-span-2 text-slate-400">
                Accounts must be explicitly authorized by an administrator before viewing tickets.
              </dd>
            </div>
            <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
              <dt className="font-semibold text-white">Department scoping</dt>
              <dd className="sm:col-span-2 text-slate-400">
                Dashboards, explorer tables, and exports are limited to each user&apos;s assigned
                departments.
              </dd>
            </div>
          </dl>
        </div>

        <p className="text-xs text-slate-500">
          CCCFPD Internal IT &amp; Facilities Operations Portal
        </p>
      </aside>

      {/* Right Sign-In / Access Panel */}
      <main className="lg:col-span-6 xl:col-span-5 relative flex items-center justify-center p-6 sm:p-10 lg:p-12 bg-md-bg">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="absolute top-5 right-5 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5 text-md-warning" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-md-primary" />
          )}
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>

        <div className="w-full max-w-md bg-md-surface-lowest border border-md-outline-variant/75 rounded-3xl p-8 sm:p-10 space-y-6">
          {isChecking ? (
            <div className="py-10 flex flex-col items-center text-center gap-3.5">
              <Loader2 className="w-7 h-7 text-md-primary animate-spin" />
              <div className="space-y-1">
                <h2 className="text-lg font-display font-semibold text-md-on-surface">
                  Verifying workspace access
                </h2>
                <p className="text-xs text-md-on-surface-variant">
                  Checking your account permissions and assigned departments…
                </p>
              </div>
            </div>
          ) : isDenied && user ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-6 h-6 text-md-error shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <h2 className="text-xl font-display font-bold text-md-on-surface">
                    Access not granted
                  </h2>
                  <p className="text-sm text-md-on-surface-variant leading-relaxed">
                    You are signed in as{' '}
                    <span className="font-mono text-xs text-md-on-surface font-medium break-all">
                      {user.email}
                    </span>
                    , which has not been added to the approved users list.
                  </p>
                </div>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-md-error-container/60 border border-md-error/35 text-xs text-md-on-error-container"
                >
                  <AlertTriangle className="w-4 h-4 text-md-error shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <p className="text-xs text-md-on-surface-variant leading-relaxed border-t border-md-outline-variant/60 pt-4">
                Contact{' '}
                <span className="font-medium text-md-on-surface">{PRIMARY_OWNER_EMAIL}</span> to
                request access for your Google Workspace account and assigned department.
              </p>

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={handleSwitchAccount}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-5 py-2.5 text-sm font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer whitespace-nowrap"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <GoogleMark />
                  )}
                  <span>Sign in with another account</span>
                </button>
                <button
                  type="button"
                  onClick={signOutUser}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4 text-md-on-surface-variant" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-2">
                <h2 className="text-2xl font-display font-bold tracking-tight text-md-on-surface">
                  Sign in
                </h2>
                <p className="text-sm text-md-on-surface-variant leading-relaxed">
                  Use your approved Google Workspace account to open the analytics portal.
                </p>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-md-error-container/60 border border-md-error/35 text-xs text-md-on-error-container"
                >
                  <AlertTriangle className="w-4 h-4 text-md-error shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="button"
                disabled={isSigningIn}
                onClick={signInWithGoogle}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-3 px-6 py-3 text-sm font-semibold rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-60 transition-colors cursor-pointer shadow-xs whitespace-nowrap"
              >
                {isSigningIn ? (
                  <Loader2 className="w-4 h-4 text-md-primary animate-spin" />
                ) : (
                  <GoogleMark />
                )}
                <span>{isSigningIn ? 'Signing in…' : 'Sign in with Google Workspace'}</span>
              </button>

              <p className="text-xs text-md-on-surface-variant leading-relaxed border-t border-md-outline-variant/60 pt-4">
                Access is limited to users explicitly added by{' '}
                <span className="font-medium text-md-on-surface">{PRIMARY_OWNER_EMAIL}</span>.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
