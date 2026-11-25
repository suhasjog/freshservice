import React, {useEffect, useState} from 'react';
import {Activity, AlertTriangle, CheckCircle2, Moon, RotateCcw, SlidersHorizontal, Sun, X} from 'lucide-react';
import type {AnomalySensitivity, AppSettings} from '../../types/ticket';
import type {ThemeMode} from '../../App';
import {
  DEFAULT_FRESHSERVICE_DOMAIN,
  normalizeFreshserviceHost,
} from '../../utils/freshserviceUrl';

interface SettingsModalProps {
  isOpen: boolean;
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

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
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
  const [thresholdDraft, setThresholdDraft] = useState<string>(
    String(settings.criticalVolumeThreshold)
  );

  useEffect(() => {
    setThresholdDraft(String(settings.criticalVolumeThreshold));
  }, [settings.criticalVolumeThreshold, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isDefault =
    settings.anomalyDetectionEnabled &&
    settings.anomalySensitivity === 'standard' &&
    !settings.criticalVolumeAlertEnabled &&
    settings.criticalVolumeThreshold === 400 &&
    !settings.freshserviceDomain;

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
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-slate-950/75 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Analytics Settings"
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-xl p-6 space-y-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-sky-700 dark:text-sky-400" />
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                Analytics Settings
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Configure appearance, visual diagnostics, threshold alerts, and deviation overlays saved in this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Appearance Section */}
        {onChangeTheme && (
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
              Appearance
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/60">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Color Theme
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Switch between Midnight Navy Dark Mode and Civic Light Mode.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-[#0F1B2E]">
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-[#0B2545] dark:bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    theme === 'light'
                      ? 'bg-[#0B2545] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
        <div className="space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Overview Charts
          </div>

          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/60">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                <label
                  htmlFor="anomaly-detection-switch"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  Anomaly Detection
                </label>
                <span
                  className={`text-[11px] font-mono tabular-nums font-medium ${
                    settings.anomalyDetectionEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {settings.anomalyDetectionEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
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
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                settings.anomalyDetectionEnabled
                  ? 'bg-sky-700 border-sky-700 dark:bg-sky-600 dark:border-sky-600'
                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                  settings.anomalyDetectionEnabled ? 'translate-x-6' : 'translate-x-1'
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
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Deviation Sensitivity
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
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
                    className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-sky-700 dark:border-sky-500 bg-sky-50/70 dark:bg-sky-950/60'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-semibold ${
                          active ? 'text-sky-900 dark:text-sky-300' : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {opt.rule}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Volume Threshold Alert Section */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Volume Threshold Alerts
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/60 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`w-4 h-4 ${
                      isAlertTriggered ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <label
                    htmlFor="critical-volume-switch"
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    Critical Volume Alert
                  </label>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-medium ${
                      settings.criticalVolumeAlertEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {settings.criticalVolumeAlertEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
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
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  settings.criticalVolumeAlertEnabled
                    ? 'bg-sky-700 border-sky-700 dark:bg-sky-600 dark:border-sky-600'
                    : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    settings.criticalVolumeAlertEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-700">
              <div className="space-y-1">
                <label
                  htmlFor="critical-volume-input"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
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
                    className="w-32 px-3 py-1.5 text-sm font-mono tabular-nums bg-white dark:bg-[#0F1B2E] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                  />
                  <span className="text-xs text-slate-500 dark:text-slate-400">incoming tickets</span>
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
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                        isActivePreset
                          ? 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600'
                          : 'bg-white dark:bg-[#0F1B2E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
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
              className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                !settings.criticalVolumeAlertEnabled
                  ? 'bg-white dark:bg-[#0F1B2E] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  : isAlertTriggered
                    ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900/70 text-red-900 dark:text-red-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-900/70 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {settings.criticalVolumeAlertEnabled &&
                  (isAlertTriggered ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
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
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Freshservice Ticket Links
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/60 space-y-2.5">
            <label
              htmlFor="freshservice-domain-input"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Freshservice Workspace Domain
            </label>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Ticket ID links open directly in Freshservice at{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">
                https://
                {normalizeFreshserviceHost(
                  detectedFreshserviceDomain || settings.freshserviceDomain
                ) || DEFAULT_FRESHSERVICE_DOMAIN}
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
              placeholder={detectedFreshserviceDomain || DEFAULT_FRESHSERVICE_DOMAIN}
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0F1B2E] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={isDefault}
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Defaults
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-sky-600 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
