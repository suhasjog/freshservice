import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Shuffle,
  Sun,
  TrendingUp,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import cccfpdShieldEmblem from './assets/images/cccfpd_shield_emblem_1795458862781.jpg';
import {authorizedFetch} from './firebase';
import {saveWorkspaceSettings, subscribeWorkspaceSettings} from './services/accessService';
import {
  sanitizeSelectedDepartments,
  saveUserDepartmentsPref,
  subscribeUserDepartmentsPref,
} from './services/userPreferencesService';
import {
  type AuthorizedUserRecord,
  clampSingleDepartmentFilter,
  type EffectiveUserAccess,
  getInitialDepartmentSelection,
  isDepartmentAllowed,
  normalizeEmail,
  resolveAllowedDepartment,
  sanitizeDepartmentList,
} from './utils/accessControl';
import {useAuth} from './components/auth/AuthContext';
import {AuthGate} from './components/auth/AuthGate';
import type {
  AppSettings,
  DataSourceMeta,
  Granularity,
  TicketRecord,
  WorkspaceViewId,
} from './types/ticket';
import {
  buildChartShareUrl,
  type DashboardFocusChartId,
  parseChartShareUrl,
  type SharedCustomChartConfig,
  type SharedDimensionKey,
} from './utils/chartShare';
import {
  buildPeriodBuckets,
  resolveActiveTimeslice,
  resolveTimesliceComparison,
} from './utils/analytics';
import {exportTicketsToCsv} from './utils/csvParser';
import {
  DEFAULT_FRESHSERVICE_DOMAIN,
  normalizeFreshserviceHost,
} from './utils/freshserviceUrl';
import {generateSampleFreshserviceTickets} from './utils/sampleData';
import {needsResolutionNoteVerification} from './utils/ticketHygiene';
import {compareTicketStatuses} from './utils/ticketStatus';
import {clearSparklineAnomalyCache} from './components/charts/DailySparkline';
import {AgentWorkloadView} from './components/views/AgentWorkloadView';
import {CustomChartBuilderModal} from './components/views/CustomChartBuilderModal';
import {DataImportModal} from './components/views/DataImportModal';
import {
  ExecutiveDashboardView,
  type ExecutiveDrilldownPatch,
} from './components/views/ExecutiveDashboardView';
import {OverviewView} from './components/views/OverviewView';
import {MyQueueView} from './components/views/MyQueueView';
import {ResolutionForecastView} from './components/views/ResolutionForecastView';
import {SettingsModal, type SettingsSectionId} from './components/views/SettingsModal';
import {SimpleDashboardView} from './components/views/SimpleDashboardView';
import {TicketDetailDrawer} from './components/views/TicketDetailDrawer';
import {TicketHygieneView} from './components/views/TicketHygieneView';
import {type XkcdComic, XkcdModal} from './components/views/XkcdModal';
import {
  ExcelMultiSelectFilter,
  type MultiSelectOption,
} from './components/ui/ExcelMultiSelectFilter';
import {DepartmentMultiSelect} from './components/ui/DepartmentMultiSelect';
import {WinterBannerScene} from './components/ui/WinterBannerScene';
import {
  type ExplorerFilterState,
  filterTicketsForExplorer,
  TicketExplorerView,
} from './components/views/TicketExplorerView';

type ActiveTab = WorkspaceViewId;

const VALID_TABS: readonly ActiveTab[] = [
  'simple',
  'queue',
  'overview',
  'executive',
  'workload',
  'forecast',
  'hygiene',
  'explorer',
];

function parseExplicitTabFromUrl(): ActiveTab | null {
  if (typeof window === 'undefined') return null;
  try {
    const param = new URLSearchParams(window.location.search).get('view');
    if (param && (VALID_TABS as readonly string[]).includes(param)) {
      return param as ActiveTab;
    }
  } catch {
    // Ignore URL parse restrictions
  }
  return null;
}

function parseTabFromUrl(): ActiveTab {
  return parseExplicitTabFromUrl() ?? 'simple';
}

function buildTabHref(tab: ActiveTab): string {
  if (typeof window === 'undefined') return `?view=${tab}`;
  const url = new URL(window.location.href);
  url.searchParams.set('view', tab);
  return `${url.pathname}${url.search}${url.hash}`;
}

function formatDayDisplay(dayStr: string): string {
  const [y, m, d] = dayStr.split('-').map(Number);
  if (!y || !m || !d) return dayStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

interface DrilldownOrigin {
  tab: ActiveTab;
  label: string;
  granularity: Granularity;
  selectedPeriodKey: string | null;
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
  station: 'All',
  battalion: 'All',
  slaOnly: 'all',
  overdueOnly: false,
  hygieneFilter: 'all',
  hygieneAgeBucket: 'all',
  periodKey: 'All',
  resolvedPeriodKey: undefined,
  periodGranularity: undefined,
  dateRange: undefined,
};

const SETTINGS_STORAGE_KEY = 'freshops_settings_v3';
const LEGACY_SETTINGS_STORAGE_KEY = 'freshops_settings_v2';
const DEFAULT_VIEWS_ROLLOUT_ISO = '2026-12-16T18:54:00.000Z';
const THEME_STORAGE_KEY = 'freshops_theme_v1';
const SAVED_DEPT_STORAGE_PREFIX = 'freshops_selected_dept_v1:';
const SAVED_DEPTS_STORAGE_PREFIX = 'freshops_selected_depts_v2:';
const CLIENT_TICKET_CACHE_TTL_MS = 5 * 60_000;
export type ThemeMode = 'dark' | 'light';

function loadSavedDepartments(email: string): string[] | null {
  const key = normalizeEmail(email);
  if (!key) return null;
  try {
    const rawMulti = window.localStorage.getItem(`${SAVED_DEPTS_STORAGE_PREFIX}${key}`);
    if (rawMulti !== null) {
      const parsed = JSON.parse(rawMulti) as unknown;
      const sanitized = sanitizeSelectedDepartments(parsed);
      if (sanitized !== null) return sanitized;
    }
    const legacySingle = window.localStorage.getItem(`${SAVED_DEPT_STORAGE_PREFIX}${key}`);
    if (legacySingle && legacySingle.trim()) {
      return legacySingle.trim().toLowerCase() === 'all' ? [] : [legacySingle.trim()];
    }
    return null;
  } catch {
    return null;
  }
}

function storeSavedDepartmentsLocal(email: string, depts: string[]): void {
  const key = normalizeEmail(email);
  if (!key) return;
  try {
    window.localStorage.setItem(`${SAVED_DEPTS_STORAGE_PREFIX}${key}`, JSON.stringify(depts));
    window.localStorage.setItem(
      `${SAVED_DEPT_STORAGE_PREFIX}${key}`,
      depts.length === 1 ? depts[0] : 'All'
    );
  } catch {
    // Ignore storage quota errors
  }
}

function formatDepartmentsLabel(depts: string[], allLabel: string): string {
  if (depts.length === 0) return allLabel;
  if (depts.length === 1) return depts[0];
  if (depts.length <= 2) return depts.join(', ');
  return `${depts.length} Departments`;
}

function formatDepartmentsShort(depts: string[]): string {
  if (depts.length === 0) return 'All depts';
  if (depts.length === 1) return depts[0];
  if (depts.length <= 2) return depts.join(', ');
  return `${depts.length} depts`;
}

function departmentsKey(depts: string[]): string {
  if (depts.length === 0) return '__ALL__';
  return depts
    .map((d) => d.trim().toLowerCase())
    .sort()
    .join('|');
}

function clampSelectedDepartments(
  rawDepts: string[],
  currentAccess: EffectiveUserAccess
): string[] {
  if (!currentAccess.allDepartments && currentAccess.departments.length === 1) {
    return [currentAccess.departments[0]];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of rawDepts) {
    const clean = d.trim();
    if (!clean || clean.toLowerCase() === 'all') continue;
    if (!isDepartmentAllowed(clean, currentAccess)) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

export const DEFAULT_HIDDEN_VIEWS: WorkspaceViewId[] = [
  'overview',
  'executive',
  'forecast',
  'explorer',
];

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
  hiddenViews: DEFAULT_HIDDEN_VIEWS,
  hygieneTabMigrated: true,
};

function sanitizeHiddenViews(raw: unknown): WorkspaceViewId[] {
  if (!Array.isArray(raw)) return DEFAULT_HIDDEN_VIEWS;
  const filtered = Array.from(
    new Set(
      raw.filter(
        (id): id is WorkspaceViewId =>
          typeof id === 'string' && (VALID_TABS as readonly string[]).includes(id)
      )
    )
  );
  // Ensure at least one view always stays visible
  if (filtered.length >= VALID_TABS.length) {
    return filtered.slice(0, VALID_TABS.length - 1);
  }
  return filtered;
}

function loadSavedSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      // Carry over non-view settings from earlier versions while enforcing the new default hidden views
      const legacyRaw =
        window.localStorage.getItem(LEGACY_SETTINGS_STORAGE_KEY) ||
        window.localStorage.getItem('freshops_settings_v1');
      if (!legacyRaw) return DEFAULT_APP_SETTINGS;
      const legacy = JSON.parse(legacyRaw) as Partial<AppSettings>;
      return {
        ...DEFAULT_APP_SETTINGS,
        anomalyDetectionEnabled:
          typeof legacy.anomalyDetectionEnabled === 'boolean'
            ? legacy.anomalyDetectionEnabled
            : DEFAULT_APP_SETTINGS.anomalyDetectionEnabled,
        anomalySensitivity:
          legacy.anomalySensitivity === 'sensitive' ||
          legacy.anomalySensitivity === 'standard' ||
          legacy.anomalySensitivity === 'strict'
            ? legacy.anomalySensitivity
            : DEFAULT_APP_SETTINGS.anomalySensitivity,
        criticalVolumeAlertEnabled:
          typeof legacy.criticalVolumeAlertEnabled === 'boolean'
            ? legacy.criticalVolumeAlertEnabled
            : DEFAULT_APP_SETTINGS.criticalVolumeAlertEnabled,
        criticalVolumeThreshold:
          typeof legacy.criticalVolumeThreshold === 'number' &&
          Number.isFinite(legacy.criticalVolumeThreshold) &&
          legacy.criticalVolumeThreshold > 0
            ? Math.round(legacy.criticalVolumeThreshold)
            : DEFAULT_APP_SETTINGS.criticalVolumeThreshold,
        freshserviceDomain:
          typeof legacy.freshserviceDomain === 'string' ? legacy.freshserviceDomain : undefined,
        hiddenViews: DEFAULT_HIDDEN_VIEWS,
        hygieneTabMigrated: true,
      };
    }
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
    const rawHidden = sanitizeHiddenViews(parsed.hiddenViews);
    const migratedHidden =
      parsed.hygieneTabMigrated === true
        ? rawHidden
        : parsed.ticketHygieneEnabled === true
          ? rawHidden.filter((id) => id !== 'hygiene')
          : sanitizeHiddenViews([...rawHidden, 'hygiene']);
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
      hiddenViews: migratedHidden,
      hygieneTabMigrated: true,
    };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export default function App() {
  const {
    isAuthorized,
    access,
    realAccess,
    isImpersonating,
    impersonationNotice,
    startImpersonation,
    stopImpersonation,
    clearImpersonationNotice,
    signOutUser,
  } = useAuth();
  const [theme, setTheme] = useState<ThemeMode>(loadSavedTheme);
  const [reopenUsersOnReturn, setReopenUsersOnReturn] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleStopAndOpenUsers = useCallback(() => {
    setReopenUsersOnReturn(true);
    stopImpersonation();
  }, [stopImpersonation]);

  const handleStopImpersonation = useCallback(() => {
    setReopenUsersOnReturn(false);
    stopImpersonation();
  }, [stopImpersonation]);

  if (!isAuthorized || !access || !realAccess) {
    return <AuthGate theme={theme} onToggleTheme={toggleTheme} />;
  }

  return (
    <AuthenticatedWorkspace
      key={`${realAccess.email}|${isImpersonating ? access.email : ''}`}
      access={access}
      realAccess={realAccess}
      isImpersonating={isImpersonating}
      impersonationNotice={impersonationNotice}
      onDismissImpersonationNotice={clearImpersonationNotice}
      onImpersonateUser={startImpersonation}
      onStopImpersonation={handleStopImpersonation}
      onSwitchImpersonatedUser={handleStopAndOpenUsers}
      initialOpenUsersSettings={!isImpersonating && reopenUsersOnReturn}
      onConsumedInitialUsersSettings={() => setReopenUsersOnReturn(false)}
      theme={theme}
      onChangeTheme={setTheme}
      onToggleTheme={toggleTheme}
      onSignOut={signOutUser}
    />
  );
}

