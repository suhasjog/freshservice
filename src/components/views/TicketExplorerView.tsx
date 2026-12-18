import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  Columns3,
  Download,
  ExternalLink,
  Filter,
  GripVertical,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {Granularity, TicketRecord} from '../../types/ticket';
import {formatHours, getPeriodInfo} from '../../utils/analytics';
import {exportTicketsToCsv} from '../../utils/csvParser';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';
import {
  compareTicketStatuses,
  isTicketActiveStatus,
  isTicketClosedStatus,
} from '../../utils/ticketStatus';
import {
  type HygieneFilterKind,
  type HygieneOpenAgeBucket,
  matchesHygieneFilter,
} from '../../utils/ticketHygiene';
import {extractTicketBattalion, extractTicketLocation} from '../../utils/ticketLocation';
import {
  type ColumnDataType,
  ColumnFilterPopover,
  type ColumnFilterRule,
} from './ColumnFilterPopover';
import {getImpersonatedUserEmail} from '../../firebase';
import {
  EXPLORER_COLUMN_KEYS,
  EXPLORER_MAX_COLUMN_WIDTH,
  EXPLORER_MAX_HIDDEN_COLUMNS,
  type ExplorerColumnKey,
  type ExplorerColumnPreferences,
  sanitizeExplorerColumnPreferences,
  saveUserExplorerColumnPrefs,
  serializeExplorerColumnPreferences,
  subscribeUserExplorerColumnPrefs,
} from '../../services/userPreferencesService';
import {normalizeEmail} from '../../utils/accessControl';

export interface ExplorerFilterState {
  search: string;
  group: string;
  status: string;
  statusGroup?: 'all' | 'active' | 'closed';
  agingBucket?:
    | 'all'
    | '0_24h'
    | '24_48h'
    | '48h_7d'
    | 'over_48h'
    | 'over_7d'
    | 'breached_open'
    | '0_10d'
    | '11_30d'
    | '0_30d'
    | '31_60d'
    | '61_90d'
    | 'over_90d';
  priority: string;
  priorityGroup?: 'all' | 'urgent_high' | 'medium_low';
  type: string;
  category: string;
  agent: string;
  source: string;
  station?: string;
  battalion?: string;
  slaOnly: 'all' | 'breached' | 'met';
  overdueOnly?: boolean;
  hygieneFilter?: HygieneFilterKind;
  hygieneAgeBucket?: HygieneOpenAgeBucket;
  periodKey: string;
  resolvedPeriodKey?: string;
  periodGranularity?: Granularity;
  dateRange?: {
    startDate: string;
    endDate: string;
    field: 'created' | 'resolved';
    label: string;
  };
}

export function isTicketOverdue(t: TicketRecord, nowMs = Date.now()): boolean {
  if (!isTicketActiveStatus(t.status)) return false;
  if (t.state && t.state.trim()) {
    return t.state.trim().toLowerCase().includes('overdue');
  }
  const dueMs = t.dueBy ? new Date(t.dueBy).getTime() : NaN;
  if (Number.isFinite(dueMs) && nowMs > dueMs) return true;
  return t.slaBreached;
}

interface TicketExplorerViewProps {
  tickets: TicketRecord[];
  granularity: Granularity;
  filters: ExplorerFilterState;
  canSwitchDepartments?: boolean;
  accessScopeKey?: string;
  userEmail?: string;
  canPersistPreferences?: boolean;
  freshserviceDomain?: string | null;
  backLabel?: string;
  onBack?: () => void;
  onChangeFilters: (next: ExplorerFilterState) => void;
  onInspectTicket: (ticket: TicketRecord) => void;
  onCreateChart?: (subset: TicketRecord[], label: string) => void;
}

type ColumnKey = ExplorerColumnKey;

interface ColumnDef {
  key: ColumnKey;
  label: string;
  dataType: ColumnDataType;
  alignRight?: boolean;
  defaultWidth: number;
  minWidth: number;
}

const COLUMNS: ColumnDef[] = [
  {key: 'id', label: 'ID', dataType: 'number', defaultWidth: 100, minWidth: 74},
  {key: 'subject', label: 'Subject', dataType: 'text', defaultWidth: 280, minWidth: 140},
  {key: 'agent', label: 'Agent', dataType: 'text', defaultWidth: 150, minWidth: 92},
  {key: 'type', label: 'Type', dataType: 'text', defaultWidth: 132, minWidth: 88},
  {key: 'priority', label: 'Priority', dataType: 'text', defaultWidth: 100, minWidth: 78},
  {key: 'status', label: 'Status', dataType: 'text', defaultWidth: 120, minWidth: 80},
  {key: 'state', label: 'State', dataType: 'text', defaultWidth: 120, minWidth: 82},
  {key: 'group', label: 'Group', dataType: 'text', defaultWidth: 160, minWidth: 96},
  {key: 'source', label: 'Source', dataType: 'text', defaultWidth: 96, minWidth: 74},
  {key: 'requester', label: 'Requester', dataType: 'text', defaultWidth: 196, minWidth: 112},
  {key: 'createdAt', label: 'Created', dataType: 'date', alignRight: true, defaultWidth: 116, minWidth: 92},
  {key: 'dueBy', label: 'Due By', dataType: 'date', alignRight: true, defaultWidth: 156, minWidth: 96},
  {
    key: 'firstResponseHours',
    label: 'First Resp.',
    dataType: 'number',
    alignRight: true,
    defaultWidth: 118,
    minWidth: 92,
  },
  {
    key: 'resolutionHours',
    label: 'Resolution',
    dataType: 'number',
    alignRight: true,
    defaultWidth: 116,
    minWidth: 90,
  },
  {key: 'sla', label: 'SLA', dataType: 'text', alignRight: true, defaultWidth: 96, minWidth: 72},
];

const COLUMN_MAP: Record<ColumnKey, ColumnDef> = COLUMNS.reduce(
  (acc, col) => {
    acc[col.key] = col;
    return acc;
  },
  {} as Record<ColumnKey, ColumnDef>
);

const DEFAULT_COLUMN_ORDER: ColumnKey[] = [...EXPLORER_COLUMN_KEYS];
const COLUMN_MIN_WIDTHS: Partial<Record<ColumnKey, number>> = COLUMNS.reduce(
  (acc, col) => {
    acc[col.key] = col.minWidth;
    return acc;
  },
  {} as Partial<Record<ColumnKey, number>>
);
const MAX_COLUMN_WIDTH = EXPLORER_MAX_COLUMN_WIDTH;
const COLUMN_PREFS_STORAGE_PREFIX = 'freshops_explorer_columns_v2_';
const DEFAULT_PREFS_SIGNATURE = serializeExplorerColumnPreferences({
  order: DEFAULT_COLUMN_ORDER,
  hiddenColumns: [],
  widths: {},
});

function getColumnPrefsStorageKey(email: string, canPersist: boolean): string | null {
  if (!canPersist) return null;
  const normalized = normalizeEmail(email);
  return normalized ? `${COLUMN_PREFS_STORAGE_PREFIX}${normalized}` : null;
}

function clampColumnWidth(key: ColumnKey, rawWidth: number): number {
  const min = COLUMN_MAP[key]?.minWidth ?? 72;
  if (!Number.isFinite(rawWidth)) return COLUMN_MAP[key]?.defaultWidth ?? 120;
  return Math.min(MAX_COLUMN_WIDTH, Math.max(min, Math.round(rawWidth)));
}

