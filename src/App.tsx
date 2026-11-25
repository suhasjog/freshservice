import {Fragment, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronRight,
  Download,
  Home,
  Moon,
  Settings,
  Shield,
  Sun,
  Upload,
} from 'lucide-react';
import type {AppSettings, DataSourceMeta, Granularity, TicketRecord} from './types/ticket';
import {buildPeriodBuckets} from './utils/analytics';
import {exportTicketsToCsv} from './utils/csvParser';
import {
  DEFAULT_FRESHSERVICE_DOMAIN,
  normalizeFreshserviceHost,
} from './utils/freshserviceUrl';
import {generateSampleFreshserviceTickets} from './utils/sampleData';
import {AgentWorkloadView} from './components/views/AgentWorkloadView';
import {CustomChartBuilderModal} from './components/views/CustomChartBuilderModal';
import {DataImportModal} from './components/views/DataImportModal';
import {
  ExecutiveDashboardView,
  type ExecutiveDrilldownPatch,
} from './components/views/ExecutiveDashboardView';
import {OverviewView} from './components/views/OverviewView';
import {ResolutionForecastView} from './components/views/ResolutionForecastView';
import {SettingsModal} from './components/views/SettingsModal';
import {TicketDetailDrawer} from './components/views/TicketDetailDrawer';
import {
  ExcelMultiSelectFilter,
  type MultiSelectOption,
} from './components/ui/ExcelMultiSelectFilter';
import {
  type ExplorerFilterState,
  TicketExplorerView,
} from './components/views/TicketExplorerView';

type ActiveTab = 'overview' | 'executive' | 'workload' | 'forecast' | 'explorer';

const DEFAULT_EXPLORER_FILTERS: ExplorerFilterState = {
  search: '',
  group: 'All',
  status: 'All',
  statusGroup: 'all',
  agingBucket: 'all',
  priority: 'All',
  priorityGroup: 'all',
  type: 'All',
  category: 'All',
  agent: 'All',
  source: 'All',
  slaOnly: 'all',
  periodKey: 'All',
  periodGranularity: undefined,
};

const SETTINGS_STORAGE_KEY = 'freshops_settings_v1';
const THEME_STORAGE_KEY = 'freshops_theme_v1';
export type ThemeMode = 'dark' | 'light';

function loadSavedTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

const DEFAULT_APP_SETTINGS: AppSettings = {
  anomalyDetectionEnabled: true,
  anomalySensitivity: 'standard',
  criticalVolumeAlertEnabled: false,
  criticalVolumeThreshold: 400,
};

function loadSavedSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validSensitivity =
      parsed.anomalySensitivity === 'sensitive' ||
      parsed.anomalySensitivity === 'standard' ||
      parsed.anomalySensitivity === 'strict'
        ? parsed.anomalySensitivity
        : DEFAULT_APP_SETTINGS.anomalySensitivity;
    const validThreshold =
      typeof parsed.criticalVolumeThreshold === 'number' &&
      Number.isFinite(parsed.criticalVolumeThreshold) &&
      parsed.criticalVolumeThreshold > 0
        ? Math.round(parsed.criticalVolumeThreshold)
        : DEFAULT_APP_SETTINGS.criticalVolumeThreshold;
    return {
      anomalyDetectionEnabled:
        typeof parsed.anomalyDetectionEnabled === 'boolean'
          ? parsed.anomalyDetectionEnabled
          : DEFAULT_APP_SETTINGS.anomalyDetectionEnabled,
      anomalySensitivity: validSensitivity,
      criticalVolumeAlertEnabled:
        typeof parsed.criticalVolumeAlertEnabled === 'boolean'
          ? parsed.criticalVolumeAlertEnabled
          : DEFAULT_APP_SETTINGS.criticalVolumeAlertEnabled,
      criticalVolumeThreshold: validThreshold,
      freshserviceDomain:
        typeof parsed.freshserviceDomain === 'string' ? parsed.freshserviceDomain : undefined,
    };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export default function App() {
  const sampleTickets = useMemo(() => generateSampleFreshserviceTickets(), []);

  const [tickets, setTickets] = useState<TicketRecord[]>(sampleTickets);
  const [sourceMeta, setSourceMeta] = useState<DataSourceMeta>({
    kind: 'sample',
    label: 'Sample 52-Week IT Service Desk',
    syncedAt: new Date().toISOString(),
    ticketCount: sampleTickets.length,
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [granularity, setGranularity] = useState<Granularity>('week');
  const [groupFilters, setGroupFilters] = useState<string[] | null>(null);
  const [agentFilters, setAgentFilters] = useState<string[] | null>(null);
  const [priorityFilters, setPriorityFilters] = useState<string[] | null>(null);
  const [statusFilters, setStatusFilters] = useState<string[] | null>(null);
  const [categoryFilters, setCategoryFilters] = useState<string[] | null>(null);
  const [typeFilters, setTypeFilters] = useState<string[] | null>(null);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [explorerFilters, setExplorerFilters] = useState<ExplorerFilterState>(DEFAULT_EXPLORER_FILTERS);
  const [inspectedTicket, setInspectedTicket] = useState<TicketRecord | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [appSettings, setAppSettings] = useState<AppSettings>(loadSavedSettings);
  const [theme, setTheme] = useState<ThemeMode>(loadSavedTheme);
  const [isInitialSyncing, setIsInitialSyncing] = useState<boolean>(true);
  const [serverFreshserviceDomain, setServerFreshserviceDomain] = useState<string | null>(null);
  const [chartBuilderState, setChartBuilderState] = useState<{
    isOpen: boolean;
    tickets: TicketRecord[];
    label: string;
  }>({isOpen: false, tickets: [], label: ''});

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [appSettings]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  // Auto-sync live Freshservice tickets if server credentials are configured in Secrets
  useEffect(() => {
    let cancelled = false;
    fetch('/api/freshservice/status')
      .then((r) => (r.ok ? r.json() : null))
      .then(async (status) => {
        if (status?.domain && !cancelled) {
          setServerFreshserviceDomain(status.domain);
        }
        if (!status?.configured || cancelled) return;
        const res = await fetch('/api/freshservice/tickets');
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.tickets) && data.tickets.length > 0) {
          setTickets(data.tickets);
          setSourceMeta({
            kind: 'freshservice_api',
            label: `Live Sync (${data.domain})`,
            syncedAt: data.syncedAt || new Date().toISOString(),
            ticketCount: data.tickets.length,
            domain: data.domain,
          });
        }
      })
      .catch(() => {
        // Keep sample dataset active if server API is unconfigured
      })
      .finally(() => {
        if (!cancelled) {
          setIsInitialSyncing(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const hasGlobalFilters =
    groupFilters !== null ||
    agentFilters !== null ||
    priorityFilters !== null ||
    statusFilters !== null ||
    categoryFilters !== null ||
    typeFilters !== null;

  const resetGlobalFilters = () => {
    setGroupFilters(null);
    setAgentFilters(null);
    setPriorityFilters(null);
    setStatusFilters(null);
    setCategoryFilters(null);
    setTypeFilters(null);
    setSelectedPeriodKey(null);
  };

  type GlobalFacetKey = 'group' | 'agent' | 'priority' | 'status' | 'category' | 'type';

  const facetOptions = useMemo(() => {
    const PRIORITY_ORDER = ['Urgent', 'High', 'Medium', 'Low'];
    const STATUS_ORDER = ['Open', 'Pending', 'Resolved', 'Closed'];

    const buildFor = (excludeKey: GlobalFacetKey): MultiSelectOption[] => {
      const counts = new Map<string, number>();
      // Seed all known values in the dataset so previously selected options remain toggleable even at count 0
      for (const t of tickets) {
        const val = t[excludeKey];
        if (!counts.has(val)) counts.set(val, 0);
      }

      for (const t of tickets) {
        if (excludeKey !== 'group' && groupFilters !== null && !groupFilters.includes(t.group)) continue;
        if (excludeKey !== 'agent' && agentFilters !== null && !agentFilters.includes(t.agent)) continue;
        if (
          excludeKey !== 'priority' &&
          priorityFilters !== null &&
          !priorityFilters.includes(t.priority)
        )
          continue;
        if (excludeKey !== 'status' && statusFilters !== null && !statusFilters.includes(t.status))
          continue;
        if (
          excludeKey !== 'category' &&
          categoryFilters !== null &&
          !categoryFilters.includes(t.category)
        )
          continue;
        if (excludeKey !== 'type' && typeFilters !== null && !typeFilters.includes(t.type)) continue;

        const val = t[excludeKey];
        counts.set(val, (counts.get(val) || 0) + 1);
      }

      return Array.from(counts.entries())
        .map(([value, count]) => ({value, count}))
        .sort((a, b) => {
          if (excludeKey === 'priority') {
            return (
              (PRIORITY_ORDER.indexOf(a.value) >>> 0) - (PRIORITY_ORDER.indexOf(b.value) >>> 0)
            );
          }
          if (excludeKey === 'status') {
            return (STATUS_ORDER.indexOf(a.value) >>> 0) - (STATUS_ORDER.indexOf(b.value) >>> 0);
          }
          return a.value.localeCompare(b.value);
        });
    };

    return {
      group: buildFor('group'),
      agent: buildFor('agent'),
      priority: buildFor('priority'),
      status: buildFor('status'),
      category: buildFor('category'),
      type: buildFor('type'),
    };
  }, [
    tickets,
    groupFilters,
    agentFilters,
    priorityFilters,
    statusFilters,
    categoryFilters,
    typeFilters,
  ]);

  const scopedTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (groupFilters !== null && !groupFilters.includes(t.group)) return false;
      if (agentFilters !== null && !agentFilters.includes(t.agent)) return false;
      if (priorityFilters !== null && !priorityFilters.includes(t.priority)) return false;
      if (statusFilters !== null && !statusFilters.includes(t.status)) return false;
      if (categoryFilters !== null && !categoryFilters.includes(t.category)) return false;
      if (typeFilters !== null && !typeFilters.includes(t.type)) return false;
      return true;
    });
  }, [
    tickets,
    groupFilters,
    agentFilters,
    priorityFilters,
    statusFilters,
    categoryFilters,
    typeFilters,
  ]);

  const activeScopeLabel = useMemo(() => {
    const formatFilter = (name: string, values: string[] | null) => {
      if (values === null) return null;
      if (values.length === 0) return `${name}: None`;
      if (values.length <= 2) return `${name}: ${values.join(', ')}`;
      return `${name}: ${values.length} selected`;
    };
    const parts = [
      formatFilter('Group', groupFilters),
      formatFilter('Agent', agentFilters),
      formatFilter('Priority', priorityFilters),
      formatFilter('Status', statusFilters),
      formatFilter('Category', categoryFilters),
      formatFilter('Type', typeFilters),
    ].filter(Boolean) as string[];
    return parts.length > 0 ? parts.join(' · ') : 'All Tickets';
  }, [
    groupFilters,
    agentFilters,
    priorityFilters,
    statusFilters,
    categoryFilters,
    typeFilters,
  ]);

  const periodBuckets = useMemo(
    () => buildPeriodBuckets(scopedTickets, granularity),
    [scopedTickets, granularity]
  );

  const isExecutiveTab = activeTab === 'executive';
  const effectiveTickets = isExecutiveTab ? tickets : scopedTickets;
  const effectiveScopeLabel = isExecutiveTab ? 'All Tickets' : activeScopeLabel;
  const effectiveHasFilters = !isExecutiveTab && hasGlobalFilters;

  const isCriticalVolumeExceeded =
    appSettings.criticalVolumeAlertEnabled &&
    appSettings.criticalVolumeThreshold > 0 &&
    effectiveTickets.length > appSettings.criticalVolumeThreshold;

  const criticalVolumeExcess = isCriticalVolumeExceeded
    ? effectiveTickets.length - appSettings.criticalVolumeThreshold
    : 0;

  const weeklyBuckets = useMemo(
    () => (granularity === 'week' ? periodBuckets : buildPeriodBuckets(scopedTickets, 'week')),
    [scopedTickets, granularity, periodBuckets]
  );

  const handleChangeGranularity = (next: Granularity) => {
    setGranularity(next);
    setSelectedPeriodKey(null);
  };

  const handleDrillToExplorer = (patch: ExecutiveDrilldownPatch) => {
    if (activeTab === 'executive') {
      resetGlobalFilters();
    }
    setExplorerFilters({
      ...DEFAULT_EXPLORER_FILTERS,
      group: patch.group ?? 'All',
      agent: patch.agent ?? 'All',
      status: patch.status ?? 'All',
      statusGroup: patch.statusGroup ?? 'all',
      agingBucket: patch.agingBucket ?? 'all',
      periodKey: patch.periodKey ?? 'All',
      periodGranularity: patch.periodGranularity,
      category: patch.category ?? 'All',
      priority: patch.priority ?? 'All',
      priorityGroup: patch.priorityGroup ?? 'all',
      type: patch.type ?? 'All',
      slaOnly: patch.slaOnly ?? 'all',
    });
    setActiveTab('explorer');
  };

  const handleJumpToExplorerAgent = (agent: string) => {
    setExplorerFilters({
      ...DEFAULT_EXPLORER_FILTERS,
      agent,
    });
    setActiveTab('explorer');
  };

  const handleLoadTickets = (nextTickets: TicketRecord[], meta: DataSourceMeta) => {
    setTickets(nextTickets);
    setSourceMeta(meta);
    resetGlobalFilters();
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
  };

  const handleExportFilteredCsv = () => {
    if (effectiveTickets.length === 0) return;
    const csv = exportTicketsToCsv(effectiveTickets);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `freshservice-tickets-${effectiveHasFilters ? 'filtered-' : ''}${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleReturnToRoot = () => {
    setActiveTab('overview');
    resetGlobalFilters();
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
  };

  const handleClearCurrentSubContext = () => {
    resetGlobalFilters();
    if (activeTab === 'explorer') {
      setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    }
  };

  const navItems: Array<{id: ActiveTab; label: string}> = [
    {id: 'overview', label: 'Overview'},
    {id: 'executive', label: 'Executive Dashboard'},
    {id: 'workload', label: 'Agent Workload'},
    {id: 'forecast', label: 'Resolution & Forecast'},
    {id: 'explorer', label: 'Ticket Explorer'},
  ];

  const currentViewLabel = navItems.find((n) => n.id === activeTab)?.label ?? 'Overview';

  const breadcrumbDetails = useMemo(() => {
    const details: string[] = [];
    if (effectiveHasFilters) {
      details.push(activeScopeLabel);
    }
    if (activeTab === 'overview' && selectedPeriodKey) {
      const periodLabel =
        periodBuckets.find((b) => b.key === selectedPeriodKey)?.label || selectedPeriodKey;
      details.push(periodLabel);
    }
    if (activeTab === 'explorer') {
      const drillParts = [
        explorerFilters.periodKey !== 'All' ? `Period: ${explorerFilters.periodKey}` : null,
        explorerFilters.group !== 'All' ? `Group: ${explorerFilters.group}` : null,
        explorerFilters.agent !== 'All' ? `Agent: ${explorerFilters.agent}` : null,
        explorerFilters.status !== 'All' ? `Status: ${explorerFilters.status}` : null,
        explorerFilters.statusGroup === 'active'
          ? 'Active Queue'
          : explorerFilters.statusGroup === 'closed'
            ? 'Closed Queue'
            : null,
        explorerFilters.agingBucket === '0_24h'
          ? 'Aging 0–24h'
          : explorerFilters.agingBucket === '24_48h'
            ? 'Aging 24–48h'
            : explorerFilters.agingBucket === '48h_7d'
              ? 'Aging 48h–7d'
              : explorerFilters.agingBucket === 'over_48h'
                ? 'Aging >48h'
                : explorerFilters.agingBucket === 'over_7d'
                  ? 'Aging >7d'
                  : explorerFilters.agingBucket === 'breached_open'
                    ? 'Breached & Open'
                    : null,
        explorerFilters.category !== 'All' ? `Category: ${explorerFilters.category}` : null,
        explorerFilters.priority !== 'All' ? `Priority: ${explorerFilters.priority}` : null,
        explorerFilters.priorityGroup === 'urgent_high'
          ? 'Urgent & High'
          : explorerFilters.priorityGroup === 'medium_low'
            ? 'Medium & Low'
            : null,
        explorerFilters.type !== 'All' ? `Type: ${explorerFilters.type}` : null,
        explorerFilters.slaOnly !== 'all' ? `SLA: ${explorerFilters.slaOnly}` : null,
      ].filter(Boolean) as string[];
      if (drillParts.length > 0) {
        details.push(drillParts.join(' · '));
      }
    }
    return details;
  }, [
    effectiveHasFilters,
    activeScopeLabel,
    activeTab,
    selectedPeriodKey,
    periodBuckets,
    explorerFilters,
  ]);

  return (
    <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#09111E] text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Con Fire Crimson & Gold Top Civic Bar */}
      <div className="h-1 bg-[#B91C1C] border-b border-[#D97706]/70" aria-hidden="true" />

      {/* Top Bar Contract: Deep Con Fire Navy Header with 3 zones separated by gap-8 */}
      <header className="bg-[#0B2545] dark:bg-[#071932] text-white border-b border-[#1D3E6E] sticky top-0 z-30 shadow-xs">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            FreshOps Analytics
          </button>

          {/* Zone 2: 4 concise single-line text navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'border-[#F59E0B] text-white font-semibold'
                      : 'border-transparent text-slate-300 hover:text-white hover:border-slate-400/60'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme Toggle, Settings & Primary Import/Sync action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border bg-[#13315C] border-white/15 text-slate-100 hover:bg-[#1B427A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-[#FBBF24]" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-sky-200" />
              )}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              aria-label="Open analytics settings"
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isCriticalVolumeExceeded
                  ? 'bg-[#B91C1C]/25 border-[#FCA5A5]/60 text-white hover:bg-[#B91C1C]/40'
                  : 'bg-[#13315C] border-white/15 text-slate-100 hover:bg-[#1B427A]'
              }`}
            >
              <Settings className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>Settings</span>
              {isCriticalVolumeExceeded && (
                <AlertTriangle className="w-3.5 h-3.5 text-[#FCA5A5]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] border border-[#DC2626]/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import / Sync
            </button>
          </div>
        </div>

        {/* Mobile Nav Fallback */}
        <div className="md:hidden border-t border-[#1D3E6E] px-4 py-2 flex items-center gap-2 overflow-x-auto bg-[#091E3A]">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#B91C1C] text-white'
                  : 'text-slate-300 hover:bg-[#13315C] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Contra Costa County Fire Protection District Civic Operations Banner */}
      <section
        aria-label="Contra Costa County Fire Protection District Operations Banner"
        className="relative bg-[#0B2545] text-white border-b-2 border-[#B91C1C] overflow-hidden"
      >
        <img
          src="/src/assets/images/cccfpd_hero_banner_1795458863222.jpg"
          alt="Contra Costa County Fire Protection District station bay and fire apparatus"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-45"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#0B2545]/95 via-[#0B2545]/84 to-[#13315C]/65"
          aria-hidden="true"
        />
        <div className="relative max-w-[1440px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#F59E0B]/60 bg-[#0B2545] shrink-0 flex items-center justify-center">
              <img
                src="/src/assets/images/cccfpd_shield_emblem_1795458862781.jpg"
                alt="Contra Costa County Fire Protection District Shield Emblem"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <Shield className="w-5 h-5 text-[#F59E0B] sr-only" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-display font-bold tracking-tight text-white truncate">
                Contra Costa County Fire Protection District
              </h1>
              <p className="text-xs text-slate-200 truncate">
                IT Service Desk Operations · Freshservice Ticketing Analytics &amp; Resource Planning
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
            <span>{sourceMeta.label}</span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                isCriticalVolumeExceeded ? 'text-[#FCA5A5]' : 'text-[#FCD34D]'
              }`}
            >
              {effectiveTickets.length} active scope tickets
            </span>
          </div>
        </div>
      </section>

      {/* Workspace Sub-Toolbar (Data context & Global Ticket Filters) */}
      <div className="bg-[#EDF1F6] dark:bg-[#0D182A] border-b border-slate-300/80 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-[#0B2545] dark:text-sky-300">
              Service Desk Portal
            </span>
            <span aria-hidden="true">/</span>
            <span className="dark:text-slate-300">
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                isCriticalVolumeExceeded
                  ? 'text-red-700 dark:text-red-400 font-semibold'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
              title={
                isCriticalVolumeExceeded
                  ? `Exceeds critical volume threshold of ${appSettings.criticalVolumeThreshold} tickets`
                  : undefined
              }
            >
              {isCriticalVolumeExceeded && (
                <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
              )}
              {effectiveHasFilters
                ? `${effectiveTickets.length} of ${tickets.length} tickets`
                : `${effectiveTickets.length} tickets`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isExecutiveTab && (
              <>
                <ExcelMultiSelectFilter
                  label="Group"
                  allLabel="All Groups"
                  pluralLabel="Groups"
                  options={facetOptions.group}
                  selectedValues={groupFilters}
                  onChange={(next) => {
                    setGroupFilters(next);
                    setSelectedPeriodKey(null);
                  }}
                />

                <ExcelMultiSelectFilter
                  label="Agent"
                  allLabel="All Agents"
                  pluralLabel="Agents"
                  options={facetOptions.agent}
                  selectedValues={agentFilters}
                  onChange={(next) => {
                    setAgentFilters(next);
                    setSelectedPeriodKey(null);
                  }}
                />

                <ExcelMultiSelectFilter
                  label="Priority"
                  allLabel="All Priorities"
                  pluralLabel="Priorities"
                  options={facetOptions.priority}
                  selectedValues={priorityFilters}
                  onChange={(next) => {
                    setPriorityFilters(next);
                    setSelectedPeriodKey(null);
                  }}
                />

                <ExcelMultiSelectFilter
                  label="Status"
                  allLabel="All Statuses"
                  pluralLabel="Statuses"
                  options={facetOptions.status}
                  selectedValues={statusFilters}
                  onChange={(next) => {
                    setStatusFilters(next);
                    setSelectedPeriodKey(null);
                  }}
                />

                <ExcelMultiSelectFilter
                  label="Category"
                  allLabel="All Categories"
                  pluralLabel="Categories"
                  options={facetOptions.category}
                  selectedValues={categoryFilters}
                  onChange={(next) => {
                    setCategoryFilters(next);
                    setSelectedPeriodKey(null);
                  }}
                  alignRight
                />

                <ExcelMultiSelectFilter
                  label="Type"
                  allLabel="All Types"
                  pluralLabel="Types"
                  options={facetOptions.type}
                  selectedValues={typeFilters}
                  onChange={(next) => {
                    setTypeFilters(next);
                    setSelectedPeriodKey(null);
                  }}
                  alignRight
                />

                {hasGlobalFilters && (
                  <button
                    type="button"
                    onClick={resetGlobalFilters}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              disabled={effectiveTickets.length === 0}
              onClick={handleExportFilteredCsv}
              title={`Export ${effectiveTickets.length} tickets to CSV`}
              aria-label={`Export ${effectiveTickets.length} tickets as CSV`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              disabled={effectiveTickets.length === 0}
              onClick={() =>
                setChartBuilderState({
                  isOpen: true,
                  tickets: effectiveTickets,
                  label: effectiveScopeLabel,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B2545] dark:bg-sky-600 text-white hover:bg-[#13315C] dark:hover:bg-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Create Chart
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {/* Breadcrumb Navigation Trail */}
        <nav
          aria-label="Breadcrumb"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400"
        >
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <button
                type="button"
                onClick={handleReturnToRoot}
                className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'overview' && breadcrumbDetails.length === 0
                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                    : 'font-medium text-slate-600 dark:text-slate-400 hover:text-sky-700 dark:hover:text-sky-400'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span>Dashboard</span>
              </button>
            </li>
            <li aria-hidden="true" className="text-slate-400 dark:text-slate-600">
              <ChevronRight className="w-3.5 h-3.5" />
            </li>
            <li>
              {breadcrumbDetails.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearCurrentSubContext}
                  className="font-medium text-slate-600 dark:text-slate-400 hover:text-sky-700 dark:hover:text-sky-400 transition-colors cursor-pointer"
                >
                  {currentViewLabel}
                </button>
              ) : (
                <span className="font-semibold text-slate-900 dark:text-slate-100" aria-current="page">
                  {currentViewLabel}
                </span>
              )}
            </li>
            {breadcrumbDetails.map((detail, idx) => {
              const isLast = idx === breadcrumbDetails.length - 1;
              return (
                <Fragment key={detail}>
                  <li aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </li>
                  <li>
                    <span
                      className={
                        isLast
                          ? 'font-semibold text-slate-900 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }
                      aria-current={isLast ? 'page' : undefined}
                    >
                      {detail}
                    </span>
                  </li>
                </Fragment>
              );
            })}
          </ol>

          {(activeTab !== 'overview' || breadcrumbDetails.length > 0) && (
            <button
              type="button"
              onClick={handleReturnToRoot}
              className="text-xs font-medium text-[#0B2545] dark:text-sky-400 hover:text-[#B91C1C] dark:hover:text-red-400 transition-colors cursor-pointer"
            >
              Back to Root Dashboard
            </button>
          )}
        </nav>

        {/* Critical Incoming Volume Threshold Alert Banner */}
        {isCriticalVolumeExceeded && (
          <div
            role="alert"
            className="mb-5 px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800/80 text-red-950 dark:text-red-100 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start sm:items-center gap-2.5 text-xs">
              <AlertTriangle className="w-4 h-4 text-[#B91C1C] dark:text-red-400 shrink-0 mt-0.5 sm:mt-0" />
              <div>
                <span className="font-semibold text-[#991B1B] dark:text-red-300">
                  Critical Incoming Volume Alert:
                </span>{' '}
                <span>
                  Current filtered view ({effectiveScopeLabel}) contains{' '}
                  <strong className="font-mono tabular-nums">{effectiveTickets.length}</strong>{' '}
                  tickets, exceeding your configured limit of{' '}
                  <strong className="font-mono tabular-nums">
                    {appSettings.criticalVolumeThreshold}
                  </strong>{' '}
                  by{' '}
                  <strong className="font-mono tabular-nums">+{criticalVolumeExcess}</strong>{' '}
                  (
                  {Math.round(
                    (criticalVolumeExcess / appSettings.criticalVolumeThreshold) * 100
                  )}
                  %).
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 hover:bg-red-100/70 dark:hover:bg-red-900/50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Adjust Threshold
              </button>
              {activeTab !== 'explorer' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('explorer')}
                  className="px-2.5 py-1.5 text-xs font-medium bg-[#B91C1C] text-white hover:bg-[#991B1B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Inspect Tickets
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewView
            tickets={scopedTickets}
            buckets={periodBuckets}
            granularity={granularity}
            activeScopeLabel={activeScopeLabel}
            isInitialSyncing={isInitialSyncing}
            anomalyDetectionEnabled={appSettings.anomalyDetectionEnabled}
            anomalySensitivity={appSettings.anomalySensitivity}
            criticalVolumeExceeded={isCriticalVolumeExceeded}
            criticalVolumeThreshold={appSettings.criticalVolumeThreshold}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onChangeGranularity={handleChangeGranularity}
            selectedPeriodKey={selectedPeriodKey}
            onSelectPeriodKey={setSelectedPeriodKey}
            onDrillToExplorer={handleDrillToExplorer}
          />
        )}

        {activeTab === 'executive' && (
          <ExecutiveDashboardView
            tickets={tickets}
            activeScopeLabel="Organization-Wide"
            onInspectTicket={setInspectedTicket}
            onDrillToExplorer={handleDrillToExplorer}
          />
        )}

        {activeTab === 'workload' && (
          <AgentWorkloadView
            tickets={scopedTickets}
            freshserviceDomain={
              sourceMeta.domain ||
              serverFreshserviceDomain ||
              normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
              DEFAULT_FRESHSERVICE_DOMAIN
            }
            onInspectTicket={setInspectedTicket}
            onJumpToExplorerAgent={handleJumpToExplorerAgent}
          />
        )}

        {activeTab === 'forecast' && (
          <ResolutionForecastView
            tickets={scopedTickets}
            weeklyBuckets={weeklyBuckets}
            freshserviceDomain={
              sourceMeta.domain ||
              serverFreshserviceDomain ||
              normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
              DEFAULT_FRESHSERVICE_DOMAIN
            }
            onInspectTicket={setInspectedTicket}
          />
        )}

        {activeTab === 'explorer' && (
          <TicketExplorerView
            tickets={scopedTickets}
            granularity={granularity}
            filters={explorerFilters}
            freshserviceDomain={
              sourceMeta.domain ||
              serverFreshserviceDomain ||
              normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
              DEFAULT_FRESHSERVICE_DOMAIN
            }
            onChangeFilters={setExplorerFilters}
            onInspectTicket={setInspectedTicket}
            onCreateChart={(subset, label) =>
              setChartBuilderState({isOpen: true, tickets: subset, label})
            }
          />
        )}
      </main>

      {/* Slide-over Ticket Inspector, Custom Chart Builder & Data Source Modal */}
      <TicketDetailDrawer
        ticket={inspectedTicket}
        freshserviceDomain={
          sourceMeta.domain ||
          serverFreshserviceDomain ||
          normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
          DEFAULT_FRESHSERVICE_DOMAIN
        }
        onClose={() => setInspectedTicket(null)}
      />
      <CustomChartBuilderModal
        isOpen={chartBuilderState.isOpen}
        onClose={() => setChartBuilderState((s) => ({...s, isOpen: false}))}
        tickets={chartBuilderState.tickets}
        viewLabel={chartBuilderState.label}
      />
      <DataImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        currentSource={sourceMeta}
        sampleTickets={sampleTickets}
        onLoadTickets={handleLoadTickets}
      />
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={appSettings}
        theme={theme}
        onChangeTheme={setTheme}
        currentFilteredCount={scopedTickets.length}
        activeScopeLabel={activeScopeLabel}
        detectedFreshserviceDomain={sourceMeta.domain || serverFreshserviceDomain}
        onChangeSettings={setAppSettings}
        onResetDefaults={() => setAppSettings(DEFAULT_APP_SETTINGS)}
      />

      {/* Con Fire Institutional Civic Footer */}
      <footer className="bg-[#0B2545] dark:bg-[#071932] text-slate-300 border-t-4 border-[#B91C1C] mt-10">
        <div className="max-w-[1440px] mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-white">
              Contra Costa County Fire Protection District
            </span>
            <span aria-hidden="true" className="text-slate-500">
              ·
            </span>
            <span>IT Service Desk Analytics Portal</span>
          </div>

          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Analytics Settings
            </button>
            <button
              type="button"
              onClick={handleReturnToRoot}
              className="text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Overview Dashboard
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
