import {Fragment, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Briefcase,
  ChevronRight,
  Download,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {AppSettings, DataSourceMeta, Granularity, TicketRecord} from './types/ticket';
import {buildPeriodBuckets} from './utils/analytics';
import {exportTicketsToCsv} from './utils/csvParser';
import {
  DEFAULT_FRESHSERVICE_DOMAIN,
  normalizeFreshserviceHost,
} from './utils/freshserviceUrl';
import {generateSampleFreshserviceTickets} from './utils/sampleData';
import {compareTicketStatuses} from './utils/ticketStatus';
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
import {SimpleDashboardView} from './components/views/SimpleDashboardView';
import {TicketDetailDrawer} from './components/views/TicketDetailDrawer';
import {
  ExcelMultiSelectFilter,
  type MultiSelectOption,
} from './components/ui/ExcelMultiSelectFilter';
import {
  type ExplorerFilterState,
  TicketExplorerView,
} from './components/views/TicketExplorerView';

type ActiveTab = 'overview' | 'simple' | 'executive' | 'workload' | 'forecast' | 'explorer';

interface DrilldownOrigin {
  tab: ActiveTab;
  label: string;
  granularity: Granularity;
  selectedPeriodKey: string | null;
  groupFilters: string[] | null;
  agentFilters: string[] | null;
  priorityFilters: string[] | null;
  statusFilters: string[] | null;
  categoryFilters: string[] | null;
  typeFilters: string[] | null;
  scrollY: number;
}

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
  const [lastDashboardTab, setLastDashboardTab] = useState<ActiveTab>('overview');
  const [drilldownOrigin, setDrilldownOrigin] = useState<DrilldownOrigin | null>(null);
  const drilldownOriginRef = useRef<DrilldownOrigin | null>(null);
  drilldownOriginRef.current = drilldownOrigin;
  const [granularity, setGranularity] = useState<Granularity>('month');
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
            return compareTicketStatuses(a.value, b.value);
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

  const navItems: Array<{id: ActiveTab; label: string; icon: typeof LayoutDashboard}> = [
    {id: 'overview', label: 'Overview', icon: LayoutDashboard},
    {id: 'simple', label: 'Simple View', icon: LayoutGrid},
    {id: 'executive', label: 'Executive Dashboard', icon: Briefcase},
    {id: 'workload', label: 'Agent Workload', icon: Users},
    {id: 'forecast', label: 'Resolution & Forecast', icon: TrendingUp},
    {id: 'explorer', label: 'Ticket Explorer', icon: Search},
  ];

  const restoreFromDrilldownOrigin = useCallback((origin: DrilldownOrigin) => {
    setGranularity(origin.granularity);
    setSelectedPeriodKey(origin.selectedPeriodKey);
    setGroupFilters(origin.groupFilters);
    setAgentFilters(origin.agentFilters);
    setPriorityFilters(origin.priorityFilters);
    setStatusFilters(origin.statusFilters);
    setCategoryFilters(origin.categoryFilters);
    setTypeFilters(origin.typeFilters);
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    setActiveTab(origin.tab);
    setLastDashboardTab(origin.tab);
    setDrilldownOrigin(null);
    requestAnimationFrame(() => {
      window.scrollTo({top: origin.scrollY, behavior: 'auto'});
    });
  }, []);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      const origin = drilldownOriginRef.current;
      if (origin && (!e.state || !e.state.freshopsDrilldown)) {
        restoreFromDrilldownOrigin(origin);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [restoreFromDrilldownOrigin]);

  const enterExplorerWithOrigin = (sourceTab: ActiveTab) => {
    if (sourceTab !== 'explorer') {
      const originLabel = navItems.find((n) => n.id === sourceTab)?.label ?? 'Overview';
      const origin: DrilldownOrigin = {
        tab: sourceTab,
        label: originLabel,
        granularity,
        selectedPeriodKey,
        groupFilters,
        agentFilters,
        priorityFilters,
        statusFilters,
        categoryFilters,
        typeFilters,
        scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      };
      setDrilldownOrigin(origin);
      setLastDashboardTab(sourceTab);
      try {
        window.history.pushState({freshopsDrilldown: true, originTab: sourceTab}, '');
      } catch {
        // Ignore history restrictions inside sandboxed frames
      }
    }
    setActiveTab('explorer');
    requestAnimationFrame(() => {
      window.scrollTo({top: 0, behavior: 'auto'});
    });
  };

  const handleDrillToExplorer = (patch: ExecutiveDrilldownPatch) => {
    const sourceTab = activeTab;
    enterExplorerWithOrigin(sourceTab);
    if (sourceTab === 'executive') {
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
  };

  const handleJumpToExplorerAgent = (agent: string) => {
    enterExplorerWithOrigin(activeTab);
    setExplorerFilters({
      ...DEFAULT_EXPLORER_FILTERS,
      agent,
    });
  };

  const handleNavigateBackFromExplorer = () => {
    if (drilldownOrigin) {
      restoreFromDrilldownOrigin(drilldownOrigin);
      return;
    }
    const targetTab = lastDashboardTab !== 'explorer' ? lastDashboardTab : 'overview';
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    setActiveTab(targetTab);
  };

  const handleLoadTickets = (nextTickets: TicketRecord[], meta: DataSourceMeta) => {
    setTickets(nextTickets);
    setSourceMeta(meta);
    resetGlobalFilters();
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    setDrilldownOrigin(null);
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
    setLastDashboardTab('overview');
    setDrilldownOrigin(null);
    resetGlobalFilters();
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
  };

  const handleClearCurrentSubContext = () => {
    resetGlobalFilters();
    if (activeTab === 'explorer') {
      setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    }
  };

  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);

  const currentViewLabel = navItems.find((n) => n.id === activeTab)?.label ?? 'Overview';
  const explorerBackLabel =
    drilldownOrigin?.label ??
    (lastDashboardTab !== 'explorer'
      ? navItems.find((n) => n.id === lastDashboardTab)?.label ?? 'Overview'
      : 'Overview');

  const breadcrumbDetails = useMemo(() => {
    const details: string[] = [];
    if (effectiveHasFilters) {
      details.push(activeScopeLabel);
    }
    if ((activeTab === 'overview' || activeTab === 'simple') && selectedPeriodKey) {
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

  const handleSelectTab = (tab: ActiveTab) => {
    if (tab !== 'explorer') {
      setLastDashboardTab(tab);
      setDrilldownOrigin(null);
    } else if (activeTab !== 'explorer') {
      setLastDashboardTab(activeTab);
      setDrilldownOrigin(null);
    }
    setActiveTab(tab);
    setIsMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen bg-md-bg text-md-on-surface flex transition-colors">
      {/* Mobile Drawer Scrim */}
      {isMobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] lg:hidden"
          onClick={() => setIsMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Material Design 3 Persistent Navigation Drawer */}
      <aside
        aria-label="Primary Workspace Navigation"
        className={`fixed inset-y-0 left-0 z-50 w-[264px] bg-md-surface-low border-r border-md-outline-variant/60 flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 shrink-0 ${
          isMobileNavOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        {/* Drawer Brand Header */}
        <div className="px-4 h-16 flex items-center justify-between gap-2 border-b border-md-outline-variant/50 shrink-0">
          <button
            type="button"
            onClick={() => handleSelectTab('overview')}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl overflow-hidden border border-md-outline-variant bg-md-primary-container shrink-0 flex items-center justify-center">
              <img
                src="/src/assets/images/cccfpd_shield_emblem_1795458862781.jpg"
                alt="Contra Costa County Fire Protection District Shield Emblem"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <Shield className="w-4 h-4 text-md-on-primary-container sr-only" />
            </div>
            <div className="min-w-0">
              <span className="block text-sm lg:text-base font-display font-bold tracking-tight text-md-on-surface truncate group-hover:text-md-primary transition-colors">
                FreshOps Analytics
              </span>
              <span className="block text-xs text-md-on-surface-variant truncate">
                CCCFPD Service Desk
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setIsMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-full text-md-on-surface-variant hover:bg-md-surface-container cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* M3 Drawer Destination List */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <p className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
            Workspaces
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-sm xl:text-[15px] transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-md-secondary-container text-md-on-secondary-container font-semibold'
                    : 'text-md-on-surface-variant font-medium hover:bg-md-surface-container hover:text-md-on-surface'
                }`}
              >
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive ? 'text-md-on-secondary-container' : 'text-md-on-surface-variant'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Drawer Data Source & Quick Utilities */}
        <div className="p-3 border-t border-md-outline-variant/50 space-y-2.5 shrink-0">
          <div className="rounded-2xl bg-md-surface-container px-3.5 py-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-md-on-surface-variant">
                Dataset Scope
              </span>
              <span
                className={`font-mono tabular-nums text-xs font-semibold ${
                  isCriticalVolumeExceeded ? 'text-md-error' : 'text-md-primary'
                }`}
              >
                {effectiveTickets.length} tickets
              </span>
            </div>
            <p className="text-xs font-medium text-md-on-surface truncate" title={sourceMeta.label}>
              {sourceMeta.label}
            </p>
            <p className="text-xs text-md-on-surface-variant truncate">
              Contra Costa County Fire
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsImportOpen(true);
              setIsMobileNavOpen(false);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold bg-md-primary text-md-on-primary hover:brightness-110 rounded-full transition-all cursor-pointer shadow-xs"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import / Sync Data</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Material 3 Top App Bar */}
        <header className="bg-md-surface-low/95 backdrop-blur-sm border-b border-md-outline-variant/60 sticky top-0 z-30">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 -ml-1 rounded-full text-md-on-surface hover:bg-md-surface-container cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg lg:text-xl font-display font-bold tracking-tight text-md-on-surface truncate">
                  {currentViewLabel}
                </h1>
                <p className="text-xs lg:text-sm text-md-on-surface-variant truncate hidden sm:block">
                  Contra Costa County Fire Protection District · IT Service Desk Operations
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-md-warning" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-md-primary" />
                )}
                <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                aria-label="Open analytics settings"
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isCriticalVolumeExceeded
                    ? 'bg-md-error-container border-md-error/40 text-md-on-error-container hover:brightness-95'
                    : 'bg-md-surface-lowest border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                }`}
              >
                <Settings className="w-3.5 h-3.5 text-md-primary" />
                <span className="hidden sm:inline">Settings</span>
                {isCriticalVolumeExceeded && (
                  <AlertTriangle className="w-3.5 h-3.5 text-md-error" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import / Sync</span>
              </button>
            </div>
          </div>
        </header>

        {/* Material 3 Tonal Filter Bar */}
        <div className="bg-md-surface-low/65 border-b border-md-outline-variant/60">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-md-on-surface-variant">
              <span className="font-semibold text-md-primary">Scope</span>
              <span aria-hidden="true">·</span>
              <span
                className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                  isCriticalVolumeExceeded
                    ? 'text-md-error font-semibold'
                    : 'text-md-on-surface font-medium'
                }`}
                title={
                  isCriticalVolumeExceeded
                    ? `Exceeds critical volume threshold of ${appSettings.criticalVolumeThreshold} tickets`
                    : undefined
                }
              >
                {isCriticalVolumeExceeded && (
                  <AlertTriangle className="w-3.5 h-3.5 text-md-error" />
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
                      className="px-3 py-1.5 text-xs font-medium text-md-on-secondary-container bg-md-secondary-container hover:brightness-95 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-md-on-surface bg-md-surface-lowest border border-md-outline-variant hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-md-primary-container text-md-on-primary-container hover:brightness-95 dark:hover:brightness-110 rounded-full transition-all whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Create Chart
              </button>
            </div>
          </div>
        </div>

        {/* Main Content Viewport */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
          {/* Breadcrumb Navigation Trail */}
          <nav
            aria-label="Breadcrumb"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-md-outline-variant/60 text-xs text-md-on-surface-variant"
          >
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <button
                  type="button"
                  onClick={handleReturnToRoot}
                  className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'overview' && breadcrumbDetails.length === 0
                      ? 'font-semibold text-md-on-surface'
                      : 'font-medium text-md-on-surface-variant hover:text-md-primary'
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>Dashboard</span>
                </button>
              </li>
              <li aria-hidden="true" className="text-md-outline">
                <ChevronRight className="w-3.5 h-3.5" />
              </li>
              {activeTab === 'explorer' && drilldownOrigin && drilldownOrigin.tab !== 'overview' && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={handleNavigateBackFromExplorer}
                      className="font-medium text-md-on-surface-variant hover:text-md-primary transition-colors cursor-pointer"
                    >
                      {drilldownOrigin.label}
                    </button>
                  </li>
                  <li aria-hidden="true" className="text-md-outline">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </li>
                </>
              )}
              <li>
                {breadcrumbDetails.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearCurrentSubContext}
                    className="font-medium text-md-on-surface-variant hover:text-md-primary transition-colors cursor-pointer"
                  >
                    {currentViewLabel}
                  </button>
                ) : (
                  <span className="font-semibold text-md-on-surface" aria-current="page">
                    {currentViewLabel}
                  </span>
                )}
              </li>
              {breadcrumbDetails.map((detail, idx) => {
                const isLast = idx === breadcrumbDetails.length - 1;
                return (
                  <Fragment key={detail}>
                    <li aria-hidden="true" className="text-md-outline">
                      <ChevronRight className="w-3.5 h-3.5" />
                    </li>
                    <li>
                      <span
                        className={
                          isLast
                            ? 'font-semibold text-md-on-surface'
                            : 'text-md-on-surface-variant'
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

            <div className="flex items-center gap-3">
              {activeTab === 'explorer' ? (
                <button
                  type="button"
                  onClick={handleNavigateBackFromExplorer}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-md-secondary-container text-md-on-secondary-container hover:brightness-95 rounded-full transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to {explorerBackLabel}</span>
                </button>
              ) : (
                (activeTab !== 'overview' || breadcrumbDetails.length > 0) && (
                  <button
                    type="button"
                    onClick={handleReturnToRoot}
                    className="inline-flex items-center gap-1 text-xs font-medium text-md-primary hover:underline transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Root Dashboard</span>
                  </button>
                )
              )}
            </div>
          </nav>

          {/* Critical Incoming Volume Threshold Alert Banner */}
          {isCriticalVolumeExceeded && (
            <div
              role="alert"
              className="mb-5 px-4 py-3.5 rounded-2xl bg-md-error-container border border-md-error/30 text-md-on-error-container flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-2.5 text-xs">
                <AlertTriangle className="w-4 h-4 text-md-error shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-semibold">Critical Incoming Volume Alert:</span>{' '}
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
                  className="px-3.5 py-1.5 text-xs font-medium bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap cursor-pointer"
                >
                  Adjust Threshold
                </button>
                {activeTab !== 'explorer' && (
                  <button
                    type="button"
                    onClick={() => enterExplorerWithOrigin(activeTab)}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-md-error text-md-on-error hover:brightness-110 rounded-full transition-all whitespace-nowrap cursor-pointer"
                  >
                    Inspect Tickets
                  </button>
                )}
              </div>
            </div>
          )}

          {(activeTab === 'overview' || drilldownOrigin?.tab === 'overview') && (
            <div className={activeTab === 'overview' ? undefined : 'hidden'}>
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
            </div>
          )}

          {(activeTab === 'simple' || drilldownOrigin?.tab === 'simple') && (
            <div className={activeTab === 'simple' ? undefined : 'hidden'}>
              <SimpleDashboardView
                tickets={scopedTickets}
                buckets={periodBuckets}
                granularity={granularity}
                activeScopeLabel={activeScopeLabel}
                onChangeGranularity={handleChangeGranularity}
                selectedPeriodKey={selectedPeriodKey}
                onSelectPeriodKey={setSelectedPeriodKey}
                onDrillToExplorer={handleDrillToExplorer}
              />
            </div>
          )}

          {(activeTab === 'executive' || drilldownOrigin?.tab === 'executive') && (
            <div className={activeTab === 'executive' ? undefined : 'hidden'}>
              <ExecutiveDashboardView
                tickets={tickets}
                activeScopeLabel="Organization-Wide"
                onInspectTicket={setInspectedTicket}
                onDrillToExplorer={handleDrillToExplorer}
              />
            </div>
          )}

          {(activeTab === 'workload' || drilldownOrigin?.tab === 'workload') && (
            <div className={activeTab === 'workload' ? undefined : 'hidden'}>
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
            </div>
          )}

          {(activeTab === 'forecast' || drilldownOrigin?.tab === 'forecast') && (
            <div className={activeTab === 'forecast' ? undefined : 'hidden'}>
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
            </div>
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
              backLabel={explorerBackLabel}
              onBack={handleNavigateBackFromExplorer}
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

        {/* Material Tonal Footer */}
        <footer className="bg-md-surface-low text-md-on-surface-variant border-t border-md-outline-variant/60 mt-10">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-md-on-surface">
                Contra Costa County Fire Protection District
              </span>
              <span aria-hidden="true">·</span>
              <span>IT Service Desk Analytics Portal</span>
            </div>

            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="hover:text-md-primary transition-colors cursor-pointer"
              >
                Analytics Settings
              </button>
              <button
                type="button"
                onClick={handleReturnToRoot}
                className="hover:text-md-primary transition-colors cursor-pointer"
              >
                Overview Dashboard
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
