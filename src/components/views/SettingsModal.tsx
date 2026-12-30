import React, {useEffect, useState} from 'react';
import {
  Activity,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  Moon,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {AnomalySensitivity, AppSettings, WorkspaceViewId} from '../../types/ticket';
import type {AuthorizedUserRecord, EffectiveUserAccess} from '../../utils/accessControl';
import {DEFAULT_HIDDEN_VIEWS, type ThemeMode} from '../../App';
import {
  DEFAULT_FRESHSERVICE_DOMAIN,
  normalizeFreshserviceHost,
} from '../../utils/freshserviceUrl';
import {UserAccessSection} from './UserAccessSection';

export type SettingsSectionId = 'general' | 'users';

interface SettingsModalProps {
  isOpen: boolean;
  isAdmin: boolean;
  currentUserEmail: string;
  realUserEmail: string;
  realAccess: EffectiveUserAccess;
  isImpersonating: boolean;
  onImpersonateUser: (user: AuthorizedUserRecord) => {ok: boolean; error?: string};
  onStopImpersonation: () => void;
  availableDepartments: string[];
  initialSection?: SettingsSectionId;
  onClose: () => void;
  settings: AppSettings;
  currentFilteredCount: number;
  activeScopeLabel: string;
  detectedFreshserviceDomain?: string | null;
  onChangeSettings: (next: AppSettings) => void;
  onResetDefaults: () => void;
  theme?: ThemeMode;
  onChangeTheme?: (next: ThemeMode) => void;
}

const SENSITIVITY_OPTIONS: Array<{
  id: AnomalySensitivity;
  label: string;
  rule: string;
  description: string;
}> = [
  {
    id: 'sensitive',
    label: 'Sensitive',
    rule: '±10% / 0.85σ',
    description: 'Surfaces subtle shifts and early-warning spikes or dips.',
  },
  {
    id: 'standard',
    label: 'Standard',
    rule: '±15% / 1.10σ',
    description: 'Balanced statistical threshold for clear operational outliers.',
  },
  {
    id: 'strict',
    label: 'Strict',
    rule: '±25% / 1.45σ',
    description: 'Flags only major structural surges or severe drops in volume.',
  },
];

const QUICK_THRESHOLDS = [100, 250, 400, 500];

const WORKSPACE_VIEW_OPTIONS: Array<{
  id: WorkspaceViewId;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'simple',
    label: 'Executive Dashboard - Facilities',
    description: 'Facilities ticket dashboard, weekly trends, and AI summary.',
    icon: LayoutGrid,
  },
  {
    id: 'queue',
    label: 'My Queue',
    description: 'Tickets assigned to you plus unassigned queue tickets.',
    icon: Inbox,
  },
  {
    id: 'overview',
    label: 'Overview',
    description: 'Full IT Service Desk operational trends and breakdowns.',
    icon: LayoutDashboard,
  },
  {
    id: 'executive',
    label: 'Executive Dashboard',
    description: 'Organization-wide leadership KPIs and group scorecards.',
    icon: Briefcase,
  },
  {
    id: 'workload',
    label: 'Agent Workload',
    description: 'Weekly agent capacity, backlog, and balance matrix.',
    icon: Users,
  },
  {
    id: 'forecast',
    label: 'Resolution & Forecast',
    description: 'Resolution velocity and multi-week staffing forecast.',
    icon: TrendingUp,
  },
  {
    id: 'hygiene',
    label: 'Ticket Hygiene',
    description: 'Unassigned tickets, open > 8 hrs, and closed without resolution.',
    icon: ShieldCheck,
  },
  {
    id: 'explorer',
    label: 'Ticket Explorer',
    description: 'Filterable, sortable ticket table with CSV export.',
    icon: Search,
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  isAdmin,
  currentUserEmail,
  realUserEmail,
  realAccess,
  isImpersonating,
  onImpersonateUser,
  onStopImpersonation,
  availableDepartments,
  initialSection = 'general',
  onClose,
  settings,
  currentFilteredCount,
  activeScopeLabel,
  detectedFreshserviceDomain,
  onChangeSettings,
  onResetDefaults,
  theme = 'dark',
  onChangeTheme,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [thresholdDraft, setThresholdDraft] = useState<string>(
    String(settings.criticalVolumeThreshold)
  );

  useEffect(() => {
    setThresholdDraft(String(settings.criticalVolumeThreshold));
  }, [settings.criticalVolumeThreshold, isOpen]);

  useEffect(() => {
    if (isOpen) {
      setActiveSection(initialSection);
    }
  }, [isOpen, initialSection]);

  useEffect(() => {
    if (!isOpen || !isAdmin) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isAdmin, onClose]);

  if (!isOpen || !isAdmin) return null;

  const hiddenViews = settings.hiddenViews ?? [];
  const visibleViewCount = WORKSPACE_VIEW_OPTIONS.filter(
    (v) => !hiddenViews.includes(v.id)
  ).length;

  const isDefaultHidden =
    hiddenViews.length === DEFAULT_HIDDEN_VIEWS.length &&
    DEFAULT_HIDDEN_VIEWS.every((id) => hiddenViews.includes(id));

  const isDefault =
    settings.anomalyDetectionEnabled &&
    settings.anomalySensitivity === 'standard' &&
    !settings.criticalVolumeAlertEnabled &&
    settings.criticalVolumeThreshold === 400 &&
    !settings.freshserviceDomain &&
    isDefaultHidden;

  const toggleViewVisibility = (viewId: WorkspaceViewId) => {
    const isCurrentlyHidden = hiddenViews.includes(viewId);
    if (!isCurrentlyHidden && visibleViewCount <= 1) {
      return; // Keep at least one view visible
    }
    const nextHidden = isCurrentlyHidden
      ? hiddenViews.filter((id) => id !== viewId)
      : [...hiddenViews, viewId];
    onChangeSettings({
      ...settings,
      hiddenViews: nextHidden,
    });
  };

  const isAlertTriggered =
    settings.criticalVolumeAlertEnabled &&
    settings.criticalVolumeThreshold > 0 &&
    currentFilteredCount > settings.criticalVolumeThreshold;

  const handleThresholdInputChange = (raw: string) => {
    setThresholdDraft(raw);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      onChangeSettings({
        ...settings,
        criticalVolumeAlertEnabled: true,
        criticalVolumeThreshold: parsed,
      });
    }
  };

  const handleThresholdBlur = () => {
    const parsed = Number.parseInt(thresholdDraft, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setThresholdDraft(String(settings.criticalVolumeThreshold));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-md-scrim/45 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Analytics Settings"
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-md-surface-lowest border border-md-outline-variant/70 rounded-3xl p-6 space-y-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-4 pb-4 border-b border-md-outline-variant/60">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-md-primary" />
                <h2 className="text-base font-display font-semibold text-md-on-surface">
                  Analytics Settings
                </h2>
              </div>
              <p className="text-xs text-md-on-surface-variant mt-1">
                Manage shared workspace configuration and approved user access. Visible to administrators only.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-1.5 rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Settings sections"
            className="inline-flex items-center gap-1 p-1 rounded-full bg-md-surface-container border border-md-outline-variant/60"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'general'}
              onClick={() => setActiveSection('general')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                activeSection === 'general'
                  ? 'bg-md-surface-lowest text-md-on-surface shadow-xs'
                  : 'text-md-on-surface-variant hover:text-md-on-surface'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              General Settings
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'users'}
              onClick={() => setActiveSection('users')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                activeSection === 'users'
                  ? 'bg-md-surface-lowest text-md-on-surface shadow-xs'
                  : 'text-md-on-surface-variant hover:text-md-on-surface'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Users &amp; Access
            </button>
          </div>
        </div>

        {isImpersonating && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-md-warning-container border border-md-warning/40 text-xs text-md-on-warning-container"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <UserCheck className="w-4 h-4 text-md-warning shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                Viewing as <strong className="font-semibold font-mono">{currentUserEmail}</strong>.
                Workspace settings and user access are read-only until you return to your own
                account.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStopImpersonation();
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-full bg-md-on-warning-container text-md-warning-container hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
            >
              Return to my account
            </button>
          </div>
        )}

        {activeSection === 'users' ? (
          <UserAccessSection
            currentUserEmail={currentUserEmail}
            realUserEmail={realUserEmail}
            realAccess={realAccess}
            isImpersonating={isImpersonating}
            onImpersonateUser={(target) => {
              const result = onImpersonateUser(target);
              if (result.ok) {
                onClose();
              }
              return result;
            }}
            availableDepartments={availableDepartments}
          />
        ) : (
        <fieldset disabled={isImpersonating} className={`space-y-6 min-w-0 border-0 p-0 m-0 ${isImpersonating ? 'opacity-65' : ''}`}>
        {/* Workspace Views Visibility Section */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
              Workspace Views (Left Sidebar)
            </div>
            {hiddenViews.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onChangeSettings({
                    ...settings,
                    hiddenViews: [],
                  })
                }
                className="text-xs font-medium text-md-primary hover:underline cursor-pointer"
              >
                Show all ({WORKSPACE_VIEW_OPTIONS.length})
              </button>
            )}
          </div>
          <p className="text-xs text-md-on-surface-variant">
            Show or hide any workspace view from the left sidebar and navigation. By default,
            Executive Dashboard - Facilities, Agent Workload, and Ticket Hygiene are shown. At least
            one view must remain visible.
          </p>

          <div className="rounded-2xl border border-md-outline-variant/60 bg-md-surface-low divide-y divide-md-outline-variant/50 overflow-hidden">
            {WORKSPACE_VIEW_OPTIONS.map((view) => {
              const Icon = view.icon;
              const isVisible = !hiddenViews.includes(view.id);
              const isLastVisible = isVisible && visibleViewCount <= 1;
              return (
                <div
                  key={view.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <Icon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isVisible ? 'text-md-primary' : 'text-md-outline'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs sm:text-sm font-semibold ${
                            isVisible ? 'text-md-on-surface' : 'text-md-on-surface-variant line-through'
                          }`}
                        >
                          {view.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                            isVisible ? 'text-md-tertiary' : 'text-md-on-surface-variant'
                          }`}
                        >
                          {isVisible ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3" />
                          )}
                          {isVisible ? 'Shown' : 'Hidden'}
                        </span>
                      </div>
                      <p className="text-[11px] text-md-on-surface-variant truncate">
                        {view.description}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isVisible}
                    disabled={isLastVisible}
                    aria-label={`${isVisible ? 'Hide' : 'Show'} ${view.label} view`}
                    title={
                      isLastVisible
                        ? 'At least one workspace view must remain visible'
                        : `${isVisible ? 'Hide' : 'Show'} ${view.label}`
                    }
                    onClick={() => toggleViewVisibility(view.id)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary ${
                      isLastVisible ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      isVisible
                        ? 'bg-md-primary border-md-primary'
                        : 'bg-md-surface-container-high border-md-outline-variant'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-md-on-primary shadow-xs transition-transform ${
                        isVisible ? 'translate-x-6' : 'translate-x-1 bg-md-outline'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Appearance Section */}
        {onChangeTheme && (
          <div className="pt-4 border-t border-md-outline-variant/60 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
              Appearance
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl border border-md-outline-variant/60 bg-md-surface-low">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-md-on-surface">
                  Color Theme
                </div>
                <p className="text-xs text-md-on-surface-variant">
                  Switch between Material Dark Mode and Material Light Mode.
                </p>
              </div>
              <div className="inline-flex rounded-full p-1 border border-md-outline-variant/60 bg-md-surface-container">
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer ${
                    theme === 'light'
                      ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Overview Chart Settings Section */}
        <div className="pt-4 border-t border-md-outline-variant/60 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
            Overview Charts
          </div>

          <div className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-md-outline-variant/60 bg-md-surface-low">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-md-primary" />
                <label
                  htmlFor="anomaly-detection-switch"
                  className="text-sm font-semibold text-md-on-surface cursor-pointer"
                >
                  Anomaly Detection
                </label>
                <span
                  className={`text-[11px] font-mono tabular-nums font-medium ${
                    settings.anomalyDetectionEnabled ? 'text-md-tertiary' : 'text-md-on-surface-variant'
                  }`}
                >
                  {settings.anomalyDetectionEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p className="text-xs text-md-on-surface-variant leading-relaxed">
                Highlights significant deviations (spikes and dips) in incoming ticket volume within Overview charts, including baseline reference bounds and High-Impact Incident vs. Planned Change attribution.
              </p>
            </div>

            <button
              id="anomaly-detection-switch"
              type="button"
              role="switch"
              aria-checked={settings.anomalyDetectionEnabled}
              aria-label="Toggle Anomaly Detection in Overview charts"
              onClick={() =>
                onChangeSettings({
                  ...settings,
                  anomalyDetectionEnabled: !settings.anomalyDetectionEnabled,
                })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary ${
                settings.anomalyDetectionEnabled
                  ? 'bg-md-primary border-md-primary'
                  : 'bg-md-surface-container-high border-md-outline-variant'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-md-on-primary shadow-xs transition-transform ${
                  settings.anomalyDetectionEnabled ? 'translate-x-6' : 'translate-x-1 bg-md-outline'
                }`}
              />
            </button>
          </div>

          {/* Deviation Sensitivity Threshold */}
          <div
            className={`space-y-2.5 transition-opacity ${
              settings.anomalyDetectionEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-md-on-surface">
                Deviation Sensitivity
              </span>
              <span className="text-[11px] text-md-on-surface-variant font-mono tabular-nums">
                Applies to Overview volume trend
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {SENSITIVITY_OPTIONS.map((opt) => {
                const active = settings.anomalySensitivity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!settings.anomalyDetectionEnabled}
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        anomalySensitivity: opt.id,
                      })
                    }
                    className={`text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                      active
                        ? 'border-md-primary bg-md-primary-container/40'
                        : 'border-md-outline-variant/70 bg-md-surface-lowest hover:bg-md-surface-low'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-semibold ${
                          active ? 'text-md-on-primary-container' : 'text-md-on-surface'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-md-on-surface-variant">
                        {opt.rule}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-md-on-surface-variant leading-snug">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Volume Threshold Alert Section */}
        <div className="pt-4 border-t border-md-outline-variant/60 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
            Volume Threshold Alerts
          </div>

          <div className="p-4 rounded-2xl border border-md-outline-variant/60 bg-md-surface-low space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`w-4 h-4 ${
                      isAlertTriggered ? 'text-md-error' : 'text-md-warning'
                    }`}
                  />
                  <label
                    htmlFor="critical-volume-switch"
                    className="text-sm font-semibold text-md-on-surface cursor-pointer"
                  >
                    Critical Volume Alert
                  </label>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-medium ${
                      settings.criticalVolumeAlertEnabled ? 'text-md-tertiary' : 'text-md-on-surface-variant'
                    }`}
                  >
                    {settings.criticalVolumeAlertEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <p className="text-xs text-md-on-surface-variant leading-relaxed">
                  Display visual alerts whenever incoming tickets in the current filtered view exceed your critical volume threshold.
                </p>
              </div>

              <button
                id="critical-volume-switch"
                type="button"
                role="switch"
                aria-checked={settings.criticalVolumeAlertEnabled}
                aria-label="Toggle Critical Volume Alert"
                onClick={() =>
                  onChangeSettings({
                    ...settings,
                    criticalVolumeAlertEnabled: !settings.criticalVolumeAlertEnabled,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary ${
                  settings.criticalVolumeAlertEnabled
                    ? 'bg-md-primary border-md-primary'
                    : 'bg-md-surface-container-high border-md-outline-variant'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-md-on-primary shadow-xs transition-transform ${
                    settings.criticalVolumeAlertEnabled ? 'translate-x-6' : 'translate-x-1 bg-md-outline'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-md-outline-variant/50">
              <div className="space-y-1">
                <label
                  htmlFor="critical-volume-input"
                  className="block text-xs font-semibold text-md-on-surface"
                >
                  Critical Volume Threshold (tickets)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="critical-volume-input"
                    type="number"
                    min={1}
                    step={1}
                    value={thresholdDraft}
                    onChange={(e) => handleThresholdInputChange(e.target.value)}
                    onBlur={handleThresholdBlur}
                    placeholder="e.g. 400"
                    className="w-32 px-3 py-1.5 text-sm font-mono tabular-nums bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
                  />
                  <span className="text-xs text-md-on-surface-variant">incoming tickets</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_THRESHOLDS.map((preset) => {
                  const isActivePreset =
                    settings.criticalVolumeAlertEnabled &&
                    settings.criticalVolumeThreshold === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setThresholdDraft(String(preset));
                        onChangeSettings({
                          ...settings,
                          criticalVolumeAlertEnabled: true,
                          criticalVolumeThreshold: preset,
                        });
                      }}
                      className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-full border transition-colors cursor-pointer ${
                        isActivePreset
                          ? 'bg-md-secondary-container text-md-on-secondary-container border-md-secondary-container font-semibold'
                          : 'bg-md-surface-lowest text-md-on-surface-variant border-md-outline-variant hover:bg-md-surface-container'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Scope Evaluation Preview */}
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                !settings.criticalVolumeAlertEnabled
                  ? 'bg-md-surface-lowest border-md-outline-variant/60 text-md-on-surface-variant'
                  : isAlertTriggered
                    ? 'bg-md-error-container/55 border-md-error/40 text-md-on-error-container'
                    : 'bg-md-tertiary-container/50 border-md-tertiary/40 text-md-on-tertiary-container'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {settings.criticalVolumeAlertEnabled &&
                  (isAlertTriggered ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-md-error shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-md-tertiary shrink-0" />
                  ))}
                <span className="truncate">
                  Filtered view ({activeScopeLabel}):{' '}
                  <strong className="font-mono tabular-nums">{currentFilteredCount}</strong>{' '}
                  tickets
                </span>
              </div>
              <span className="font-mono tabular-nums font-semibold shrink-0">
                {!settings.criticalVolumeAlertEnabled
                  ? 'Alerts Off'
                  : isAlertTriggered
                    ? `Exceeds by +${currentFilteredCount - settings.criticalVolumeThreshold}`
                    : `Within ${settings.criticalVolumeThreshold} limit`}
              </span>
            </div>
          </div>
        </div>

        {/* Freshservice Deep-Link Domain Section */}
        <div className="pt-4 border-t border-md-outline-variant/60 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
            Freshservice Ticket Links
          </div>
          <div className="p-4 rounded-2xl border border-md-outline-variant/60 bg-md-surface-low space-y-2.5">
            <label
              htmlFor="freshservice-domain-input"
              className="block text-sm font-semibold text-md-on-surface"
            >
              Freshservice Workspace Domain
            </label>
            <p className="text-xs text-md-on-surface-variant leading-relaxed">
              Ticket ID links open directly in Freshservice at{' '}
              <span className="font-mono text-md-on-surface">
                https://
                {normalizeFreshserviceHost(
                  detectedFreshserviceDomain || settings.freshserviceDomain
                ) || 'yourcompany.freshservice.com'}
                /a/tickets/&lt;id&gt;
              </span>
              .
            </p>
            <input
              id="freshservice-domain-input"
              type="text"
              value={settings.freshserviceDomain ?? ''}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  freshserviceDomain: e.target.value,
                })
              }
              placeholder={detectedFreshserviceDomain || DEFAULT_FRESHSERVICE_DOMAIN || 'yourcompany.freshservice.com'}
              className="w-full px-3 py-1.5 text-xs font-mono bg-md-surface-lowest border border-md-outline-variant rounded-xl text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
            />
          </div>
        </div>
        </fieldset>
        )}

        {/* Footer Actions */}
        <div className="pt-4 border-t border-md-outline-variant/60 flex items-center justify-between gap-4">
          {activeSection === 'general' ? (
            <button
              type="button"
              disabled={isDefault || isImpersonating}
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-md-on-surface-variant hover:text-md-on-surface disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Defaults
            </button>
          ) : (
            <span className="text-xs text-md-on-surface-variant">
              Access changes take effect immediately.
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-xs font-medium bg-md-primary text-md-on-primary rounded-full hover:brightness-110 transition-all cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