function loadSavedColumnPrefs(storageKey: string | null): ExplorerColumnPreferences {
  if (!storageKey) {
    return {order: [...DEFAULT_COLUMN_ORDER], hiddenColumns: [], widths: {}};
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {order: [...DEFAULT_COLUMN_ORDER], hiddenColumns: [], widths: {}};
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeExplorerColumnPreferences(parsed, COLUMN_MIN_WIDTHS);
  } catch {
    return {order: [...DEFAULT_COLUMN_ORDER], hiddenColumns: [], widths: {}};
  }
}

function reorderColumnList(
  order: readonly ColumnKey[],
  sourceKey: ColumnKey,
  targetKey: ColumnKey,
  position: 'before' | 'after'
): ColumnKey[] {
  if (sourceKey === targetKey) return [...order];
  const withoutSource = order.filter((k) => k !== sourceKey);
  const targetIdx = withoutSource.indexOf(targetKey);
  if (targetIdx === -1) return [...order];
  const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
  const next = [
    ...withoutSource.slice(0, insertIdx),
    sourceKey,
    ...withoutSource.slice(insertIdx),
  ];
  const unchanged = next.every((k, i) => k === order[i]);
  return unchanged ? [...order] : next;
}

const PRIORITY_RANK: Record<string, number> = {
  Urgent: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

function getDisplayValue(t: TicketRecord, key: ColumnKey): string {
  switch (key) {
    case 'id':
      return String(t.id);
    case 'subject':
      return t.subject;
    case 'agent':
      return t.agent;
    case 'type':
      return t.type;
    case 'priority':
      return t.priority;
    case 'status':
      return t.status;
    case 'state':
      return t.state || t.status;
    case 'group':
      return t.group;
    case 'source':
      return t.source;
    case 'requester':
      return t.requester;
    case 'createdAt':
      return t.createdAt.slice(0, 10);
    case 'dueBy':
      return t.dueBy ? t.dueBy.slice(0, 10) : '—';
    case 'firstResponseHours':
      return t.firstResponseHours !== null ? formatHours(t.firstResponseHours) : 'Pending';
    case 'resolutionHours':
      return t.resolutionHours !== null ? formatHours(t.resolutionHours) : 'Open';
    case 'sla':
      return t.slaBreached ? 'Breached' : 'Met';
  }
}

function getNumericValue(t: TicketRecord, key: ColumnKey): number | null {
  if (key === 'id') return t.id;
  if (key === 'firstResponseHours') return t.firstResponseHours;
  if (key === 'resolutionHours') return t.resolutionHours;
  return null;
}

function matchesColumnRule(t: TicketRecord, key: ColumnKey, rule: ColumnFilterRule): boolean {
  const display = getDisplayValue(t, key);

  if (rule.selectedValues && !rule.selectedValues.includes(display)) {
    return false;
  }

  if (rule.textContains) {
    const searchable =
      key === 'requester' && t.requesterEmail ? `${display} ${t.requesterEmail}` : display;
    if (!searchable.toLowerCase().includes(rule.textContains.toLowerCase())) {
      return false;
    }
  }

  if (rule.minNumber !== undefined || rule.maxNumber !== undefined) {
    const num = getNumericValue(t, key);
    if (num === null) return false;
    if (rule.minNumber !== undefined && num < Number(rule.minNumber)) return false;
    if (rule.maxNumber !== undefined && num > Number(rule.maxNumber)) return false;
  }

  if (rule.dateFrom || rule.dateTo) {
    const dateStr = key === 'dueBy' ? (t.dueBy ? t.dueBy.slice(0, 10) : '') : t.createdAt.slice(0, 10);
    if (!dateStr) return false;
    if (rule.dateFrom && dateStr < rule.dateFrom) return false;
    if (rule.dateTo && dateStr > rule.dateTo) return false;
  }

  return true;
}

export function filterTicketsForExplorer(
  tickets: TicketRecord[],
  filters: ExplorerFilterState,
  granularity: Granularity
): TicketRecord[] {
  const effectiveGranularity = filters.periodGranularity || granularity;
  const q = filters.search.trim().toLowerCase();
  const nowMs = Date.now();
  const withoutOverdue = tickets.filter((t) => {
    if (q) {
      const hay = `${t.id} ${t.subject} ${t.description || ''} ${t.station || ''} ${t.battalion || ''} ${t.agent} ${t.group} ${t.requester} ${t.requesterEmail || ''} ${t.category} ${t.type} ${t.source}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (
      filters.group !== 'All' &&
      (t.group || '').trim().toLowerCase() !== filters.group.trim().toLowerCase()
    ) {
      return false;
    }
    if (filters.status !== 'All' && t.status !== filters.status) return false;
    if (filters.statusGroup === 'active' && !isTicketActiveStatus(t.status)) {
      return false;
    }
    if (filters.statusGroup === 'closed' && !isTicketClosedStatus(t.status)) {
      return false;
    }
    if (filters.agingBucket && filters.agingBucket !== 'all') {
      const isActive = isTicketActiveStatus(t.status);
      if (!isActive) return false;
      const ageHrs = Math.max(0, (nowMs - new Date(t.createdAt).getTime()) / 3600_000);
      const ageDays = ageHrs / 24;
      if (filters.agingBucket === '0_24h' && ageHrs > 24) return false;
      if (filters.agingBucket === '24_48h' && (ageHrs <= 24 || ageHrs > 48)) return false;
      if (filters.agingBucket === '48h_7d' && (ageHrs <= 48 || ageHrs > 7 * 24)) return false;
      if (filters.agingBucket === 'over_48h' && ageHrs <= 48) return false;
      if (filters.agingBucket === 'over_7d' && ageHrs <= 7 * 24) return false;
      if (filters.agingBucket === 'breached_open' && !t.slaBreached) return false;
      if (filters.agingBucket === '0_10d' && ageDays > 10) return false;
      if (filters.agingBucket === '11_30d' && (ageDays <= 10 || ageDays > 30)) return false;
      if (filters.agingBucket === '0_30d' && ageDays > 30) return false;
      if (filters.agingBucket === '31_60d' && (ageDays <= 30 || ageDays > 60)) return false;
      if (filters.agingBucket === '61_90d' && (ageDays <= 60 || ageDays > 90)) return false;
      if (filters.agingBucket === 'over_90d' && ageDays <= 90) return false;
    }
    if (filters.priority !== 'All' && t.priority !== filters.priority) return false;
    if (
      filters.priorityGroup === 'urgent_high' &&
      t.priority !== 'Urgent' &&
      t.priority !== 'High'
    ) {
      return false;
    }
    if (
      filters.priorityGroup === 'medium_low' &&
      t.priority !== 'Medium' &&
      t.priority !== 'Low'
    ) {
      return false;
    }
    if (filters.type !== 'All' && t.type !== filters.type) return false;
    if (filters.category !== 'All' && t.category !== filters.category) return false;
    if (filters.agent !== 'All' && t.agent !== filters.agent) return false;
    if (filters.source !== 'All' && t.source !== filters.source) return false;
    if (filters.slaOnly === 'breached' && !t.slaBreached) return false;
    if (filters.slaOnly === 'met' && t.slaBreached) return false;
    if (filters.periodKey !== 'All') {
      const pInfo = getPeriodInfo(new Date(t.createdAt), effectiveGranularity);
      if (pInfo.key !== filters.periodKey) return false;
    }
    if (filters.resolvedPeriodKey && filters.resolvedPeriodKey !== 'All') {
      if (!t.resolvedAt) return false;
      const rInfo = getPeriodInfo(new Date(t.resolvedAt), effectiveGranularity);
      if (rInfo.key !== filters.resolvedPeriodKey) return false;
    }
    if (filters.dateRange) {
      const targetIso =
        filters.dateRange.field === 'resolved' ? t.resolvedAt : t.createdAt;
      if (!targetIso) return false;
      const d = new Date(targetIso);
      if (Number.isNaN(d.getTime())) return false;
      const dayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      if (dayStr < filters.dateRange.startDate || dayStr > filters.dateRange.endDate) {
        return false;
      }
    }
    if (filters.hygieneFilter && filters.hygieneFilter !== 'all') {
      if (!matchesHygieneFilter(t, filters.hygieneFilter, filters.hygieneAgeBucket, nowMs)) {
        return false;
      }
    }
    if (filters.station && filters.station !== 'All') {
      if (extractTicketLocation(t) !== filters.station) return false;
    }
    if (filters.battalion && filters.battalion !== 'All') {
      if (extractTicketBattalion(t) !== filters.battalion) return false;
    }
    return true;
  });

  if (!filters.overdueOnly) return withoutOverdue;
  return withoutOverdue.filter((t) => isTicketOverdue(t, nowMs));
}

export const TicketExplorerView: React.FC<TicketExplorerViewProps> = ({
  tickets,
  granularity,
  filters,
  canSwitchDepartments = true,
  accessScopeKey,
  userEmail = '',
  canPersistPreferences = true,
  freshserviceDomain,
  backLabel,
  onBack,
  onChangeFilters,
  onInspectTicket,
  onCreateChart,
}) => {
  const [sortColumn, setSortColumn] = useState<ColumnKey>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [columnRules, setColumnRules] = useState<Partial<Record<ColumnKey, ColumnFilterRule>>>({});
  const [openFilterCol, setOpenFilterCol] = useState<ColumnKey | null>(null);
  const [page, setPage] = useState<number>(1);
  const pageSize = 25;

  // Per-user persistent column order, visibility & widths
  const normalizedUserEmail = normalizeEmail(userEmail);
  const storageKey = getColumnPrefsStorageKey(normalizedUserEmail, canPersistPreferences);
  const initialColumnPrefs = useMemo(() => loadSavedColumnPrefs(storageKey), [storageKey]);
  const [columnOrder, setColumnOrder] = useState<ColumnKey[]>(initialColumnPrefs.order);
  const [hiddenColumns, setHiddenColumns] = useState<ColumnKey[]>(initialColumnPrefs.hiddenColumns);
  const [columnWidths, setColumnWidths] = useState<Partial<Record<ColumnKey, number>>>(
    initialColumnPrefs.widths
  );
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [prefsSyncStatus, setPrefsSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle'
  );
  const [resizingCol, setResizingCol] = useState<ColumnKey | null>(null);
  const [draggingCol, setDraggingCol] = useState<ColumnKey | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    key: ColumnKey;
    position: 'before' | 'after';
  } | null>(null);
  const columnsMenuRef = useRef<HTMLDivElement | null>(null);
  const resizeStateRef = useRef<{
    key: ColumnKey;
    startX: number;
    startWidth: number;
  } | null>(null);
  const draggingColRef = useRef<ColumnKey | null>(null);
  draggingColRef.current = draggingCol;
  const resizingColRef = useRef<ColumnKey | null>(null);
  resizingColRef.current = resizingCol;
  const remoteLoadedRef = useRef(false);
  const hasPendingLocalEditRef = useRef(false);
  const lastSavedSignatureRef = useRef<string | null>(null);

  const orderedColumns = useMemo(
    () => columnOrder.map((key) => COLUMN_MAP[key]).filter(Boolean),
    [columnOrder]
  );

  const hiddenColumnSet = useMemo(() => new Set<ColumnKey>(hiddenColumns), [hiddenColumns]);

  const visibleColumns = useMemo(
    () => orderedColumns.filter((col) => !hiddenColumnSet.has(col.key)),
    [orderedColumns, hiddenColumnSet]
  );

  const getColumnWidth = (key: ColumnKey): number =>
    columnWidths[key] ?? COLUMN_MAP[key].defaultWidth;

  const totalTableWidth = useMemo(
    () => visibleColumns.reduce((sum, col) => sum + (columnWidths[col.key] ?? col.defaultWidth), 0),
    [visibleColumns, columnWidths]
  );

  const isCustomColumnLayout = useMemo(() => {
    const orderChanged = columnOrder.some((k, i) => k !== DEFAULT_COLUMN_ORDER[i]);
    const hiddenChanged = hiddenColumns.length > 0;
    const widthChanged = COLUMNS.some(
      (col) => columnWidths[col.key] !== undefined && columnWidths[col.key] !== col.defaultWidth
    );
    return orderChanged || hiddenChanged || widthChanged;
  }, [columnOrder, hiddenColumns, columnWidths]);

  const latestPrefsRef = useRef<{
    prefs: ExplorerColumnPreferences;
    sig: string;
    email: string;
    canPersist: boolean;
  }>({
    prefs: {order: columnOrder, hiddenColumns, widths: columnWidths},
    sig: serializeExplorerColumnPreferences({
      order: columnOrder,
      hiddenColumns,
      widths: columnWidths,
    }),
    email: normalizedUserEmail,
    canPersist: canPersistPreferences,
  });
  latestPrefsRef.current = {
    prefs: {order: columnOrder, hiddenColumns, widths: columnWidths},
    sig: serializeExplorerColumnPreferences({
      order: columnOrder,
      hiddenColumns,
      widths: columnWidths,
    }),
    email: normalizedUserEmail,
    canPersist: canPersistPreferences,
  };

  // Close Columns menu on outside click or Escape
  useEffect(() => {
    if (!columnsMenuOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(event.target as Node)) {
        setColumnsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setColumnsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [columnsMenuOpen]);

  // Subscribe to the signed-in user's saved column preferences in Firestore
  useEffect(() => {
    remoteLoadedRef.current = false;
    hasPendingLocalEditRef.current = false;
    lastSavedSignatureRef.current = null;

    if (!canPersistPreferences || !normalizedUserEmail) {
      setPrefsSyncStatus('idle');
      return;
    }

    const unsubscribe = subscribeUserExplorerColumnPrefs(
      normalizedUserEmail,
      (remote) => {
        const isFirstSnapshot = !remoteLoadedRef.current;
        remoteLoadedRef.current = true;

        if (!remote) {
          if (isFirstSnapshot && lastSavedSignatureRef.current === null) {
            lastSavedSignatureRef.current = DEFAULT_PREFS_SIGNATURE;
          }
          return;
        }

        const sanitized = sanitizeExplorerColumnPreferences(remote, COLUMN_MIN_WIDTHS);
        const remoteSig = serializeExplorerColumnPreferences(sanitized);

        if (isFirstSnapshot) {
          lastSavedSignatureRef.current = remoteSig;
          if (!hasPendingLocalEditRef.current) {
            setColumnOrder(sanitized.order);
            setHiddenColumns(sanitized.hiddenColumns);
            setColumnWidths(sanitized.widths);
            setPrefsSyncStatus('saved');
            if (storageKey) {
              try {
                window.localStorage.setItem(storageKey, JSON.stringify(sanitized));
              } catch {
                // Ignore storage quota errors
              }
            }
          }
          return;
        }

        if (
          remoteSig !== lastSavedSignatureRef.current &&
          !hasPendingLocalEditRef.current &&
          !resizingColRef.current
        ) {
          lastSavedSignatureRef.current = remoteSig;
          setColumnOrder(sanitized.order);
          setHiddenColumns(sanitized.hiddenColumns);
          setColumnWidths(sanitized.widths);
          setPrefsSyncStatus('saved');
          if (storageKey) {
            try {
              window.localStorage.setItem(storageKey, JSON.stringify(sanitized));
            } catch {
              // Ignore storage quota errors
            }
          }
        }
      },
      () => {
        remoteLoadedRef.current = true;
        setPrefsSyncStatus('error');
      }
    );

    return () => {
      unsubscribe();
    };
  }, [canPersistPreferences, normalizedUserEmail, storageKey]);

  // Cache locally per user & debounce Firestore writes (never during drag-resizing)
  useEffect(() => {
    if (resizingCol) return;

    const payload: ExplorerColumnPreferences = {
      order: columnOrder,
      hiddenColumns,
      widths: columnWidths,
    };

    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }
    }

    if (!canPersistPreferences || !normalizedUserEmail) return;
    if (!remoteLoadedRef.current || !hasPendingLocalEditRef.current) return;

    const currentSig = serializeExplorerColumnPreferences(payload);
    if (currentSig === lastSavedSignatureRef.current) {
      hasPendingLocalEditRef.current = false;
      return;
    }

    setPrefsSyncStatus('saving');
    const timer = window.setTimeout(() => {
      void saveUserExplorerColumnPrefs(normalizedUserEmail, payload)
        .then(() => {
          if (latestPrefsRef.current.sig === currentSig) {
            lastSavedSignatureRef.current = currentSig;
            hasPendingLocalEditRef.current = false;
            setPrefsSyncStatus('saved');
          }
        })
        .catch(() => {
          setPrefsSyncStatus('error');
        });
    }, 900);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    columnOrder,
    hiddenColumns,
    columnWidths,
    resizingCol,
    canPersistPreferences,
    normalizedUserEmail,
    storageKey,
  ]);

  // Flush any pending unsaved column edit when leaving the view
  useEffect(() => {
    return () => {
      const latest = latestPrefsRef.current;
      if (
        !latest.canPersist ||
        !latest.email ||
        !remoteLoadedRef.current ||
        !hasPendingLocalEditRef.current ||
        getImpersonatedUserEmail()
      ) {
        return;
      }
      if (latest.sig === lastSavedSignatureRef.current) return;
      void saveUserExplorerColumnPrefs(latest.email, latest.prefs).catch(() => {
        // Swallow error on unmount; local cache already holds latest layout.
      });
    };
  }, []);

  const markColumnPrefsDirty = () => {
    hasPendingLocalEditRef.current = true;
  };

  const handleToggleColumnVisibility = (colKey: ColumnKey) => {
    setHiddenColumns((prev) => {
      const currentlyHidden = prev.includes(colKey);
      if (currentlyHidden) {
        markColumnPrefsDirty();
        return prev.filter((k) => k !== colKey);
      }
      const remainingVisibleCount = DEFAULT_COLUMN_ORDER.length - prev.length;
      if (remainingVisibleCount <= 1 || prev.length >= EXPLORER_MAX_HIDDEN_COLUMNS) {
        return prev;
      }
      markColumnPrefsDirty();
      return [...prev, colKey];
    });
    if (!hiddenColumnSet.has(colKey) && openFilterCol === colKey) {
      setOpenFilterCol(null);
    }
  };

  const handleShowAllColumns = () => {
    setHiddenColumns((prev) => {
      if (prev.length === 0) return prev;
      markColumnPrefsDirty();
      return [];
    });
  };

  const handleResetColumns = () => {
    markColumnPrefsDirty();
    setColumnOrder([...DEFAULT_COLUMN_ORDER]);
    setHiddenColumns([]);
    setColumnWidths({});
  };

  const handleResizeStart = (
    e: React.PointerEvent<HTMLDivElement>,
    colKey: ColumnKey
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const startWidth = getColumnWidth(colKey);
    resizeStateRef.current = {key: colKey, startX: e.clientX, startWidth};
    setResizingCol(colKey);
    setOpenFilterCol(null);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = resizeStateRef.current;
    if (!state) return;
    e.preventDefault();
    const deltaX = e.clientX - state.startX;
    const nextWidth = clampColumnWidth(state.key, state.startWidth + deltaX);
    setColumnWidths((prev) =>
      prev[state.key] === nextWidth ? prev : {...prev, [state.key]: nextWidth}
    );
  };

  const handleResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeStateRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    markColumnPrefsDirty();
    resizeStateRef.current = null;
    setResizingCol(null);
  };

  const handleResizeDoubleClick = (e: React.MouseEvent, colKey: ColumnKey) => {
    e.preventDefault();
    e.stopPropagation();
    setColumnWidths((prev) => {
      if (prev[colKey] === undefined) return prev;
      markColumnPrefsDirty();
      const next = {...prev};
      delete next[colKey];
      return next;
    });
  };

  const handleColumnDragStart = (e: React.DragEvent<HTMLTableCellElement>, colKey: ColumnKey) => {
    if (resizingCol || openFilterCol !== null) {
      e.preventDefault();
      return;
    }
    draggingColRef.current = colKey;
    setDraggingCol(colKey);
    setDropTarget(null);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', colKey);
    } catch {
      // Ignore sandboxed dataTransfer restrictions
    }
  };

  const handleColumnDragOver = (e: React.DragEvent<HTMLTableCellElement>, targetKey: ColumnKey) => {
    const sourceKey = draggingColRef.current;
    if (!sourceKey || sourceKey === targetKey) {
      if (dropTarget) setDropTarget(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const position: 'before' | 'after' =
      e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
    setDropTarget((prev) =>
      prev && prev.key === targetKey && prev.position === position
        ? prev
        : {key: targetKey, position}
    );
  };

  const handleColumnDrop = (e: React.DragEvent<HTMLTableCellElement>, targetKey: ColumnKey) => {
    e.preventDefault();
    const sourceKey = draggingColRef.current;
    if (sourceKey && sourceKey !== targetKey) {
      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
      setColumnOrder((prev) => {
        const next = reorderColumnList(prev, sourceKey, targetKey, position);
        if (next.some((k, i) => k !== prev[i])) {
          markColumnPrefsDirty();
        }
        return next;
      });
    }
    draggingColRef.current = null;
    setDraggingCol(null);
    setDropTarget(null);
  };

  const handleColumnDragEnd = () => {
    draggingColRef.current = null;
    setDraggingCol(null);
    setDropTarget(null);
  };

  const handleMoveColumnByKeyboard = (colKey: ColumnKey, direction: -1 | 1) => {
    setColumnOrder((prev) => {
      const idx = prev.indexOf(colKey);
      if (idx === -1) return prev;
      let neighborIdx = idx + direction;
      while (
        neighborIdx >= 0 &&
        neighborIdx < prev.length &&
        hiddenColumnSet.has(prev[neighborIdx])
      ) {
        neighborIdx += direction;
      }
      if (neighborIdx < 0 || neighborIdx >= prev.length) return prev;
      markColumnPrefsDirty();
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(neighborIdx, 0, moved);
      return next;
    });
  };

  useEffect(() => {
    if (accessScopeKey === undefined) return;
    setColumnRules((prev) => {
      if (!prev.group) return prev;
      const next = {...prev};
      delete next.group;
      return next;
    });
    setOpenFilterCol((prev) => (prev === 'group' ? null : prev));
  }, [accessScopeKey]);

  const effectiveGranularity = filters.periodGranularity || granularity;

  const uniquePeriods = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tickets) {
      const info = getPeriodInfo(new Date(t.createdAt), effectiveGranularity);
      map.set(info.key, info.label);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [tickets, effectiveGranularity]);

  // First apply top/drilldown filters except overdueOnly so the Overdue badge count matches the current filtered view
  const baseFilteredWithoutOverdue = useMemo(
    () => filterTicketsForExplorer(tickets, {...filters, overdueOnly: false}, granularity),
    [tickets, filters, granularity]
  );

  const baseFiltered = useMemo(() => {
    if (!filters.overdueOnly) return baseFilteredWithoutOverdue;
    const nowMs = Date.now();
    return baseFilteredWithoutOverdue.filter((t) => isTicketOverdue(t, nowMs));
  }, [baseFilteredWithoutOverdue, filters.overdueOnly]);

  // Build distinct values per column from baseFiltered (excluding that column's own rule for Excel cascading feel)
  const getDistinctValuesForColumn = (targetKey: ColumnKey) => {
    const rowsForChoices = baseFiltered.filter((t) => {
      for (const [k, rule] of Object.entries(columnRules)) {
        const key = k as ColumnKey;
        if (key === targetKey || !rule) continue;
        if (!matchesColumnRule(t, key, rule)) return false;
      }
      return true;
    });

    const counts = new Map<string, number>();
    for (const t of rowsForChoices) {
      const val = getDisplayValue(t, targetKey);
      counts.set(val, (counts.get(val) || 0) + 1);
    }

    return Array.from(counts.entries())
      .map(([value, count]) => ({value, count}))
      .sort((a, b) => {
        if (targetKey === 'id') return Number(b.value) - Number(a.value);
        if (targetKey === 'createdAt') return b.value.localeCompare(a.value);
        if (targetKey === 'priority') return (PRIORITY_RANK[b.value] || 0) - (PRIORITY_RANK[a.value] || 0);
        if (targetKey === 'status') return compareTicketStatuses(a.value, b.value);
        return a.value.localeCompare(b.value);
      });
  };

  // Apply all Excel column filter rules
  const filtered = useMemo(() => {
    const activeEntries = Object.entries(columnRules).filter(
      (entry): entry is [ColumnKey, ColumnFilterRule] => Boolean(entry[1])
    );
    if (activeEntries.length === 0) return baseFiltered;

    return baseFiltered.filter((t) =>
      activeEntries.every(([key, rule]) => matchesColumnRule(t, key, rule))
    );
  }, [baseFiltered, columnRules]);

  const overdueCount = useMemo(() => {
    const nowMs = Date.now();
    const activeEntries = Object.entries(columnRules).filter(
      (entry): entry is [ColumnKey, ColumnFilterRule] => Boolean(entry[1])
    );
    const scope =
      activeEntries.length === 0
        ? baseFilteredWithoutOverdue
        : baseFilteredWithoutOverdue.filter((t) =>
            activeEntries.every(([key, rule]) => matchesColumnRule(t, key, rule))
          );
    return scope.filter((t) => isTicketOverdue(t, nowMs)).length;
  }, [baseFilteredWithoutOverdue, columnRules]);

  // Sort by any column
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortColumn) {
        case 'id':
          cmp = a.id - b.id;
          break;
        case 'createdAt':
          cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          break;
        case 'dueBy':
          cmp =
            (a.dueBy ? new Date(a.dueBy).getTime() : Number.MAX_SAFE_INTEGER) -
            (b.dueBy ? new Date(b.dueBy).getTime() : Number.MAX_SAFE_INTEGER);
          break;
        case 'firstResponseHours':
          cmp = (a.firstResponseHours ?? Number.MAX_SAFE_INTEGER) - (b.firstResponseHours ?? Number.MAX_SAFE_INTEGER);
          break;
        case 'resolutionHours':
          cmp = (a.resolutionHours ?? Number.MAX_SAFE_INTEGER) - (b.resolutionHours ?? Number.MAX_SAFE_INTEGER);
          break;
        case 'priority':
          cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          break;
        case 'status':
          cmp = compareTicketStatuses(a.status, b.status);
          break;
        case 'sla':
          cmp = Number(a.slaBreached) - Number(b.slaBreached);
          break;
        default:
          cmp = getDisplayValue(a, sortColumn).localeCompare(getDisplayValue(b, sortColumn));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filtered, sortColumn, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSortColumn = (col: ColumnKey) => {
    if (sortColumn === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(col);
      setSortDir(col === 'createdAt' || col === 'id' || col === 'priority' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const applyColumnRule = (col: ColumnKey, rule: ColumnFilterRule | null) => {
    setColumnRules((prev) => {
      const next = {...prev};
      if (rule === null) {
        delete next[col];
      } else {
        next[col] = rule;
      }
      return next;
    });
    setPage(1);
  };

  const activeColumnFilterCount = Object.values(columnRules).filter(Boolean).length;
  const hiddenActiveFilterCount = Object.entries(columnRules).filter(
    ([key, rule]) => Boolean(rule) && hiddenColumnSet.has(key as ColumnKey)
  ).length;

  const hasDrilldownFilters =
    filters.search !== '' ||
    filters.group !== 'All' ||
    filters.status !== 'All' ||
    (filters.statusGroup !== undefined && filters.statusGroup !== 'all') ||
    (filters.agingBucket !== undefined && filters.agingBucket !== 'all') ||
    filters.priority !== 'All' ||
    (filters.priorityGroup !== undefined && filters.priorityGroup !== 'all') ||
    filters.type !== 'All' ||
    filters.category !== 'All' ||
    filters.agent !== 'All' ||
    filters.source !== 'All' ||
    (filters.station !== undefined && filters.station !== 'All') ||
    (filters.battalion !== undefined && filters.battalion !== 'All') ||
    filters.slaOnly !== 'all' ||
    Boolean(filters.overdueOnly) ||
    (filters.hygieneFilter !== undefined && filters.hygieneFilter !== 'all') ||
    filters.periodKey !== 'All' ||
    (filters.resolvedPeriodKey !== undefined && filters.resolvedPeriodKey !== 'All') ||
    Boolean(filters.dateRange);

  const hasAnyFilter = hasDrilldownFilters || activeColumnFilterCount > 0;

  const handleResetAll = () => {
    onChangeFilters({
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
    });
    setColumnRules({});
    setOpenFilterCol(null);
    setPage(1);
  };

  const handleDownloadCsv = () => {
    const csv = exportTicketsToCsv(sorted);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `freshservice-tickets-filtered-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeDrilldownSummary = [
    filters.group !== 'All' ? `Group: ${filters.group}` : null,
    filters.agent !== 'All' ? `Agent: ${filters.agent}` : null,
    filters.category !== 'All' ? `Category: ${filters.category}` : null,
    filters.priority !== 'All' ? `Priority: ${filters.priority}` : null,
    filters.priorityGroup === 'urgent_high'
      ? 'Priority Tier: Urgent & High'
      : filters.priorityGroup === 'medium_low'
        ? 'Priority Tier: Medium & Low'
        : null,
    filters.status !== 'All' ? `Status: ${filters.status}` : null,
    filters.statusGroup === 'active'
      ? 'Queue: Active (Open & Waiting)'
      : filters.statusGroup === 'closed'
        ? 'Queue: Closed & Resolved'
        : null,
    filters.agingBucket === '0_24h'
      ? 'Aging: Open 0–24h'
      : filters.agingBucket === '24_48h'
        ? 'Aging: Open 24–48h'
        : filters.agingBucket === '48h_7d'
          ? 'Aging: Open 48h–7d'
          : filters.agingBucket === 'over_48h'
            ? 'Aging: Open > 48h'
            : filters.agingBucket === 'over_7d'
              ? 'Aging: Open > 7 days'
              : filters.agingBucket === 'breached_open'
                ? 'Risk: SLA Breached & Still Open'
                : filters.agingBucket === '0_10d'
                  ? 'Aging: Open 0–10 days'
                  : filters.agingBucket === '11_30d'
                    ? 'Aging: Open 11–30 days'
                    : filters.agingBucket === '0_30d'
                      ? 'Aging: Open 0–30 days'
                      : filters.agingBucket === '31_60d'
                        ? 'Aging: Open 31–60 days'
                        : filters.agingBucket === '61_90d'
                          ? 'Aging: Open 61–90 days'
                          : filters.agingBucket === 'over_90d'
                            ? 'Aging: Open 90+ days'
                            : null,
    filters.type !== 'All' ? `Type: ${filters.type}` : null,
    filters.source !== 'All' ? `Source: ${filters.source}` : null,
    filters.station && filters.station !== 'All' ? `Location: ${filters.station}` : null,
    filters.battalion && filters.battalion !== 'All' ? `Battalion: ${filters.battalion}` : null,
    filters.slaOnly !== 'all' ? `SLA: ${filters.slaOnly}` : null,
    filters.overdueOnly ? 'State: Overdue' : null,
    filters.hygieneFilter === 'unassigned'
      ? 'Hygiene: Unassigned active tickets'
      : filters.hygieneFilter === 'open_gt_8h'
        ? `Hygiene: Open > 8h${
            filters.hygieneAgeBucket === '8_24h'
              ? ' (8–24h)'
              : filters.hygieneAgeBucket === '1_3d'
                ? ' (1–3 days)'
                : filters.hygieneAgeBucket === '3_7d'
                  ? ' (3–7 days)'
                  : filters.hygieneAgeBucket === 'over_7d'
                    ? ' (7+ days)'
                    : ''
          }`
        : filters.hygieneFilter === 'closed_no_resolution'
          ? 'Hygiene: Closed without resolution'
          : filters.hygieneFilter === 'any_hygiene'
            ? 'Hygiene: Any hygiene issue'
            : null,
    filters.periodKey !== 'All' ? `Created (${effectiveGranularity}): ${filters.periodKey}` : null,
    filters.resolvedPeriodKey && filters.resolvedPeriodKey !== 'All'
      ? `Resolved (${effectiveGranularity}): ${filters.resolvedPeriodKey}`
      : null,
    filters.dateRange ? filters.dateRange.label : null,
  ].filter(Boolean) as string[];

  return (
    <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 space-y-4">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {onBack && backLabel && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-md-secondary-container text-md-on-secondary-container hover:brightness-95 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back to {backLabel}</span>
            </button>
          )}
          <div>
            <h2 className="text-lg font-display font-bold text-md-on-surface">
              Ticket Explorer
            </h2>
            <p className="text-xs text-md-on-surface-variant font-mono tabular-nums mt-0.5">
              Showing {sorted.length} of {tickets.length} tickets
              {activeColumnFilterCount > 0
                ? ` · ${activeColumnFilterCount} column filter(s) active${
                    hiddenActiveFilterCount > 0 ? ` (${hiddenActiveFilterCount} hidden)` : ''
                  }`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div ref={columnsMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setColumnsMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={columnsMenuOpen}
              title="Show or hide columns"
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                columnsMenuOpen || hiddenColumns.length > 0
                  ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                  : 'text-md-on-surface bg-md-surface-low border-md-outline-variant hover:bg-md-surface-container'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Columns</span>
              {hiddenColumns.length > 0 && (
                <span className="font-mono tabular-nums text-[11px] opacity-85">
                  {visibleColumns.length}/{DEFAULT_COLUMN_ORDER.length}
                </span>
              )}
            </button>

            {columnsMenuOpen && (
              <div
                role="menu"
                aria-label="Show or hide table columns"
                className="absolute right-0 top-full mt-2 w-72 bg-md-surface-lowest border border-md-outline-variant rounded-2xl shadow-lg z-40 overflow-hidden"
              >
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-md-outline-variant/60 bg-md-surface-low">
                  <div>
                    <div className="text-xs font-semibold text-md-on-surface">Columns</div>
                    <div className="text-[11px] text-md-on-surface-variant font-mono tabular-nums">
                      {visibleColumns.length} of {DEFAULT_COLUMN_ORDER.length} visible
                    </div>
                  </div>
                  {hiddenColumns.length > 0 && (
                    <button
                      type="button"
                      onClick={handleShowAllColumns}
                      className="text-[11px] font-semibold text-md-primary hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Show all
                    </button>
                  )}
                </div>

                <div className="max-h-72 overflow-y-auto py-1">
                  {orderedColumns.map((col) => {
                    const isHidden = hiddenColumnSet.has(col.key);
                    const isLastVisible = !isHidden && visibleColumns.length <= 1;
                    const hasActiveFilter = Boolean(columnRules[col.key]);

                    return (
                      <label
                        key={col.key}
                        title={
                          isLastVisible
                            ? 'At least one column must stay visible'
                            : isHidden
                              ? `Show ${col.label}`
                              : `Hide ${col.label}`
                        }
                        className={`flex items-center justify-between gap-2 px-3.5 py-1.5 text-xs transition-colors ${
                          isLastVisible
                            ? 'opacity-55 cursor-not-allowed'
                            : 'hover:bg-md-surface-container/70 cursor-pointer'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={!isHidden}
                            disabled={isLastVisible}
                            onChange={() => handleToggleColumnVisibility(col.key)}
                            className="w-3.5 h-3.5 rounded accent-md-primary cursor-pointer disabled:cursor-not-allowed shrink-0"
                          />
                          <span
                            className={`truncate ${
                              isHidden ? 'text-md-on-surface-variant' : 'text-md-on-surface font-medium'
                            }`}
                          >
                            {col.label}
                          </span>
                        </span>
                        {hasActiveFilter && (
                          <span
                            title={`Active filter on ${col.label}`}
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-md-primary shrink-0"
                          >
                            <Filter className="w-3 h-3" />
                            Filtered
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-t border-md-outline-variant/60 bg-md-surface-low text-[11px] text-md-on-surface-variant">
                  <span className="leading-tight">
                    {!canPersistPreferences
                      ? 'Preview only — changes aren’t saved while viewing as another user.'
                      : prefsSyncStatus === 'saving'
                        ? 'Saving to your account…'
                        : prefsSyncStatus === 'error'
                          ? 'Saved locally (cloud sync unavailable)'
                          : prefsSyncStatus === 'saved'
                            ? 'Saved to your account'
                            : 'Saves automatically per user'}
                  </span>
                  {isCustomColumnLayout && (
                    <button
                      type="button"
                      onClick={handleResetColumns}
                      className="font-semibold text-md-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          {isCustomColumnLayout && (
            <button
              type="button"
              onClick={handleResetColumns}
              title="Reset column visibility, order, and widths to default"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-md-on-surface bg-md-surface-container hover:bg-md-surface-high rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset columns
            </button>
          )}
          {hasAnyFilter && (
            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-md-on-surface bg-md-surface-container hover:bg-md-surface-high rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear all filters
            </button>
          )}
          {onCreateChart && (
            <button
              type="button"
              disabled={sorted.length === 0}
              onClick={() =>
                onCreateChart(
                  sorted,
                  hasAnyFilter
                    ? `Ticket Explorer (Filtered: ${sorted.length} tickets)`
                    : `Ticket Explorer (All ${sorted.length} tickets)`
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-md-primary text-md-on-primary hover:brightness-110 rounded-full transition-all whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Create Chart
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-md-on-surface border border-md-outline-variant hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
        </div>
      </div>

      {/* Quick Search + Period Bar + Drilldown Context */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-3.5 h-3.5 text-md-outline absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => {
              onChangeFilters({...filters, search: e.target.value});
              setPage(1);
            }}
            placeholder="Quick search across all columns..."
            aria-label="Search tickets"
            className="w-full pl-9 pr-3.5 py-2 text-xs bg-md-surface-low border border-md-outline-variant rounded-full text-md-on-surface placeholder:text-md-outline focus-visible:outline-2 focus-visible:outline-md-primary"
          />
        </div>

        <select
          value={filters.periodKey}
          onChange={(e) => {
            onChangeFilters({...filters, periodKey: e.target.value});
            setPage(1);
          }}
          aria-label="Filter by period"
          className="text-xs bg-md-surface-low border border-md-outline-variant rounded-full px-3 py-2 text-md-on-surface"
        >
          <option value="All">All {effectiveGranularity}s</option>
          {uniquePeriods.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-pressed={Boolean(filters.overdueOnly)}
          onClick={() => {
            onChangeFilters({...filters, overdueOnly: !filters.overdueOnly});
            setPage(1);
          }}
          title="Filter to open tickets in Overdue state"
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            filters.overdueOnly
              ? 'bg-md-error text-md-on-error border-transparent shadow-xs'
              : 'bg-md-surface-low text-md-on-surface border-md-outline-variant hover:bg-md-surface-container'
          }`}
        >
          <AlertTriangle
            className={`w-3.5 h-3.5 ${filters.overdueOnly ? 'text-md-on-error' : 'text-md-error'}`}
          />
          <span>Overdue</span>
          <span
            className={`font-mono tabular-nums px-1.5 py-0.5 rounded-full text-[11px] leading-none ${
              filters.overdueOnly
                ? 'bg-black/20 text-md-on-error'
                : 'bg-md-error-container text-md-on-error-container'
            }`}
          >
            {overdueCount}
          </span>
        </button>

        <span className="text-xs text-md-on-surface-variant ml-auto">
          Click title to sort · Drag to reorder · Drag edge to resize · Click{' '}
          <Filter className="w-3 h-3 inline -mt-0.5" /> to filter
        </span>
      </div>

      {activeDrilldownSummary.length > 0 && (
        <div className="text-xs text-md-on-surface-variant flex flex-wrap items-center justify-between gap-3 py-2 px-3.5 bg-md-surface-container/60 border border-md-outline-variant/60 rounded-xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-md-on-surface">Active drill-down:</span>
            <span>{activeDrilldownSummary.join(' · ')}</span>
          </div>
          {onBack && backLabel && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-xs font-semibold text-md-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to {backLabel}
            </button>
          )}
        </div>
      )}

      {/* Excel-style Sortable, Filterable, Resizable & Reorderable Data Grid */}
      <div
        className={`overflow-x-auto border-t border-md-outline-variant/60 min-h-[380px] ${
          resizingCol ? 'select-none cursor-col-resize' : ''
        }`}
      >
        <table
          className="table-fixed text-xs text-left border-collapse"
          style={{width: `${totalTableWidth}px`, minWidth: '100%'}}
        >
          <colgroup>
            {visibleColumns.map((col) => (
              <col
                key={col.key}
                style={{width: `${columnWidths[col.key] ?? col.defaultWidth}px`}}
              />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-md-outline-variant/60 bg-md-surface-low text-md-on-surface-variant">
              {visibleColumns.map((col, idx) => {
                const isSorted = sortColumn === col.key;
                const hasRule = Boolean(columnRules[col.key]);
                const isOpen = openFilterCol === col.key;
                const alignRightPopover = idx >= Math.max(0, visibleColumns.length - 4);
                const isDragging = draggingCol === col.key;
                const isDropBefore =
                  dropTarget?.key === col.key && dropTarget.position === 'before';
                const isDropAfter =
                  dropTarget?.key === col.key && dropTarget.position === 'after';
                const isResizing = resizingCol === col.key;

                return (
                  <th
                    key={col.key}
                    draggable={!resizingCol && openFilterCol === null}
                    onDragStart={(e) => handleColumnDragStart(e, col.key)}
                    onDragOver={(e) => handleColumnDragOver(e, col.key)}
                    onDrop={(e) => handleColumnDrop(e, col.key)}
                    onDragEnd={handleColumnDragEnd}
                    onKeyDown={(e) => {
                      if (openFilterCol !== null) return;
                      if (e.altKey && e.key === 'ArrowLeft') {
                        e.preventDefault();
                        handleMoveColumnByKeyboard(col.key, -1);
                      } else if (e.altKey && e.key === 'ArrowRight') {
                        e.preventDefault();
                        handleMoveColumnByKeyboard(col.key, 1);
                      }
                    }}
                    className={`group/col relative py-2.5 pl-2 pr-3 font-medium whitespace-nowrap select-none transition-colors ${
                      col.alignRight ? 'text-right' : 'text-left'
                    } ${isDragging ? 'opacity-45 bg-md-surface-container' : ''} ${
                      !resizingCol && openFilterCol === null
                        ? 'cursor-grab active:cursor-grabbing'
                        : ''
                    }`}
                    title="Drag to reorder column (or press Alt + Left/Right arrow)"
                  >
                    {isDropBefore && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-md-primary z-30"
                      />
                    )}
                    {isDropAfter && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 right-0 w-0.5 bg-md-primary z-30"
                      />
                    )}

                    <div
                      className={`flex items-center gap-1 min-w-0 ${
                        col.alignRight ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!col.alignRight && (
                        <GripVertical
                          aria-hidden="true"
                          className="w-3 h-3 shrink-0 text-md-outline/40 group-hover/col:text-md-outline transition-colors"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => toggleSortColumn(col.key)}
                        className={`inline-flex items-center gap-1 min-w-0 hover:text-md-on-surface cursor-pointer ${
                          isSorted ? 'text-md-on-surface font-semibold' : ''
                        }`}
                        title={`Sort by ${col.label}`}
                      >
                        <span className="truncate">{col.label}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 shrink-0 text-md-primary" />
                          ) : (
                            <ArrowDown className="w-3 h-3 shrink-0 text-md-primary" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 shrink-0 text-md-outline/60" />
                        )}
                      </button>

                      {!(col.key === 'group' && !canSwitchDepartments) && (
                        <button
                          type="button"
                          onClick={() => setOpenFilterCol(isOpen ? null : col.key)}
                          aria-label={`Filter ${col.label} column`}
                          title={`Filter ${col.label}`}
                          className={`p-0.5 shrink-0 rounded-full transition-colors cursor-pointer ${
                            hasRule
                              ? 'bg-md-primary text-md-on-primary hover:brightness-110'
                              : isOpen
                                ? 'bg-md-secondary-container text-md-on-secondary-container'
                                : 'text-md-outline hover:bg-md-surface-container hover:text-md-on-surface'
                          }`}
                        >
                          {hasRule ? (
                            <Filter className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {col.alignRight && (
                        <GripVertical
                          aria-hidden="true"
                          className="w-3 h-3 shrink-0 text-md-outline/40 group-hover/col:text-md-outline transition-colors"
                        />
                      )}
                    </div>

                    {isOpen && (
                      <div
                        onDragStart={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                      >
                        <ColumnFilterPopover
                          columnLabel={col.label}
                          dataType={col.dataType}
                          distinctValues={getDistinctValuesForColumn(col.key)}
                          currentRule={columnRules[col.key]}
                          sortDir={isSorted ? sortDir : null}
                          alignRight={alignRightPopover}
                          onSort={(dir) => {
                            setSortColumn(col.key);
                            setSortDir(dir);
                            setPage(1);
                          }}
                          onApply={(rule) => applyColumnRule(col.key, rule)}
                          onClose={() => setOpenFilterCol(null)}
                        />
                      </div>
                    )}

                    {/* Column Resize Handle */}
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Resize ${col.label} column`}
                      title={`Drag to resize ${col.label} · Double-click to reset width`}
                      onPointerDown={(e) => handleResizeStart(e, col.key)}
                      onPointerMove={handleResizeMove}
                      onPointerUp={handleResizeEnd}
                      onPointerCancel={handleResizeEnd}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => handleResizeDoubleClick(e, col.key)}
                      onDragStart={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      className={`absolute inset-y-0 ${
                        idx === visibleColumns.length - 1 ? 'right-0 w-2.5' : '-right-1.5 w-3'
                      } z-20 cursor-col-resize touch-none flex items-center justify-center group/resize`}
                    >
                      <span
                        className={`block h-full transition-colors ${
                          isResizing
                            ? 'w-0.5 bg-md-primary'
                            : 'w-px bg-md-outline-variant/60 group-hover/resize:w-0.5 group-hover/resize:bg-md-primary/75'
                        }`}
                      />
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-md-outline-variant/40">
            {pageRows.length > 0 ? (
              pageRows.map((t) => {
                const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                const overdue = isTicketOverdue(t);
                const overdueDays =
                  overdue && t.dueBy
                    ? Math.max(
                        0,
                        Math.floor((Date.now() - new Date(t.dueBy).getTime()) / 86400_000)
                      )
                    : 0;

                const renderCell = (col: ColumnDef) => {
                  switch (col.key) {
                    case 'id':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 font-mono tabular-nums whitespace-nowrap overflow-hidden text-ellipsis"
                        >
                          {ticketUrl ? (
                            <a
                              href={ticketUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title={`Open ticket #${t.id} in Freshservice`}
                              aria-label={`Open Freshservice ticket #${t.id} in new tab`}
                              className="inline-flex items-center gap-1 max-w-full text-md-primary hover:underline font-medium"
                            >
                              <span className="truncate">#{t.id}</span>
                              <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-md-on-surface-variant">#{t.id}</span>
                          )}
                        </td>
                      );
                    case 'subject':
                      return (
                        <td key={col.key} className="py-2.5 px-2.5 overflow-hidden">
                          <div className="font-medium text-md-on-surface truncate" title={t.subject}>
                            {t.subject}
                          </div>
                        </td>
                      );
                    case 'agent':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-md-on-surface whitespace-nowrap overflow-hidden text-ellipsis"
                          title={t.agent}
                        >
                          {t.agent}
                        </td>
                      );
                    case 'type':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-md-on-surface-variant whitespace-nowrap overflow-hidden text-ellipsis"
                          title={t.type}
                        >
                          {t.type}
                        </td>
                      );
                    case 'priority':
                      return (
                        <td
                          key={col.key}
                          className={`py-2.5 px-2.5 font-medium whitespace-nowrap overflow-hidden text-ellipsis ${
                            t.priority === 'Urgent'
                              ? 'text-md-error'
                              : t.priority === 'High'
                                ? 'text-md-warning'
                                : 'text-md-on-surface-variant'
                          }`}
                        >
                          {t.priority}
                        </td>
                      );
                    case 'status':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-md-on-surface-variant whitespace-nowrap overflow-hidden text-ellipsis"
                          title={t.status}
                        >
                          {t.status}
                        </td>
                      );
                    case 'state':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 whitespace-nowrap overflow-hidden text-ellipsis"
                          title={t.state || t.status}
                        >
                          <span
                            className={
                              (t.state || t.status).toLowerCase().includes('overdue')
                                ? 'inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-md-error-container text-md-on-error-container max-w-full truncate align-middle'
                                : 'text-md-on-surface-variant'
                            }
                          >
                            {t.state || t.status}
                          </span>
                        </td>
                      );
                    case 'group':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-md-on-surface-variant whitespace-nowrap overflow-hidden text-ellipsis"
                          title={t.group}
                        >
                          {t.group}
                        </td>
                      );
                    case 'source':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-md-on-surface-variant whitespace-nowrap overflow-hidden text-ellipsis"
                          title={t.source}
                        >
                          {t.source}
                        </td>
                      );
                    case 'requester':
                      return (
                        <td key={col.key} className="py-2.5 px-2.5 whitespace-nowrap overflow-hidden">
                          <div className="font-medium text-md-on-surface truncate" title={t.requester}>
                            {t.requester}
                          </div>
                          {t.requesterEmail && (
                            <div
                              className="text-[11px] text-md-on-surface-variant truncate"
                              title={t.requesterEmail}
                            >
                              {t.requesterEmail}
                            </div>
                          )}
                        </td>
                      );
                    case 'createdAt':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-md-on-surface-variant whitespace-nowrap overflow-hidden text-ellipsis"
                        >
                          {t.createdAt.slice(0, 10)}
                        </td>
                      );
                    case 'dueBy':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap overflow-hidden text-ellipsis"
                        >
                          <span
                            className={
                              overdue ? 'text-md-error font-semibold' : 'text-md-on-surface-variant'
                            }
                          >
                            {t.dueBy ? t.dueBy.slice(0, 10) : '—'}
                          </span>
                          {overdue && (
                            <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] font-sans font-semibold rounded bg-md-error-container text-md-on-error-container">
                              {overdueDays > 0 ? `${overdueDays}d overdue` : 'Overdue'}
                            </span>
                          )}
                        </td>
                      );
                    case 'firstResponseHours':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-md-on-surface-variant whitespace-nowrap overflow-hidden text-ellipsis"
                        >
                          {t.firstResponseHours !== null ? formatHours(t.firstResponseHours) : '—'}
                        </td>
                      );
                    case 'resolutionHours':
                      return (
                        <td
                          key={col.key}
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-md-on-surface whitespace-nowrap overflow-hidden text-ellipsis"
                        >
                          {t.resolutionHours !== null ? formatHours(t.resolutionHours) : '—'}
                        </td>
                      );
                    case 'sla':
                      return (
                        <td
                          key={col.key}
                          className={`py-2.5 px-2.5 text-right font-medium whitespace-nowrap overflow-hidden text-ellipsis ${
                            t.slaBreached ? 'text-md-error' : 'text-md-tertiary'
                          }`}
                        >
                          {t.slaBreached ? 'Breached' : 'Met'}
                        </td>
                      );
                  }
                };

                return (
                  <tr
                    key={t.id}
                    onClick={() => onInspectTicket(t)}
                    className="hover:bg-md-surface-low cursor-pointer transition-colors"
                  >
                    {visibleColumns.map(renderCell)}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={visibleColumns.length}
                  className="py-14 text-center text-md-on-surface-variant"
                >
                  No tickets match the active column filters. Try clearing one or more filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 border-t border-md-outline-variant/50 text-xs text-md-on-surface-variant">
          <span className="font-mono tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 border border-md-outline-variant rounded-full hover:bg-md-surface-container disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3.5 py-1.5 border border-md-outline-variant rounded-full hover:bg-md-surface-container disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