interface AuthenticatedWorkspaceProps {
  access: EffectiveUserAccess;
  realAccess: EffectiveUserAccess;
  isImpersonating: boolean;
  impersonationNotice: string | null;
  onDismissImpersonationNotice: () => void;
  onImpersonateUser: (user: AuthorizedUserRecord) => {ok: boolean; error?: string};
  onStopImpersonation: () => void;
  onSwitchImpersonatedUser: () => void;
  initialOpenUsersSettings: boolean;
  onConsumedInitialUsersSettings: () => void;
  theme: ThemeMode;
  onChangeTheme: (next: ThemeMode) => void;
  onToggleTheme: () => void;
  onSignOut: () => Promise<void>;
}

function AuthenticatedWorkspace({
  access,
  realAccess,
  isImpersonating,
  impersonationNotice,
  onDismissImpersonationNotice,
  onImpersonateUser,
  onStopImpersonation,
  onSwitchImpersonatedUser,
  initialOpenUsersSettings,
  onConsumedInitialUsersSettings,
  theme,
  onChangeTheme,
  onToggleTheme,
  onSignOut,
}: AuthenticatedWorkspaceProps) {
  const isAdmin = access.role === 'admin';
  const sampleTickets = useMemo(() => generateSampleFreshserviceTickets(), []);

  const [rawTickets, setRawTickets] = useState<TicketRecord[]>([]);
  const [serverDepartments, setServerDepartments] = useState<string[]>([]);
  const [sourceMeta, setSourceMeta] = useState<DataSourceMeta>({
    kind: 'freshservice_api',
    label: 'Connecting to Freshservice…',
    syncedAt: new Date().toISOString(),
    ticketCount: 0,
  });

  const tickets = useMemo(
    () => rawTickets.filter((t) => isDepartmentAllowed(t.group, access)),
    [rawTickets, access]
  );

  const availableDepartments = useMemo(() => {
    const source = access.allDepartments
      ? [...serverDepartments, ...rawTickets.map((t) => t.group)]
      : [
          ...tickets.map((t) => t.group),
          ...access.departments,
          ...serverDepartments.filter((d) => isDepartmentAllowed(d, access)),
        ];
    return sanitizeDepartmentList(source).sort((a, b) => a.localeCompare(b));
  }, [access, serverDepartments, rawTickets, tickets]);

  const initialShareState = useMemo(() => parseChartShareUrl(), []);
  const [appSettings, setAppSettings] = useState<AppSettings>(loadSavedSettings);
  const hiddenViewsList = appSettings.hiddenViews ?? [];
  const initialTab = useMemo(() => {
    if (initialShareState.focusChart?.startsWith('hygiene_')) return 'hygiene';
    if (initialShareState.view) return initialShareState.view;
    const explicit = parseExplicitTabFromUrl();
    if (explicit) return explicit;
    const initialHidden = loadSavedSettings().hiddenViews ?? [];
    return VALID_TABS.find((t) => !initialHidden.includes(t)) ?? 'simple';
  }, [initialShareState.view, initialShareState.focusChart]);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);
  const [lastDashboardTab, setLastDashboardTab] = useState<ActiveTab>(
    initialTab === 'explorer'
      ? VALID_TABS.find((t) => t !== 'explorer' && !hiddenViewsList.includes(t)) ?? 'simple'
      : initialTab
  );
  const [drilldownOrigin, setDrilldownOrigin] = useState<DrilldownOrigin | null>(null);
  const drilldownOriginRef = useRef<DrilldownOrigin | null>(null);
  drilldownOriginRef.current = drilldownOrigin;
  const [granularity, setGranularity] = useState<Granularity>(
    initialShareState.granularity ?? 'month'
  );
  const [agentFilters, setAgentFilters] = useState<string[] | null>(null);
  const [priorityFilters, setPriorityFilters] = useState<string[] | null>(null);
  const [statusFilters, setStatusFilters] = useState<string[] | null>(null);
  const [categoryFilters, setCategoryFilters] = useState<string[] | null>(null);
  const [typeFilters, setTypeFilters] = useState<string[] | null>(null);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(
    initialShareState.periodKey ?? null
  );
  const initialSavedDepartments = useMemo(
    () => (isImpersonating ? null : loadSavedDepartments(realAccess.email)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [savedDepartments, setSavedDepartments] = useState<string[]>(() => {
    if (initialShareState.dept) {
      const fromUrl = getInitialDepartmentSelection(
        access,
        'All',
        initialShareState.dept
      );
      return fromUrl === 'All' ? [] : [fromUrl];
    }
    if (initialSavedDepartments !== null) {
      return clampSelectedDepartments(initialSavedDepartments, access);
    }
    if (!access.allDepartments && access.departments.length === 1) {
      return [access.departments[0]];
    }
    return [];
  });
  const savedDepartmentsRef = useRef<string[]>(savedDepartments);
  savedDepartmentsRef.current = savedDepartments;
  const userChoseDepartmentRef = useRef<boolean>(Boolean(initialShareState.dept));
  const deptSaveTimerRef = useRef<number | null>(null);

  const [focusedChartId, setFocusedChartId] = useState<DashboardFocusChartId | null>(
    initialShareState.focusChart
  );
  const [explorerFilters, setExplorerFilters] = useState<ExplorerFilterState>(() => {
    if (initialShareState.drill) {
      const p = initialShareState.drill;
      return {
        ...DEFAULT_EXPLORER_FILTERS,
        group: clampSingleDepartmentFilter(p.group ?? 'All', access.departments, access),
        agent: p.agent ?? 'All',
        status: p.status ?? 'All',
        statusGroup: p.statusGroup ?? 'all',
        agingBucket: p.agingBucket ?? 'all',
        periodKey: p.periodKey ?? 'All',
        resolvedPeriodKey: p.resolvedPeriodKey,
        periodGranularity: p.periodGranularity,
        dateRange: p.dateRange,
        category: p.category ?? 'All',
        priority: p.priority ?? 'All',
        priorityGroup: p.priorityGroup ?? 'all',
        type: p.type ?? 'All',
        source: p.source ?? 'All',
        station: p.station ?? 'All',
        battalion: p.battalion ?? 'All',
        slaOnly: p.slaOnly ?? 'all',
        hygieneFilter: p.hygieneFilter ?? 'all',
        hygieneAgeBucket: p.hygieneAgeBucket ?? 'all',
      };
    }
    if (initialShareState.explorer) {
      return {
        ...DEFAULT_EXPLORER_FILTERS,
        ...initialShareState.explorer,
        group: clampSingleDepartmentFilter(
          initialShareState.explorer.group ?? 'All',
          access.departments,
          access
        ),
      };
    }
    return DEFAULT_EXPLORER_FILTERS;
  });
  const [inspectedTicket, setInspectedTicket] = useState<TicketRecord | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isXkcdOpen, setIsXkcdOpen] = useState<boolean>(false);
  const [xkcdComic, setXkcdComic] = useState<XkcdComic | null>(null);
  const [isXkcdLoading, setIsXkcdLoading] = useState<boolean>(false);
  const [xkcdError, setXkcdError] = useState<string | null>(null);
  const xkcdSeqRef = useRef<number>(0);
  const lastXkcdNumRef = useRef<number | null>(null);

  const handleRemixXkcd = useCallback(async () => {
    const seq = ++xkcdSeqRef.current;
    setIsXkcdOpen(true);
    setIsXkcdLoading(true);
    setXkcdError(null);
    try {
      const excludeParam =
        lastXkcdNumRef.current !== null ? `?exclude=${lastXkcdNumRef.current}` : '';
      const res = await authorizedFetch(`/api/xkcd/random${excludeParam}`);
      if (seq !== xkcdSeqRef.current) return;
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {error?: string};
        setXkcdError(body.error || 'Unable to load a random xkcd cartoon right now.');
        return;
      }
      const data = (await res.json()) as XkcdComic;
      if (seq !== xkcdSeqRef.current) return;
      lastXkcdNumRef.current = data.num;
      setXkcdComic(data);
    } catch {
      if (seq === xkcdSeqRef.current) {
        setXkcdError('Unable to reach the server to load an xkcd cartoon. Please try again.');
      }
    } finally {
      if (seq === xkcdSeqRef.current) {
        setIsXkcdLoading(false);
      }
    }
  }, []);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(
    () => isAdmin && initialOpenUsersSettings
  );
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(
    () => (initialOpenUsersSettings ? 'users' : 'general')
  );

  useEffect(() => {
    if (initialOpenUsersSettings) {
      if (isAdmin) {
        setSettingsSection('users');
        setIsSettingsOpen(true);
      }
      onConsumedInitialUsersSettings();
    }
  }, [initialOpenUsersSettings, isAdmin, onConsumedInitialUsersSettings]);
  const [isInitialSyncing, setIsInitialSyncing] = useState<boolean>(true);
  const [isRefreshingLive, setIsRefreshingLive] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [serverFreshserviceDomain, setServerFreshserviceDomain] = useState<string | null>(null);
  const [hygieneScopeMode, setHygieneScopeMode] = useState<'timeslice' | 'all'>('timeslice');
  const [isHydratingResolutionNotes, setIsHydratingResolutionNotes] = useState<boolean>(false);
  const [chartBuilderState, setChartBuilderState] = useState<{
    isOpen: boolean;
    tickets: TicketRecord[];
    label: string;
    useLiveScope?: boolean;
    initialConfig?: Partial<SharedCustomChartConfig> | null;
  }>(() => {
    if (!initialShareState.customChart) {
      return {isOpen: false, tickets: [], label: ''};
    }
    const initialSharedDept = getInitialDepartmentSelection(access, 'All', initialShareState.dept);
    const defaultLabel = access.allDepartments
      ? 'All Departments'
      : access.departments.length === 1
        ? access.departments[0]
        : `All Assigned Departments (${access.departments.length})`;
    return {
      isOpen: true,
      tickets: [],
      label:
        initialShareState.view === 'explorer'
          ? 'Filtered Explorer Tickets'
          : initialSharedDept !== 'All'
            ? initialSharedDept
            : defaultLabel,
      useLiveScope: true,
      initialConfig: initialShareState.customChart,
    };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [appSettings]);

  const openSettings = useCallback(
    (section: SettingsSectionId = 'general') => {
      if (!isAdmin) return;
      setSettingsSection(section);
      setIsSettingsOpen(true);
    },
    [isAdmin]
  );

  // Immediately close admin-only modals if the user is demoted while active
  useEffect(() => {
    if (!isAdmin) {
      setIsSettingsOpen(false);
      setIsImportOpen(false);
    }
  }, [isAdmin]);

  // Close inspected ticket drawer if user's assigned departments change to exclude it
  useEffect(() => {
    if (inspectedTicket && !isDepartmentAllowed(inspectedTicket.group, access)) {
      setInspectedTicket(null);
    }
  }, [inspectedTicket, access]);

  // Subscribe to shared workspace settings from Firestore; admins persist edits with debounce
  const settingsSaveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const unsubscribe = subscribeWorkspaceSettings(
      (remote) => {
        if (!remote) return;
        const {updatedAt: remoteUpdatedAt, ...remoteSettings} = remote;
        const isLegacyRemoteViews =
          typeof remoteUpdatedAt === 'string' && remoteUpdatedAt < DEFAULT_VIEWS_ROLLOUT_ISO;
        setAppSettings((prev) => ({
          ...prev,
          ...remoteSettings,
          hiddenViews: isLegacyRemoteViews
            ? DEFAULT_HIDDEN_VIEWS
            : remoteSettings.hiddenViews
              ? sanitizeHiddenViews(remoteSettings.hiddenViews)
              : prev.hiddenViews,
          hygieneTabMigrated: true,
        }));
      },
      () => {
        // Ignore transient snapshot errors; local defaults stay intact
      }
    );
    return () => {
      unsubscribe();
      if (settingsSaveTimerRef.current !== null) {
        window.clearTimeout(settingsSaveTimerRef.current);
      }
    };
  }, []);

  const handleChangeSettings = useCallback(
    (next: AppSettings) => {
      if (!isAdmin || isImpersonating) return;
      setAppSettings(next);
      if (settingsSaveTimerRef.current !== null) {
        window.clearTimeout(settingsSaveTimerRef.current);
      }
      settingsSaveTimerRef.current = window.setTimeout(() => {
        settingsSaveTimerRef.current = null;
        void saveWorkspaceSettings(next).catch(() => {
          // Structured error already logged via handleFirestoreError
        });
      }, 1200);
    },
    [isAdmin, isImpersonating]
  );

  const accessRef = useRef<EffectiveUserAccess>(access);
  accessRef.current = access;
  const sourceKindRef = useRef<DataSourceMeta['kind']>(sourceMeta.kind);
  sourceKindRef.current = sourceMeta.kind;
  const syncSeqRef = useRef<number>(0);
  const ticketCacheRef = useRef<
    Map<
      string,
      {
        fetchedAtMs: number;
        syncedAt: string;
        domain: string | undefined;
        tickets: TicketRecord[];
        departments: string[];
        cached: boolean;
      }
    >
  >(new Map());
  const statusCacheRef = useRef<{
    fetchedAtMs: number;
    configured: boolean;
    domain: string | null;
  } | null>(null);

  // Sync live Freshservice tickets for the selected departments with 5-minute client caching
  const syncFreshserviceLive = useCallback(
    async (
      isInitial: boolean,
      options?: {departments?: string[]; forceRefresh?: boolean}
    ) => {
      const reqSeq = ++syncSeqRef.current;
      const currentAccess = accessRef.current;
      const rawTargetDepts = options?.departments ?? savedDepartmentsRef.current;
      const effectiveDepts = clampSelectedDepartments(rawTargetDepts, currentAccess);

      const scopeKey = currentAccess.allDepartments
        ? '__ALL__'
        : currentAccess.departments
            .map((d) => d.trim().toLowerCase())
            .sort()
            .join('|');
      const cacheKey = `${scopeKey}:${departmentsKey(effectiveDepts)}`;
      const forceRefresh = Boolean(options?.forceRefresh);

      // Instant client cache hit when switching back to a recently loaded department selection
      if (!forceRefresh) {
        const cached = ticketCacheRef.current.get(cacheKey);
        if (cached && Date.now() - cached.fetchedAtMs < CLIENT_TICKET_CACHE_TTL_MS) {
          setRawTickets(cached.tickets);
          if (cached.departments.length > 0) {
            setServerDepartments(cached.departments);
          }
          setSourceMeta({
            kind: 'freshservice_api',
            label: `Live Sync (${cached.domain || 'Freshservice'} · ${formatDepartmentsShort(
              effectiveDepts
            )} · cached)`,
            syncedAt: cached.syncedAt,
            ticketCount: cached.tickets.length,
            domain: cached.domain,
          });
          setSyncError(null);
          if (isInitial) setIsInitialSyncing(false);
          setIsRefreshingLive(false);
          return;
        }
      }

      if (isInitial) {
        setIsInitialSyncing(true);
      } else {
        setIsRefreshingLive(true);
      }
      setSyncError(null);
      try {
        let status = statusCacheRef.current;
        if (
          !status ||
          forceRefresh ||
          Date.now() - status.fetchedAtMs > CLIENT_TICKET_CACHE_TTL_MS
        ) {
          const statusRes = await authorizedFetch('/api/freshservice/status');
          if (reqSeq !== syncSeqRef.current) return;
          const parsedStatus = statusRes.ok
            ? ((await statusRes.json().catch(() => null)) as {
                configured?: boolean;
                domain?: string | null;
              } | null)
            : null;
          if (reqSeq !== syncSeqRef.current) return;
          status = {
            fetchedAtMs: Date.now(),
            configured: Boolean(parsedStatus?.configured),
            domain: parsedStatus?.domain ?? null,
          };
          statusCacheRef.current = status;
        }

        if (status.domain) {
          setServerFreshserviceDomain(status.domain);
        }

        if (!status.configured) {
          if (isInitial) {
            const scopedSample = sampleTickets.filter((t) =>
              isDepartmentAllowed(t.group, accessRef.current)
            );
            setRawTickets(scopedSample);
            setServerDepartments([]);
            setSourceMeta({
              kind: 'sample',
              label: 'Sample 52-Week IT Service Desk',
              syncedAt: new Date().toISOString(),
              ticketCount: scopedSample.length,
            });
          } else {
            setSyncError(
              'Set FRESHSERVICE_DOMAIN and FRESHSERVICE_INTEGRATION_USER_API_KEY in AI Studio Secrets to enable live Freshservice sync.'
            );
          }
          return;
        }

        const params = new URLSearchParams();
        if (effectiveDepts.length === 1) {
          params.set('department', effectiveDepts[0]);
        } else if (effectiveDepts.length > 1) {
          params.set('departments', effectiveDepts.join(','));
        }
        if (forceRefresh) {
          params.set('refresh', '1');
        }
        const queryString = params.toString();
        const res = await authorizedFetch(
          `/api/freshservice/tickets${queryString ? `?${queryString}` : ''}`
        );
        if (reqSeq !== syncSeqRef.current) return;
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {error?: string};
          setSyncError(errBody.error || `Unable to sync Freshservice tickets (HTTP ${res.status}).`);
          return;
        }
        const data = (await res.json()) as {
          domain?: string;
          syncedAt?: string;
          cached?: boolean;
          selectedDepartment?: string;
          selectedDepartments?: string[];
          tickets?: TicketRecord[];
          departments?: string[];
        };
        if (reqSeq !== syncSeqRef.current) return;
        const latestAccess = accessRef.current;
        const incoming = (Array.isArray(data.tickets) ? data.tickets : []).filter((t) =>
          isDepartmentAllowed(t.group, latestAccess)
        );
        const depts = Array.isArray(data.departments)
          ? latestAccess.allDepartments
            ? data.departments
            : data.departments.filter((d) => isDepartmentAllowed(d, latestAccess))
          : [];
        const resolvedDomain = data.domain || status.domain || undefined;
        const resolvedSyncedAt = data.syncedAt || new Date().toISOString();
        const serverSelectedDepts = Array.isArray(data.selectedDepartments)
          ? data.selectedDepartments
          : effectiveDepts;

        ticketCacheRef.current.set(cacheKey, {
          fetchedAtMs: Date.now(),
          syncedAt: resolvedSyncedAt,
          domain: resolvedDomain,
          tickets: incoming,
          departments: depts,
          cached: Boolean(data.cached),
        });

        setRawTickets(incoming);
        if (depts.length > 0) {
          setServerDepartments(depts);
        }
        setSourceMeta({
          kind: 'freshservice_api',
          label: `Live Sync (${resolvedDomain || 'Freshservice'} · ${formatDepartmentsShort(
            serverSelectedDepts
          )}${data.cached ? ' · cached' : ''})`,
          syncedAt: resolvedSyncedAt,
          ticketCount: incoming.length,
          domain: resolvedDomain,
        });
      } catch {
        if (reqSeq === syncSeqRef.current) {
          setSyncError('Unable to reach the Freshservice sync service. Please retry.');
        }
      } finally {
        if (reqSeq === syncSeqRef.current) {
          setIsInitialSyncing(false);
          setIsRefreshingLive(false);
        }
      }
    },
    [sampleTickets]
  );

  useEffect(() => {
    void syncFreshserviceLive(true, {departments: savedDepartmentsRef.current});
  }, [syncFreshserviceLive]);

  // Subscribe to cross-device saved department preferences in Firestore (disabled while impersonating)
  useEffect(() => {
    if (isImpersonating || !realAccess.email) return;
    const unsubscribe = subscribeUserDepartmentsPref(
      realAccess.email,
      (remoteDepts) => {
        if (remoteDepts === null || userChoseDepartmentRef.current) return;
        const clamped = clampSelectedDepartments(remoteDepts, accessRef.current);
        if (departmentsKey(clamped) !== departmentsKey(savedDepartmentsRef.current)) {
          savedDepartmentsRef.current = clamped;
          storeSavedDepartmentsLocal(realAccess.email, clamped);
          setSavedDepartments(clamped);
          if (sourceKindRef.current === 'freshservice_api') {
            void syncFreshserviceLive(false, {departments: clamped});
          }
        }
      },
      () => {
        // Ignore transient read errors; localStorage fallback stays active
      }
    );
    return () => {
      unsubscribe();
      if (deptSaveTimerRef.current !== null) {
        window.clearTimeout(deptSaveTimerRef.current);
      }
    };
  }, [isImpersonating, realAccess.email, syncFreshserviceLive]);

  const handleSelectAndSaveDepartments = useCallback(
    (nextDepts: string[]) => {
      const currentAccess = accessRef.current;
      const sanitized = clampSelectedDepartments(nextDepts, currentAccess);
      const allowedNormSet = new Set(sanitized.map((d) => d.toLowerCase()));

      userChoseDepartmentRef.current = true;
      savedDepartmentsRef.current = sanitized;
      setSavedDepartments(sanitized);
      setAgentFilters(null);
      setExplorerFilters((prev) => (prev.group === 'All' ? prev : {...prev, group: 'All'}));
      setSelectedPeriodKey(null);
      setInspectedTicket((prev) => {
        if (!prev) return null;
        if (sanitized.length === 0) return prev;
        return allowedNormSet.has((prev.group || '').trim().toLowerCase()) ? prev : null;
      });

      if (!isImpersonating && realAccess.email) {
        storeSavedDepartmentsLocal(realAccess.email, sanitized);
        if (deptSaveTimerRef.current !== null) {
          window.clearTimeout(deptSaveTimerRef.current);
        }
        deptSaveTimerRef.current = window.setTimeout(() => {
          deptSaveTimerRef.current = null;
          void saveUserDepartmentsPref(realAccess.email, sanitized).catch(() => {
            // Structured error already logged via handleFirestoreError
          });
        }, 400);
      }

      if (sourceKindRef.current === 'freshservice_api') {
        void syncFreshserviceLive(false, {departments: sanitized});
      }
    },
    [isImpersonating, realAccess.email, syncFreshserviceLive]
  );

  const handleSelectAndSaveDepartment = useCallback(
    (nextDept: string) => {
      handleSelectAndSaveDepartments(
        !nextDept || nextDept === 'All' ? [] : [nextDept]
      );
    },
    [handleSelectAndSaveDepartments]
  );

  const accessScopeKey = access.allDepartments
    ? '__ALL__'
    : access.departments
        .map((d) => d.trim().toLowerCase())
        .sort()
        .join('|');
  const prevAccessScopeKeyRef = useRef<string>(accessScopeKey);
  useEffect(() => {
    if (prevAccessScopeKeyRef.current !== accessScopeKey) {
      prevAccessScopeKeyRef.current = accessScopeKey;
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
      const currentAccess = accessRef.current;
      if (sourceKindRef.current === 'freshservice_api') {
        ticketCacheRef.current.clear();
        setRawTickets((prev) => prev.filter((t) => isDepartmentAllowed(t.group, currentAccess)));
        if (!currentAccess.allDepartments) {
          setServerDepartments((prev) => prev.filter((d) => isDepartmentAllowed(d, currentAccess)));
        }
        const clampedDepts = clampSelectedDepartments(
          savedDepartmentsRef.current,
          currentAccess
        );
        savedDepartmentsRef.current = clampedDepts;
        setSavedDepartments(clampedDepts);
        void syncFreshserviceLive(false, {departments: clampedDepts});
      } else if (sourceKindRef.current === 'sample') {
        const scopedSample = sampleTickets.filter((t) =>
          isDepartmentAllowed(t.group, currentAccess)
        );
        setRawTickets(scopedSample);
        setSourceMeta((prev) => ({...prev, ticketCount: scopedSample.length}));
      } else {
        setRawTickets((prev) => {
          const next = prev.filter((t) => isDepartmentAllowed(t.group, currentAccess));
          setSourceMeta((meta) => ({...meta, ticketCount: next.length}));
          return next;
        });
      }
    }
  }, [accessScopeKey, syncFreshserviceLive, sampleTickets]);

  const departmentOptions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw: string | null | undefined) => {
      const trimmed = (raw || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) map.set(key, trimmed);
    };
    for (const t of tickets) {
      add(t.group);
    }
    if (access.allDepartments) {
      for (const dept of serverDepartments) {
        add(dept);
      }
    } else {
      for (const dept of access.departments) {
        add(dept);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [tickets, serverDepartments, access.allDepartments, access.departments]);

  const canSwitchDepartments = access.allDepartments || departmentOptions.length > 1;
  const singleAssignedDepartment =
    !access.allDepartments && departmentOptions.length === 1 ? departmentOptions[0] : null;

  const allDepartmentsDisplayLabel = access.allDepartments
    ? 'All Departments'
    : departmentOptions.length > 1
      ? `All Assigned Departments (${departmentOptions.length})`
      : departmentOptions[0] ?? 'Assigned Department';

  const hasGlobalFilters =
    agentFilters !== null ||
    priorityFilters !== null ||
    statusFilters !== null ||
    categoryFilters !== null ||
    typeFilters !== null;

  const resetGlobalFilters = () => {
    setAgentFilters(null);
    setPriorityFilters(null);
    setStatusFilters(null);
    setCategoryFilters(null);
    setTypeFilters(null);
    setSelectedPeriodKey(null);
  };

  // Keep saved departments and explorer drilldown group clamped to the user's assigned departments
  useEffect(() => {
    if (access.allDepartments || departmentOptions.length === 0) return;

    const clamped = clampSelectedDepartments(savedDepartments, access);
    if (departmentsKey(clamped) !== departmentsKey(savedDepartments)) {
      savedDepartmentsRef.current = clamped;
      setSavedDepartments(clamped);
    }

    const nextExplorerGroup = clampSingleDepartmentFilter(
      explorerFilters.group,
      departmentOptions,
      access
    );
    if (nextExplorerGroup !== explorerFilters.group) {
      setExplorerFilters((prev) =>
        prev.group === nextExplorerGroup ? prev : {...prev, group: nextExplorerGroup}
      );
    }
  }, [access, departmentOptions, savedDepartments, explorerFilters.group]);

  const resolvedDepartments = useMemo(
    () => clampSelectedDepartments(savedDepartments, access),
    [savedDepartments, access]
  );
  const resolvedDepartment =
    resolvedDepartments.length === 1 ? resolvedDepartments[0] : 'All';

  const resolvedDepartmentLabel = formatDepartmentsLabel(
    resolvedDepartments,
    allDepartmentsDisplayLabel
  );

  const departmentTickets = useMemo(() => {
    if (resolvedDepartments.length === 0) return tickets;
    const allowedSet = new Set(resolvedDepartments.map((d) => d.trim().toLowerCase()));
    return tickets.filter((t) => allowedSet.has((t.group || '').trim().toLowerCase()));
  }, [tickets, resolvedDepartments]);

  type GlobalFacetKey = 'agent' | 'priority' | 'status' | 'category' | 'type';

  const facetOptions = useMemo(() => {
    const PRIORITY_ORDER = ['Urgent', 'High', 'Medium', 'Low'];

    const buildFor = (excludeKey: GlobalFacetKey): MultiSelectOption[] => {
      const counts = new Map<string, number>();
      // Seed all known values in the active department dataset so selected options remain toggleable even at count 0
      for (const t of departmentTickets) {
        const val = t[excludeKey];
        if (!counts.has(val)) counts.set(val, 0);
      }

      for (const t of departmentTickets) {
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
      agent: buildFor('agent'),
      priority: buildFor('priority'),
      status: buildFor('status'),
      category: buildFor('category'),
      type: buildFor('type'),
    };
  }, [
    departmentTickets,
    agentFilters,
    priorityFilters,
    statusFilters,
    categoryFilters,
    typeFilters,
  ]);

  const scopedTickets = useMemo(() => {
    return departmentTickets.filter((t) => {
      if (agentFilters !== null && !agentFilters.includes(t.agent)) return false;
      if (priorityFilters !== null && !priorityFilters.includes(t.priority)) return false;
      if (statusFilters !== null && !statusFilters.includes(t.status)) return false;
      if (categoryFilters !== null && !categoryFilters.includes(t.category)) return false;
      if (typeFilters !== null && !typeFilters.includes(t.type)) return false;
      return true;
    });
  }, [
    departmentTickets,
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
    const deptPart =
      canSwitchDepartments && resolvedDepartments.length > 0
        ? resolvedDepartments.length === 1
          ? `Department: ${resolvedDepartments[0]}`
          : `Departments: ${resolvedDepartments.length <= 2 ? resolvedDepartments.join(', ') : `${resolvedDepartments.length} selected`}`
        : null;
    const parts = [
      deptPart,
      formatFilter('Agent', agentFilters),
      formatFilter('Priority', priorityFilters),
      formatFilter('Status', statusFilters),
      formatFilter('Category', categoryFilters),
      formatFilter('Type', typeFilters),
    ].filter(Boolean) as string[];
    if (parts.length > 0) return parts.join(' · ');
    return access.allDepartments ? 'All Tickets' : allDepartmentsDisplayLabel;
  }, [
    canSwitchDepartments,
    resolvedDepartments,
    agentFilters,
    priorityFilters,
    statusFilters,
    categoryFilters,
    typeFilters,
    access.allDepartments,
    allDepartmentsDisplayLabel,
  ]);

  const periodBuckets = useMemo(
    () => buildPeriodBuckets(scopedTickets, granularity),
    [scopedTickets, granularity]
  );

  const resolvedSimpleDepartment = resolvedDepartment;
  const simpleDepartmentLabel = resolvedDepartmentLabel;
  const simpleDashboardTickets = departmentTickets;

  const resolvedExecutiveDepartment = resolvedDepartment;
  const executiveDashboardTickets = departmentTickets;

  const resolvedHygieneDepartment = resolvedDepartment;
  const hygieneDepartmentLabel = resolvedDepartmentLabel;
  const hygieneDashboardTickets = departmentTickets;

  const isExecutiveTab = activeTab === 'executive';
  const isSimpleTab = activeTab === 'simple';
  const isHygieneTab = activeTab === 'hygiene';
  const isTimeslicedTab = isSimpleTab || isHygieneTab;
  const effectiveTickets = isExecutiveTab
    ? executiveDashboardTickets
    : isSimpleTab
      ? simpleDashboardTickets
      : isHygieneTab
        ? hygieneDashboardTickets
        : scopedTickets;
  const effectiveScopeLabel =
    isExecutiveTab || isSimpleTab || isHygieneTab ? resolvedDepartmentLabel : activeScopeLabel;
  const effectiveHasFilters =
    (canSwitchDepartments && resolvedDepartments.length > 0) ||
    (!isExecutiveTab && !isTimeslicedTab && hasGlobalFilters);

  const activeTimeslice = useMemo(() => {
    if (!isTimeslicedTab) return null;
    return resolveActiveTimeslice(effectiveTickets, granularity, selectedPeriodKey);
  }, [isTimeslicedTab, effectiveTickets, granularity, selectedPeriodKey]);

  const hygieneTimeslice = useMemo(() => {
    if (activeTab !== 'hygiene' && drilldownOrigin?.tab !== 'hygiene') return null;
    return resolveActiveTimeslice(hygieneDashboardTickets, granularity, selectedPeriodKey);
  }, [activeTab, drilldownOrigin?.tab, hygieneDashboardTickets, granularity, selectedPeriodKey]);

  const hygieneComparison = useMemo(() => {
    if (!hygieneTimeslice) return null;
    return resolveTimesliceComparison(hygieneTimeslice, granularity);
  }, [hygieneTimeslice, granularity]);

  const ticketsRef = useRef<TicketRecord[]>(tickets);
  ticketsRef.current = tickets;
  const skippedResNoteIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    skippedResNoteIdsRef.current.clear();
  }, [sourceMeta.syncedAt, sourceMeta.kind]);

  const shouldHydrateHygieneNotes =
    sourceMeta.kind === 'freshservice_api' &&
    (activeTab === 'hygiene' ||
      drilldownOrigin?.tab === 'hygiene' ||
      (activeTab === 'explorer' &&
        (explorerFilters.hygieneFilter === 'closed_no_resolution' ||
          explorerFilters.hygieneFilter === 'any_hygiene')));

  useEffect(() => {
    if (!shouldHydrateHygieneNotes) {
      setIsHydratingResolutionNotes(false);
      return;
    }

    let cancelled = false;
    const collectPendingIds = (): number[] => {
      const currentById = new Map<number, TicketRecord>();
      for (const t of ticketsRef.current) {
        currentById.set(t.id, t);
      }

      const orderedCandidates: TicketRecord[] =
        activeTab === 'explorer'
          ? scopedTickets
          : hygieneScopeMode === 'all'
            ? [
                ...(hygieneTimeslice?.timesliceTickets ?? []),
                ...(hygieneComparison?.prevTickets ?? []),
                ...hygieneDashboardTickets,
              ]
            : [
                ...(hygieneTimeslice?.timesliceTickets ?? []),
                ...(hygieneComparison?.prevTickets ?? []),
              ];

      const seen = new Set<number>();
      const ids: number[] = [];
      for (const candidate of orderedCandidates) {
        if (seen.has(candidate.id) || skippedResNoteIdsRef.current.has(candidate.id)) continue;
        seen.add(candidate.id);
        const latest = currentById.get(candidate.id) ?? candidate;
        if (needsResolutionNoteVerification(latest)) {
          ids.push(latest.id);
        }
      }
      return ids;
    };

    const run = async () => {
      let pending = collectPendingIds();
      if (pending.length === 0) {
        if (!cancelled) setIsHydratingResolutionNotes(false);
        return;
      }

      setIsHydratingResolutionNotes(true);
      try {
        while (!cancelled && pending.length > 0) {
          const batch = pending.slice(0, 20);
          const res = await authorizedFetch('/api/freshservice/hydrate-resolution-notes', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ticketIds: batch}),
          });

          if (!res.ok || cancelled) break;
          const payload = (await res.json()) as {
            notes?: Record<string, string | null>;
            rateLimited?: boolean;
            retryAfterSec?: number;
          };

          const returnedNotes = payload.notes ?? {};
          const returnedKeys = Object.keys(returnedNotes);
          if (returnedKeys.length > 0 && !cancelled) {
            const notesById = new Map<number, string | null>();
            for (const [k, v] of Object.entries(returnedNotes)) {
              const idNum = Number(k);
              if (Number.isInteger(idNum)) {
                notesById.set(idNum, v);
              }
            }
            setRawTickets((prev) =>
              prev.map((t) =>
                notesById.has(t.id) ? {...t, resolutionNotes: notesById.get(t.id) ?? null} : t
              )
            );
          }

          if (payload.rateLimited) {
            const waitMs = Math.max(5000, Math.min(60000, (payload.retryAfterSec || 15) * 1000));
            await new Promise((resolve) => setTimeout(resolve, waitMs));
          } else {
            // Mark any requested IDs in this batch that didn't return a note (e.g., deleted/404) so we don't spin
            for (const id of batch) {
              if (!Object.prototype.hasOwnProperty.call(returnedNotes, String(id))) {
                skippedResNoteIdsRef.current.add(id);
              }
            }
            // Brief yield so state flushes before computing next slice
            await new Promise((resolve) => setTimeout(resolve, 60));
          }

          if (cancelled) break;
          pending = collectPendingIds();
        }
      } catch {
        // Ignore transient network errors; next tab/period interaction can retry
      } finally {
        if (!cancelled) {
          setIsHydratingResolutionNotes(false);
        }
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [
    shouldHydrateHygieneNotes,
    activeTab,
    hygieneScopeMode,
    resolvedHygieneDepartment,
    granularity,
    selectedPeriodKey,
    sourceMeta.syncedAt,
    explorerFilters.hygieneFilter,
  ]);

  const displayedTickets = activeTimeslice ? activeTimeslice.timesliceTickets : effectiveTickets;
  const activeTimesliceLabel = activeTimeslice?.activeSlot?.label ?? null;
  const isTimesliceOutsideData = Boolean(
    activeTimeslice && activeTimeslice.isOutsideImportedData && effectiveTickets.length > 0
  );

  const isCriticalVolumeExceeded =
    appSettings.criticalVolumeAlertEnabled &&
    appSettings.criticalVolumeThreshold > 0 &&
    displayedTickets.length > appSettings.criticalVolumeThreshold;

  const criticalVolumeExcess = isCriticalVolumeExceeded
    ? displayedTickets.length - appSettings.criticalVolumeThreshold
    : 0;

  const weeklyBuckets = useMemo(
    () => (granularity === 'week' ? periodBuckets : buildPeriodBuckets(scopedTickets, 'week')),
    [scopedTickets, granularity, periodBuckets]
  );

  const handleChangeGranularity = (next: Granularity) => {
    setGranularity(next);
    setSelectedPeriodKey(null);
  };

  const simpleDashboardTitle = `Executive Dashboard - ${resolvedDepartmentLabel}`;

  const executiveDashboardTitle =
    resolvedDepartments.length === 0
      ? 'Executive Dashboard'
      : `Executive Dashboard - ${resolvedDepartmentLabel}`;

  const navItems: Array<{id: ActiveTab; label: string; icon: typeof LayoutDashboard}> = useMemo(
    () => [
      {id: 'simple', label: simpleDashboardTitle, icon: LayoutGrid},
      {id: 'queue', label: 'My Queue', icon: Inbox},
      {id: 'overview', label: 'Overview', icon: LayoutDashboard},
      {id: 'executive', label: executiveDashboardTitle, icon: Briefcase},
      {id: 'workload', label: 'Agent Workload', icon: Users},
      {id: 'forecast', label: 'Resolution & Forecast', icon: TrendingUp},
      {id: 'hygiene', label: 'Ticket Hygiene', icon: ShieldCheck},
      {id: 'explorer', label: 'Ticket Explorer', icon: Search},
    ],
    [simpleDashboardTitle, executiveDashboardTitle]
  );

  const visibleNavItems = useMemo(() => {
    const filtered = navItems.filter((item) => !hiddenViewsList.includes(item.id));
    // If an explicit view was opened via URL (e.g. ?view=overview in a new tab), keep it accessible in the sidebar
    if (
      activeTab !== 'explorer' &&
      !filtered.some((item) => item.id === activeTab)
    ) {
      const currentItem = navItems.find((item) => item.id === activeTab);
      if (currentItem) return [...filtered, currentItem];
    }
    return filtered;
  }, [navItems, hiddenViewsList, activeTab]);

  const rootTab: ActiveTab = visibleNavItems[0]?.id ?? 'simple';
  const rootTabLabel = visibleNavItems[0]?.label ?? simpleDashboardTitle;

  // Only redirect when the user actively hides the currently viewed tab in Settings
  const prevHiddenViewsRef = useRef<WorkspaceViewId[]>(hiddenViewsList);
  useEffect(() => {
    const prevHidden = prevHiddenViewsRef.current;
    prevHiddenViewsRef.current = hiddenViewsList;
    const newlyHidden =
      hiddenViewsList.includes(activeTab) && !prevHidden.includes(activeTab);
    if (
      newlyHidden &&
      !(activeTab === 'explorer' && drilldownOriginRef.current !== null)
    ) {
      const fallback =
        navItems.find((item) => !hiddenViewsList.includes(item.id))?.id ?? 'simple';
      setActiveTab(fallback);
      if (fallback !== 'explorer') {
        setLastDashboardTab(fallback);
      }
      setDrilldownOrigin(null);
      try {
        window.history.replaceState({freshopsTab: fallback}, '', buildTabHref(fallback));
      } catch {
        // Ignore history restrictions
      }
    }
  }, [activeTab, hiddenViewsList, navItems]);

  const restoreFromDrilldownOrigin = useCallback((origin: DrilldownOrigin) => {
    setGranularity(origin.granularity);
    setSelectedPeriodKey(origin.selectedPeriodKey);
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
        return;
      }
      const explicitUrlTab = parseExplicitTabFromUrl();
      const nextUrlTab = parseTabFromUrl();
      const targetTab =
        explicitUrlTab ?? (hiddenViewsList.includes(nextUrlTab) ? rootTab : nextUrlTab);
      setActiveTab(targetTab);
      if (targetTab !== 'explorer') {
        setLastDashboardTab(targetTab);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [restoreFromDrilldownOrigin, hiddenViewsList, rootTab]);

  const enterExplorerWithOrigin = (sourceTab: ActiveTab) => {
    if (sourceTab !== 'explorer') {
      const originLabel = navItems.find((n) => n.id === sourceTab)?.label ?? 'Overview';
      const origin: DrilldownOrigin = {
        tab: sourceTab,
        label: originLabel,
        granularity,
        selectedPeriodKey,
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
    if (sourceTab === 'executive' || sourceTab === 'simple' || sourceTab === 'hygiene') {
      resetGlobalFilters();
    }
    setExplorerFilters({
      ...DEFAULT_EXPLORER_FILTERS,
      group: clampSingleDepartmentFilter(patch.group ?? 'All', departmentOptions, access),
      agent: patch.agent ?? 'All',
      status: patch.status ?? 'All',
      statusGroup: patch.statusGroup ?? 'all',
      agingBucket: patch.agingBucket ?? 'all',
      periodKey: patch.periodKey ?? 'All',
      resolvedPeriodKey: patch.resolvedPeriodKey,
      periodGranularity: patch.periodGranularity,
      dateRange: patch.dateRange,
      category: patch.category ?? 'All',
      priority: patch.priority ?? 'All',
      priorityGroup: patch.priorityGroup ?? 'all',
      type: patch.type ?? 'All',
      source: patch.source ?? 'All',
      station: patch.station ?? 'All',
      battalion: patch.battalion ?? 'All',
      slaOnly: patch.slaOnly ?? 'all',
      overdueOnly: false,
      hygieneFilter: patch.hygieneFilter ?? 'all',
      hygieneAgeBucket: patch.hygieneAgeBucket ?? 'all',
    });
  };

  const patchFromChartSegment = (
    groupBy: SharedDimensionKey,
    key: string,
    label: string
  ): ExecutiveDrilldownPatch => {
    const baseGroup =
      resolvedDepartment !== 'All' ? {group: resolvedDepartment} : {};
    switch (groupBy) {
      case 'category':
        return {...baseGroup, category: label};
      case 'agent':
        return {...baseGroup, agent: label};
      case 'group':
        return {group: label};
      case 'priority':
        return {...baseGroup, priority: label};
      case 'status':
        return {...baseGroup, status: label};
      case 'type':
        return {...baseGroup, type: label};
      case 'source':
        return {...baseGroup, source: label};
      case 'sla':
        return {...baseGroup, slaOnly: key === 'Breached' ? 'breached' : 'met'};
      case 'week':
        return {...baseGroup, periodKey: key, periodGranularity: 'week'};
      case 'month':
        return {...baseGroup, periodKey: key, periodGranularity: 'month'};
    }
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
    const targetTab =
      lastDashboardTab !== 'explorer' && !hiddenViewsList.includes(lastDashboardTab)
        ? lastDashboardTab
        : rootTab;
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    setActiveTab(targetTab);
  };

  const handleLoadTickets = (
    nextTickets: TicketRecord[],
    meta: DataSourceMeta,
    departments?: string[]
  ) => {
    if (!isAdmin) return;
    ticketCacheRef.current.clear();
    const scopedTicketsNext = access.allDepartments
      ? nextTickets
      : nextTickets.filter((t) => isDepartmentAllowed(t.group, access));
    setRawTickets(scopedTicketsNext);
    if (Array.isArray(departments)) {
      setServerDepartments(
        access.allDepartments
          ? departments
          : departments.filter((d) => isDepartmentAllowed(d, access))
      );
    }
    setSourceMeta({
      ...meta,
      ticketCount: scopedTicketsNext.length,
    });
    resetGlobalFilters();
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    setDrilldownOrigin(null);
  };

  const handleExportFilteredCsv = () => {
    if (displayedTickets.length === 0) return;
    const csv = exportTicketsToCsv(displayedTickets);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `freshservice-tickets-${effectiveHasFilters ? 'filtered-' : ''}${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleReturnToRoot = () => {
    setActiveTab(rootTab);
    setLastDashboardTab(rootTab);
    setDrilldownOrigin(null);
    resetGlobalFilters();
    setExplorerFilters(DEFAULT_EXPLORER_FILTERS);
    try {
      window.history.pushState({freshopsTab: rootTab}, '', buildTabHref(rootTab));
    } catch {
      // Ignore history restrictions inside sandboxed frames
    }
  };

  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);
  const [isDesktopNavCollapsed, setIsDesktopNavCollapsed] = useState<boolean>(false);

  const currentViewLabel =
    navItems.find((n) => n.id === activeTab)?.label ?? simpleDashboardTitle;
  const explorerBackLabel =
    drilldownOrigin?.label ??
    (lastDashboardTab !== 'explorer'
      ? navItems.find((n) => n.id === lastDashboardTab)?.label ?? rootTabLabel
      : rootTabLabel);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = isImpersonating
        ? `[Viewing as ${access.displayName || access.email}] ${currentViewLabel} · FreshOps Analytics`
        : `${currentViewLabel} · FreshOps Analytics`;
    }
  }, [currentViewLabel, isImpersonating, access.displayName, access.email]);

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
    try {
      window.history.pushState({freshopsTab: tab}, '', buildTabHref(tab));
    } catch {
      // Ignore history restrictions inside sandboxed frames
    }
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
        className={`fixed inset-y-0 left-0 z-50 w-[264px] bg-md-surface-low border-r border-md-outline-variant/60 flex flex-col transition-all duration-200 lg:sticky lg:top-0 lg:h-screen shrink-0 ${
          isMobileNavOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        } ${
          isDesktopNavCollapsed
            ? 'lg:hidden lg:w-0 lg:overflow-hidden lg:border-r-0'
            : 'lg:translate-x-0'
        }`}
      >
        {/* Drawer Brand Header */}
        <div className="relative overflow-hidden px-4 h-16 flex items-center justify-between gap-2 shrink-0">
          <WinterBannerScene variant="sidebar" />
          <button
            type="button"
            onClick={() => handleSelectTab(rootTab)}
            className="relative z-10 flex items-center gap-3 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl overflow-hidden border border-md-outline-variant bg-md-primary-container shrink-0 flex items-center justify-center shadow-sm">
              <img
                src={cccfpdShieldEmblem}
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
            onClick={() => setIsDesktopNavCollapsed(true)}
            aria-label="Collapse navigation sidebar"
            title="Collapse sidebar"
            className="relative z-10 hidden lg:inline-flex p-1.5 rounded-full text-md-on-surface-variant bg-md-surface-lowest/70 backdrop-blur-xs border border-md-outline-variant/40 hover:bg-md-surface-container cursor-pointer shrink-0 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="relative z-10 lg:hidden p-1.5 rounded-full text-md-on-surface-variant bg-md-surface-lowest/70 backdrop-blur-xs border border-md-outline-variant/40 hover:bg-md-surface-container cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* M3 Drawer Destination List */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <div className="px-3 pb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
              Workspaces
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  openSettings('general');
                  setIsMobileNavOpen(false);
                }}
                title="Show or hide workspace views"
                aria-label="Show or hide workspace views"
                className="text-[11px] font-medium text-md-primary hover:underline cursor-pointer"
              >
                Show / hide
              </button>
            )}
          </div>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const href = buildTabHref(item.id);
            return (
              <div
                key={item.id}
                className={`group flex items-center rounded-full transition-colors ${
                  isActive
                    ? 'bg-md-secondary-container text-md-on-secondary-container font-semibold'
                    : 'text-md-on-surface-variant font-medium hover:bg-md-surface-container hover:text-md-on-surface'
                }`}
              >
                <a
                  href={href}
                  onClick={(e) => {
                    if (
                      !e.metaKey &&
                      !e.ctrlKey &&
                      !e.shiftKey &&
                      !e.altKey &&
                      e.button === 0
                    ) {
                      e.preventDefault();
                      handleSelectTab(item.id);
                    }
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-2.5 text-sm xl:text-[15px] rounded-l-full"
                >
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      isActive ? 'text-md-on-secondary-container' : 'text-md-on-surface-variant'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </a>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open ${item.label} in new browser tab`}
                  aria-label={`Open ${item.label} in new browser tab`}
                  className={`p-2 mr-1.5 rounded-full transition-opacity shrink-0 ${
                    isActive
                      ? 'text-md-on-secondary-container/75 hover:text-md-on-secondary-container hover:bg-black/5 dark:hover:bg-white/10 opacity-85 group-hover:opacity-100'
                      : 'text-md-on-surface-variant/70 hover:text-md-on-surface hover:bg-black/5 dark:hover:bg-white/10 opacity-60 group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            );
          })}
        </nav>

        {/* Drawer Data Source, Settings & Theme Utilities */}
        <div className="p-3 border-t border-md-outline-variant/50 space-y-2.5 shrink-0">
          <div className="rounded-2xl bg-md-surface-container px-3.5 py-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-md-on-surface-variant">
                Dataset Scope
              </span>
              <span
                className={`font-mono tabular-nums text-xs font-semibold ${
                  isCriticalVolumeExceeded
                    ? 'text-md-error'
                    : isTimesliceOutsideData
                      ? 'text-md-warning'
                      : 'text-md-primary'
                }`}
              >
                {displayedTickets.length} tickets
              </span>
            </div>
            {activeTimesliceLabel && (
              <p className="text-xs font-medium text-md-on-surface truncate">
                Timeslice: {activeTimesliceLabel}
              </p>
            )}
            <p className="text-xs text-md-on-surface-variant truncate" title={sourceMeta.label}>
              {sourceMeta.label}
            </p>
          </div>

          <div className={isAdmin ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  openSettings('general');
                  setIsMobileNavOpen(false);
                }}
                aria-label="Open analytics settings"
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                  isCriticalVolumeExceeded
                    ? 'bg-md-error-container border-md-error/40 text-md-on-error-container hover:brightness-95'
                    : 'bg-md-surface-lowest border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
                }`}
              >
                <Settings className="w-3.5 h-3.5 text-md-primary shrink-0" />
                <span>Settings</span>
                {isCriticalVolumeExceeded && (
                  <AlertTriangle className="w-3 h-3 text-md-error shrink-0" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container transition-colors whitespace-nowrap cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-md-warning shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-md-primary shrink-0" />
              )}
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
          </div>

          {isAdmin ? (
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
          ) : (
            <button
              type="button"
              disabled={isRefreshingLive || isInitialSyncing}
              onClick={() => {
                void syncFreshserviceLive(false, {
                  departments: savedDepartmentsRef.current,
                  forceRefresh: true,
                });
                setIsMobileNavOpen(false);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-60 rounded-full transition-all cursor-pointer shadow-xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingLive || isInitialSyncing ? 'animate-spin' : ''}`}
              />
              <span>{isRefreshingLive ? 'Refreshing…' : 'Refresh Live Data'}</span>
            </button>
          )}

          <div className="pt-2.5 border-t border-md-outline-variant/50 flex items-center justify-between gap-2">
            <div
              className={`min-w-0 ${isImpersonating ? 'border-l-2 border-md-warning pl-2' : ''}`}
              title={
                isImpersonating
                  ? `Viewing as ${access.email} (signed in as ${realAccess.email})`
                  : access.email
              }
            >
              {isImpersonating && (
                <p className="text-[10px] font-semibold uppercase tracking-wide text-md-warning leading-tight">
                  Viewing as
                </p>
              )}
              <p className="text-xs font-semibold text-md-on-surface truncate">
                {access.displayName || access.email}
              </p>
              <p className="text-[11px] text-md-on-surface-variant truncate">
                {isAdmin ? 'Admin' : 'User'} ·{' '}
                {access.allDepartments
                  ? 'All departments'
                  : access.departments.length === 1
                    ? access.departments[0]
                    : `${access.departments.length} departments`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              aria-label="Sign out"
              title={`Sign out (${realAccess.email})`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Material 3 Top App Bar */}
        <header className="bg-md-surface-low/95 backdrop-blur-sm border-b border-md-outline-variant/60 sticky top-0 z-30">
          {isImpersonating && (
            <div
              role="status"
              aria-live="polite"
              className="bg-md-warning-container text-md-on-warning-container border-b border-md-warning/40"
            >
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  <UserCheck className="w-4 h-4 text-md-warning shrink-0" />
                  <span className="font-semibold">
                    Viewing as {access.displayName || access.email}
                  </span>
                  {access.displayName &&
                    access.displayName.toLowerCase() !== access.email.toLowerCase() && (
                      <span className="font-mono text-[11px] opacity-85 truncate max-w-[220px]">
                        ({access.email})
                      </span>
                    )}
                  <span aria-hidden="true" className="opacity-60">
                    ·
                  </span>
                  <span
                    title={access.allDepartments ? 'All departments' : access.departments.join(', ')}
                  >
                    {isAdmin ? 'Admin' : 'Standard User'} ·{' '}
                    {access.allDepartments
                      ? 'All departments'
                      : access.departments.length <= 3
                        ? access.departments.join(', ')
                        : `${access.departments.slice(0, 3).join(', ')} +${access.departments.length - 3} more`}
                  </span>
                  <span className="hidden xl:inline opacity-75">
                    · Signed in as {realAccess.email}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onSwitchImpersonatedUser}
                    className="px-2.5 py-1 text-xs font-medium rounded-full border border-md-on-warning-container/35 hover:bg-md-on-warning-container/10 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Switch user
                  </button>
                  <button
                    type="button"
                    onClick={onStopImpersonation}
                    className="px-3 py-1 text-xs font-semibold rounded-full bg-md-on-warning-container text-md-warning-container hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    Return to my account
                  </button>
                </div>
              </div>
            </div>
          )}
          {!isImpersonating && impersonationNotice && (
            <div
              role="status"
              aria-live="polite"
              className="bg-md-primary-container text-md-on-primary-container border-b border-md-primary/25"
            >
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium">{impersonationNotice}</span>
                <button
                  type="button"
                  onClick={onDismissImpersonationNotice}
                  aria-label="Dismiss notice"
                  className="p-1 rounded-full hover:bg-md-on-primary-container/10 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          <div className="relative overflow-hidden">
            {/* Animated festive winter scene background */}
            <WinterBannerScene />

            <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsMobileNavOpen(true)}
                  aria-label="Open navigation menu"
                  className="lg:hidden p-2 -ml-1 rounded-full text-md-on-surface hover:bg-md-surface-container/80 cursor-pointer"
                >
                  <Menu className="w-5 h-5" />
                </button>
                {isDesktopNavCollapsed && (
                  <button
                    type="button"
                    onClick={() => setIsDesktopNavCollapsed(false)}
                    aria-label="Expand navigation sidebar"
                    title="Expand sidebar"
                    className="hidden lg:inline-flex p-2 -ml-1 rounded-full text-md-on-surface hover:bg-md-surface-container/80 cursor-pointer"
                  >
                    <PanelLeftOpen className="w-5 h-5" />
                  </button>
                )}
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg lg:text-xl font-display font-bold tracking-tight text-md-on-surface truncate">
                    {currentViewLabel}
                  </h1>
                  <p className="text-xs lg:text-sm text-md-on-surface-variant truncate hidden sm:block">
                    Contra Costa County Fire Protection District ·{' '}
                    {activeTab === 'queue'
                      ? `${resolvedDepartmentLabel} · My Tickets & Unassigned Queue`
                      : resolvedDepartments.length === 0
                        ? access.allDepartments
                          ? 'IT Service Desk Operations'
                          : allDepartmentsDisplayLabel
                        : `${resolvedDepartmentLabel} Operations`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleRemixXkcd()}
                aria-label="Show a random xkcd cartoon"
                title="Show a random xkcd cartoon"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-md-outline-variant/80 bg-md-surface-lowest/90 backdrop-blur-xs text-md-on-surface hover:bg-md-surface-container transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <Shuffle className="w-3.5 h-3.5 text-md-primary" />
                <span>Remix</span>
              </button>
            </div>
          </div>
        </header>

        {/* Material 3 Tonal Action / Filter Bar */}
        {activeTab !== 'queue' && (
        <div className="bg-md-surface-low/65 border-b border-md-outline-variant/60">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            {isTimeslicedTab ? (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Time cadence"
                  className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full"
                >
                  {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => handleChangeGranularity(g)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer ${
                        granularity === g
                          ? 'bg-md-primary text-md-on-primary shadow-xs'
                          : 'text-md-on-surface-variant hover:text-md-on-surface'
                      }`}
                    >
                      {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
                    </button>
                  ))}
                </div>

                {activeTimeslice && activeTimeslice.slots.length > 0 && (
                  <div className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-md-primary ml-1 shrink-0 hidden sm:block" />
                    <button
                      type="button"
                      disabled={activeTimeslice.activeIdx <= 0}
                      onClick={() =>
                        activeTimeslice.activeIdx > 0 &&
                        setSelectedPeriodKey(
                          activeTimeslice.slots[activeTimeslice.activeIdx - 1].key
                        )
                      }
                      aria-label="Previous period"
                      className="p-1.5 rounded-full text-md-on-surface-variant hover:bg-md-surface-container disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <select
                      aria-label="Select period"
                      value={activeTimeslice.activeSlot?.key ?? ''}
                      onChange={(e) => setSelectedPeriodKey(e.target.value)}
                      className="text-xs font-medium bg-md-surface-lowest border border-md-outline-variant rounded-full px-3 py-1 text-md-on-surface"
                    >
                      {activeTimeslice.slots.map((b) => (
                        <option key={b.key} value={b.key}>
                          {b.label}
                          {b.key === activeTimeslice.currentCalendarKey ? ' (Current)' : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={
                        activeTimeslice.activeIdx < 0 ||
                        activeTimeslice.activeIdx >= activeTimeslice.slots.length - 1
                      }
                      onClick={() =>
                        activeTimeslice.activeIdx >= 0 &&
                        activeTimeslice.activeIdx < activeTimeslice.slots.length - 1 &&
                        setSelectedPeriodKey(
                          activeTimeslice.slots[activeTimeslice.activeIdx + 1].key
                        )
                      }
                      aria-label="Next period"
                      className="p-1.5 rounded-full text-md-on-surface-variant hover:bg-md-surface-container disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    {activeTimeslice.activeSlot &&
                      activeTimeslice.currentCalendarKey &&
                      activeTimeslice.activeSlot.key !== activeTimeslice.currentCalendarKey && (
                        <button
                          type="button"
                          onClick={() => setSelectedPeriodKey(activeTimeslice.currentCalendarKey)}
                          title="Jump to current period"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full bg-md-secondary-container text-md-on-secondary-container cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Current</span>
                        </button>
                      )}
                  </div>
                )}

                <div className="ml-1">
                  <DepartmentMultiSelect
                    departments={departmentOptions}
                    selectedDepartments={resolvedDepartments}
                    allLabel={allDepartmentsDisplayLabel}
                    disabled={!canSwitchDepartments}
                    lockedLabel={singleAssignedDepartment ?? allDepartmentsDisplayLabel}
                    onApply={handleSelectAndSaveDepartments}
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-md-on-surface-variant">
                <span className="font-semibold text-md-primary">Scope</span>
                {activeTimesliceLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-md-on-surface">{activeTimesliceLabel}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                    isCriticalVolumeExceeded
                      ? 'text-md-error font-semibold'
                      : isTimesliceOutsideData
                        ? 'text-md-warning font-semibold'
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
                    ? `${displayedTickets.length} of ${tickets.length} tickets`
                    : `${displayedTickets.length} tickets`}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!isExecutiveTab && !isTimeslicedTab && (
                <>
                  <DepartmentMultiSelect
                    departments={departmentOptions}
                    selectedDepartments={resolvedDepartments}
                    allLabel={allDepartmentsDisplayLabel}
                    disabled={!canSwitchDepartments}
                    lockedLabel={singleAssignedDepartment ?? allDepartmentsDisplayLabel}
                    onApply={handleSelectAndSaveDepartments}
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
                disabled={displayedTickets.length === 0}
                onClick={handleExportFilteredCsv}
                title={`Export ${displayedTickets.length} tickets to CSV`}
                aria-label={`Export ${displayedTickets.length} tickets as CSV`}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-md-on-surface bg-md-surface-lowest border border-md-outline-variant hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>

              <button
                type="button"
                disabled={displayedTickets.length === 0}
                onClick={() =>
                  setChartBuilderState({
                    isOpen: true,
                    tickets: displayedTickets,
                    label: activeTimesliceLabel
                      ? `${effectiveScopeLabel} (${activeTimesliceLabel})`
                      : effectiveScopeLabel,
                    useLiveScope: true,
                    initialConfig: null,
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
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
          {syncError && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 rounded-2xl bg-md-error-container/65 border border-md-error/35 text-md-on-error-container flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-md-error shrink-0" />
                <span>{syncError}</span>
              </div>
              <button
                type="button"
                disabled={isRefreshingLive || isInitialSyncing}
                onClick={() =>
                  void syncFreshserviceLive(false, {
                    departments: savedDepartmentsRef.current,
                    forceRefresh: true,
                  })
                }
                className="px-3.5 py-1.5 text-xs font-semibold bg-md-surface-lowest text-md-on-surface border border-md-outline-variant rounded-full hover:bg-md-surface-container cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {isInitialSyncing && rawTickets.length === 0 ? (
            <div className="bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-14 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-6 h-6 text-md-primary animate-spin" />
              <div className="space-y-1">
                <h2 className="text-base font-display font-semibold text-md-on-surface">
                  Loading workspace tickets
                </h2>
                <p className="text-xs text-md-on-surface-variant">
                  Fetching Freshservice records for your authorized department scope…
                </p>
              </div>
            </div>
          ) : (
          <>
          {/* Out-of-Range Timeslice Warning Banner */}
          {isTimesliceOutsideData && activeTimeslice && (
            <div
              role="alert"
              className="mb-5 px-4 py-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-500/40 text-amber-950 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-semibold">
                    Selected timeslice ({activeTimeslice.activeSlot?.label ?? 'Current period'}) is
                    outside the imported data.
                  </span>{' '}
                  <span className="text-amber-900/90 dark:text-amber-200/90">
                    {activeTimeslice.minTicketDay && activeTimeslice.maxTicketDay
                      ? `Imported tickets cover ${formatDayDisplay(activeTimeslice.minTicketDay)} – ${formatDayDisplay(activeTimeslice.maxTicketDay)}.`
                      : 'No tickets match this date range.'}{' '}
                    Sync Freshservice{isAdmin ? ' or import updated data' : ''} to populate this period.
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeTimeslice.latestSlotWithData && (
                  <button
                    type="button"
                    onClick={() => setSelectedPeriodKey(activeTimeslice.latestSlotWithData!.key)}
                    className="px-3.5 py-1.5 text-xs font-medium bg-md-surface-lowest text-md-on-surface border border-md-outline-variant hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Jump to {activeTimeslice.latestSlotWithData.label}
                  </button>
                )}
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => setIsImportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 rounded-full transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Sync / Import Data
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isRefreshingLive}
                    onClick={() =>
                      void syncFreshserviceLive(false, {
                        departments: savedDepartmentsRef.current,
                        forceRefresh: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-60 rounded-full transition-all whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLive ? 'animate-spin' : ''}`} />
                    Refresh Live Data
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Critical Incoming Volume Threshold Alert Banner */}
          {isCriticalVolumeExceeded && activeTab !== 'queue' && (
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
                    <strong className="font-mono tabular-nums">{displayedTickets.length}</strong>{' '}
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
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => openSettings('general')}
                    className="px-3.5 py-1.5 text-xs font-medium bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Adjust Threshold
                  </button>
                )}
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

          {activeTab === 'queue' && (
            <MyQueueView
              tickets={departmentTickets}
              access={access}
              availableDepartments={departmentOptions}
              canSwitchDepartments={canSwitchDepartments}
              selectedDepartments={resolvedDepartments}
              onChangeDepartments={handleSelectAndSaveDepartments}
              freshserviceDomain={
                sourceMeta.domain ||
                serverFreshserviceDomain ||
                normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
                DEFAULT_FRESHSERVICE_DOMAIN
              }
              canPersistPreferences={!isImpersonating}
              onInspectTicket={setInspectedTicket}
            />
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
                onOpenSettings={isAdmin ? () => openSettings('general') : undefined}
                onChangeGranularity={handleChangeGranularity}
                selectedPeriodKey={selectedPeriodKey}
                onSelectPeriodKey={setSelectedPeriodKey}
                onDrillToExplorer={(patch) => {
                  setFocusedChartId(null);
                  handleDrillToExplorer(patch);
                }}
              />
            </div>
          )}

          {(activeTab === 'simple' || drilldownOrigin?.tab === 'simple') && (
            <div className={activeTab === 'simple' ? undefined : 'hidden'}>
              <SimpleDashboardView
                tickets={tickets}
                granularity={granularity}
                sourceKind={sourceMeta.kind}
                selectedPeriodKey={selectedPeriodKey}
                selectedDepartment={resolvedSimpleDepartment}
                departmentLabel={simpleDepartmentLabel}
                canChangeDepartment={canSwitchDepartments}
                freshserviceDomain={
                  sourceMeta.domain ||
                  serverFreshserviceDomain ||
                  normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
                  DEFAULT_FRESHSERVICE_DOMAIN
                }
                focusedChartId={focusedChartId}
                buildDashboardShareUrl={({focusChart, drill}) =>
                  drill
                    ? buildChartShareUrl({
                        view: 'explorer',
                        drill,
                      })
                    : buildChartShareUrl({
                        view: 'simple',
                        dept: resolvedSimpleDepartment,
                        granularity,
                        periodKey: selectedPeriodKey,
                        focusChart: focusChart ?? null,
                      })
                }
                onDrillToExplorer={(patch) => {
                  setFocusedChartId(null);
                  handleDrillToExplorer(patch);
                }}
                onOpenImport={isAdmin ? () => setIsImportOpen(true) : undefined}
              />
            </div>
          )}

          {(activeTab === 'executive' || drilldownOrigin?.tab === 'executive') && (
            <div className={activeTab === 'executive' ? undefined : 'hidden'}>
              <ExecutiveDashboardView
                tickets={departmentTickets}
                activeScopeLabel={
                  access.allDepartments ? 'Organization-Wide' : allDepartmentsDisplayLabel
                }
                selectedDepartment={resolvedExecutiveDepartment}
                onChangeDepartment={handleSelectAndSaveDepartment}
                canViewAllDepartments={access.allDepartments}
                allowedDepartments={departmentOptions}
                departmentSelector={
                  <DepartmentMultiSelect
                    departments={departmentOptions}
                    selectedDepartments={resolvedDepartments}
                    allLabel={allDepartmentsDisplayLabel}
                    disabled={!canSwitchDepartments}
                    lockedLabel={singleAssignedDepartment ?? allDepartmentsDisplayLabel}
                    showLabelPrefix={false}
                    alignRight
                    onApply={handleSelectAndSaveDepartments}
                  />
                }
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

          {(activeTab === 'hygiene' || drilldownOrigin?.tab === 'hygiene') && (
            <div className={activeTab === 'hygiene' ? undefined : 'hidden'}>
              <TicketHygieneView
                tickets={hygieneDashboardTickets}
                timesliceTickets={hygieneTimeslice?.timesliceTickets ?? hygieneDashboardTickets}
                prevTimesliceTickets={hygieneComparison?.prevTickets ?? []}
                granularity={granularity}
                currStart={hygieneComparison?.currStart ?? hygieneTimeslice?.currStart ?? ''}
                currEnd={hygieneComparison?.currEnd ?? hygieneTimeslice?.currEnd ?? ''}
                currRangeLabel={hygieneComparison?.currLabel || activeTimesliceLabel || ''}
                prevStart={hygieneComparison?.prevStart ?? null}
                prevEnd={hygieneComparison?.prevEnd ?? null}
                prevRangeLabel={hygieneComparison?.prevLabel ?? null}
                timesliceLabel={activeTimesliceLabel}
                departmentLabel={hygieneDepartmentLabel}
                groupDrillPatch={
                  resolvedHygieneDepartment !== 'All' ? {group: resolvedHygieneDepartment} : {}
                }
                freshserviceDomain={
                  sourceMeta.domain ||
                  serverFreshserviceDomain ||
                  normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
                  DEFAULT_FRESHSERVICE_DOMAIN
                }
                sourceKind={sourceMeta.kind}
                scopeMode={hygieneScopeMode}
                onChangeScopeMode={setHygieneScopeMode}
                isHydratingResolutionNotes={isHydratingResolutionNotes}
                focusedChartId={focusedChartId}
                buildShareUrl={({focusChart, drill}) =>
                  drill
                    ? buildChartShareUrl({
                        view: 'explorer',
                        drill,
                      })
                    : buildChartShareUrl({
                        view: 'hygiene',
                        dept: resolvedHygieneDepartment,
                        granularity,
                        periodKey: selectedPeriodKey,
                        focusChart: focusChart ?? null,
                      })
                }
                onDrillToExplorer={(patch) => {
                  setFocusedChartId(null);
                  handleDrillToExplorer(patch);
                }}
              />
            </div>
          )}

          {activeTab === 'explorer' && (
            <TicketExplorerView
              tickets={scopedTickets}
              granularity={granularity}
              filters={explorerFilters}
              canSwitchDepartments={canSwitchDepartments}
              accessScopeKey={accessScopeKey}
              userEmail={isImpersonating ? '' : realAccess.email}
              canPersistPreferences={!isImpersonating}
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
                setChartBuilderState({
                  isOpen: true,
                  tickets: subset,
                  label,
                  useLiveScope: false,
                  initialConfig: null,
                })
              }
            />
          )}
          </>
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
          tickets={
            chartBuilderState.useLiveScope
              ? activeTab === 'explorer'
                ? filterTicketsForExplorer(scopedTickets, explorerFilters, granularity)
                : displayedTickets
              : chartBuilderState.tickets.filter((t) => isDepartmentAllowed(t.group, access))
          }
          viewLabel={
            chartBuilderState.useLiveScope
              ? activeTab === 'explorer'
                ? chartBuilderState.label || 'Filtered Explorer Tickets'
                : activeTimesliceLabel
                  ? `${effectiveScopeLabel} (${activeTimesliceLabel})`
                  : effectiveScopeLabel
              : chartBuilderState.label
          }
          freshserviceDomain={
            sourceMeta.domain ||
            serverFreshserviceDomain ||
            normalizeFreshserviceHost(appSettings.freshserviceDomain) ||
            DEFAULT_FRESHSERVICE_DOMAIN
          }
          initialConfig={chartBuilderState.initialConfig}
          buildShareUrl={(config) =>
            buildChartShareUrl({
              view: activeTab,
              dept: resolvedDepartment,
              granularity,
              periodKey: selectedPeriodKey,
              customChart: config,
              explorer: activeTab === 'explorer' ? explorerFilters : null,
            })
          }
          buildSegmentDrillUrl={(groupBy, key, label) =>
            buildChartShareUrl({
              view: 'explorer',
              drill: patchFromChartSegment(groupBy, key, label),
            })
          }
          onDrillToSegment={(groupBy, key, label) =>
            handleDrillToExplorer(patchFromChartSegment(groupBy, key, label))
          }
        />
        <DataImportModal
          isOpen={isAdmin && isImportOpen}
          onClose={() => setIsImportOpen(false)}
          currentSource={sourceMeta}
          selectedDepartment={resolvedDepartment}
          selectedDepartments={resolvedDepartments}
          sampleTickets={sampleTickets}
          onLoadTickets={handleLoadTickets}
        />
        <XkcdModal
          isOpen={isXkcdOpen}
          comic={xkcdComic}
          isLoading={isXkcdLoading}
          error={xkcdError}
          onClose={() => setIsXkcdOpen(false)}
          onRemix={() => void handleRemixXkcd()}
        />
        <SettingsModal
          isOpen={isAdmin && isSettingsOpen}
          isAdmin={isAdmin}
          currentUserEmail={access.email}
          realUserEmail={realAccess.email}
          realAccess={realAccess}
          isImpersonating={isImpersonating}
          onImpersonateUser={onImpersonateUser}
          onStopImpersonation={onStopImpersonation}
          availableDepartments={availableDepartments}
          initialSection={settingsSection}
          onClose={() => setIsSettingsOpen(false)}
          settings={appSettings}
          theme={theme}
          onChangeTheme={onChangeTheme}
          currentFilteredCount={scopedTickets.length}
          activeScopeLabel={activeScopeLabel}
          detectedFreshserviceDomain={sourceMeta.domain || serverFreshserviceDomain}
          onChangeSettings={handleChangeSettings}
          onResetDefaults={() => handleChangeSettings(DEFAULT_APP_SETTINGS)}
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
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => openSettings('general')}
                  className="hover:text-md-primary transition-colors cursor-pointer"
                >
                  Analytics Settings
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnToRoot}
                className="hover:text-md-primary transition-colors cursor-pointer"
              >
                {rootTabLabel}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
