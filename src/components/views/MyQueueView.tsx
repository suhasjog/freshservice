import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Filter,
  Inbox,
  RotateCcw,
  Search,
  User,
  UserMinus,
  X,
} from 'lucide-react';
import type {TicketPriority, TicketRecord} from '../../types/ticket';
import type {EffectiveUserAccess} from '../../utils/accessControl';
import {normalizeEmail} from '../../utils/accessControl';
import {exportTicketsToCsv} from '../../utils/csvParser';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';
import {
  compareTicketStatuses,
  isTicketActiveStatus,
  isTicketClosedStatus,
} from '../../utils/ticketStatus';
import {extractTicketLocation} from '../../utils/ticketLocation';
import {
  ExcelMultiSelectFilter,
  type MultiSelectOption,
} from '../ui/ExcelMultiSelectFilter';
import {
  type ColumnDataType,
  ColumnFilterPopover,
  type ColumnFilterRule,
} from './ColumnFilterPopover';
import {isTicketOverdue} from './TicketExplorerView';
import {
  classifyQueueTicket,
  formatDueSummary,
  formatRelativeAge,
  getAvailableQueueAgents,
  type MyQueueSegment,
  type MyQueueStatusScope,
  resolveMatchedAgentIdentity,
} from '../../utils/myQueue';

const AGENT_OVERRIDE_STORAGE_PREFIX = 'freshops_my_queue_agent_v1:';
const PAGE_SIZE = 25;

type QueueColumnKey =
  | 'bucket'
  | 'id'
  | 'subject'
  | 'status'
  | 'priority'
  | 'category'
  | 'type'
  | 'group'
  | 'source'
  | 'requester'
  | 'createdAt'
  | 'dueBy'
  | 'agent';

interface QueueColumnDef {
  key: QueueColumnKey;
  label: string;
  dataType: ColumnDataType;
  minWidthClass?: string;
}

const QUEUE_COLUMNS: readonly QueueColumnDef[] = [
  {key: 'bucket', label: 'Queue', dataType: 'text'},
  {key: 'id', label: 'Ticket #', dataType: 'number'},
  {key: 'subject', label: 'Subject', dataType: 'text', minWidthClass: 'min-w-[240px]'},
  {key: 'status', label: 'Status', dataType: 'text'},
  {key: 'priority', label: 'Priority', dataType: 'text'},
  {key: 'category', label: 'Category', dataType: 'text'},
  {key: 'type', label: 'Type', dataType: 'text'},
  {key: 'group', label: 'Department', dataType: 'text'},
  {key: 'source', label: 'Source', dataType: 'text'},
  {key: 'requester', label: 'Requester', dataType: 'text'},
  {key: 'createdAt', label: 'Created', dataType: 'date'},
  {key: 'dueBy', label: 'Due / SLA', dataType: 'date'},
  {key: 'agent', label: 'Agent', dataType: 'text'},
];

const PRIORITY_RANK: Record<TicketPriority, number> = {
  Urgent: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

const PRIORITY_STYLE: Record<string, string> = {
  Urgent: 'text-md-error font-semibold',
  High: 'text-amber-700 dark:text-amber-300 font-semibold',
  Medium: 'text-md-on-surface font-medium',
  Low: 'text-md-on-surface-variant',
};

interface QueueEntry {
  ticket: TicketRecord;
  bucket: 'mine' | 'unassigned';
}

function getStorageKey(email: string): string {
  return `${AGENT_OVERRIDE_STORAGE_PREFIX}${normalizeEmail(email)}`;
}

function loadAgentOverride(email: string): string {
  if (!email) return '';
  try {
    return window.localStorage.getItem(getStorageKey(email)) || '';
  } catch {
    return '';
  }
}

function saveAgentOverride(email: string, agentName: string): void {
  if (!email) return;
  try {
    const key = getStorageKey(email);
    if (!agentName) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, agentName);
    }
  } catch {
    // Ignore storage errors
  }
}

function getEntryDisplayValue(entry: QueueEntry, key: QueueColumnKey): string {
  const t = entry.ticket;
  switch (key) {
    case 'bucket':
      return entry.bucket === 'mine' ? 'Mine' : 'Unassigned';
    case 'id':
      return `#${t.id}`;
    case 'subject':
      return t.subject;
    case 'status':
      return t.status;
    case 'priority':
      return t.priority;
    case 'category':
      return t.category || 'Uncategorized';
    case 'type':
      return t.type;
    case 'group':
      return t.group;
    case 'source':
      return t.source;
    case 'requester':
      return t.requester || 'Unknown';
    case 'createdAt':
      return t.createdAt ? t.createdAt.slice(0, 10) : '';
    case 'dueBy':
      return t.dueBy ? t.dueBy.slice(0, 10) : '';
    case 'agent':
      return entry.bucket === 'unassigned' ? 'Unassigned' : t.agent;
  }
}

function matchesQueueColumnRule(
  entry: QueueEntry,
  key: QueueColumnKey,
  rule: ColumnFilterRule
): boolean {
  const t = entry.ticket;
  const display = getEntryDisplayValue(entry, key);

  if (rule.selectedValues && !rule.selectedValues.includes(display)) {
    return false;
  }

  if (rule.textContains) {
    const searchable =
      key === 'requester' && t.requesterEmail
        ? `${display} ${t.requesterEmail}`
        : key === 'status' && t.state
          ? `${display} ${t.state}`
          : key === 'subject' && t.station
            ? `${display} ${t.station} ${t.battalion || ''}`
            : display;
    if (!searchable.toLowerCase().includes(rule.textContains.toLowerCase())) {
      return false;
    }
  }

  if (key === 'id' && (rule.minNumber !== undefined || rule.maxNumber !== undefined)) {
    if (rule.minNumber !== undefined && t.id < Number(rule.minNumber)) return false;
    if (rule.maxNumber !== undefined && t.id > Number(rule.maxNumber)) return false;
  }

  if ((key === 'createdAt' || key === 'dueBy') && (rule.dateFrom || rule.dateTo)) {
    const dateStr = key === 'dueBy' ? (t.dueBy ? t.dueBy.slice(0, 10) : '') : (t.createdAt ? t.createdAt.slice(0, 10) : '');
    if (!dateStr) return false;
    if (rule.dateFrom && dateStr < rule.dateFrom) return false;
    if (rule.dateTo && dateStr > rule.dateTo) return false;
  }

  return true;
}

function compareEntries(a: QueueEntry, b: QueueEntry, col: QueueColumnKey): number {
  const ta = a.ticket;
  const tb = b.ticket;
  switch (col) {
    case 'bucket':
      return a.bucket.localeCompare(b.bucket);
    case 'id':
      return ta.id - tb.id;
    case 'priority':
      return (PRIORITY_RANK[ta.priority] ?? 99) - (PRIORITY_RANK[tb.priority] ?? 99);
    case 'status':
      return compareTicketStatuses(ta.status, tb.status);
    case 'createdAt': {
      const va = ta.createdAt ? new Date(ta.createdAt).getTime() : 0;
      const vb = tb.createdAt ? new Date(tb.createdAt).getTime() : 0;
      return va - vb;
    }
    case 'dueBy': {
      const da = ta.dueBy ? new Date(ta.dueBy).getTime() : Number.POSITIVE_INFINITY;
      const db = tb.dueBy ? new Date(tb.dueBy).getTime() : Number.POSITIVE_INFINITY;
      const va = Number.isFinite(da) ? da : Number.POSITIVE_INFINITY;
      const vb = Number.isFinite(db) ? db : Number.POSITIVE_INFINITY;
      return va - vb;
    }
    default:
      return getEntryDisplayValue(a, col).localeCompare(getEntryDisplayValue(b, col));
  }
}

function buildMultiSelectOptions(
  entries: readonly QueueEntry[],
  getter: (e: QueueEntry) => string,
  sorter?: (a: MultiSelectOption, b: MultiSelectOption) => number
): MultiSelectOption[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const val = getter(e);
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }
  const opts = Array.from(counts.entries()).map(([value, count]) => ({value, count}));
  opts.sort(sorter ?? ((a, b) => b.count - a.count || a.value.localeCompare(b.value)));
  return opts;
}

function describeColumnRule(rule: ColumnFilterRule): string {
  const parts: string[] = [];
  if (rule.selectedValues) {
    parts.push(`${rule.selectedValues.length} selected`);
  }
  if (rule.textContains) {
    parts.push(`"${rule.textContains}"`);
  }
  if (rule.minNumber !== undefined || rule.maxNumber !== undefined) {
    parts.push(`${rule.minNumber ?? 'any'}–${rule.maxNumber ?? 'any'}`);
  }
  if (rule.dateFrom || rule.dateTo) {
    parts.push(`${rule.dateFrom ?? '…'} → ${rule.dateTo ?? '…'}`);
  }
  return parts.join(', ');
}

interface MyQueueViewProps {
  tickets: TicketRecord[];
  access: EffectiveUserAccess;
  availableDepartments: string[];
  canSwitchDepartments: boolean;
  freshserviceDomain?: string | null;
  canPersistPreferences?: boolean;
  onInspectTicket: (ticket: TicketRecord) => void;
}

export const MyQueueView: React.FC<MyQueueViewProps> = ({
  tickets,
  access,
  availableDepartments,
  canSwitchDepartments,
  freshserviceDomain,
  canPersistPreferences = true,
  onInspectTicket,
}) => {
  const [segment, setSegment] = useState<MyQueueSegment>('all');
  const [statusScope, setStatusScope] = useState<MyQueueStatusScope>('active');
  const [search, setSearch] = useState<string>('');
  const [attentionOnly, setAttentionOnly] = useState<boolean>(false);

  // Excel-style multi-select filters (null = all selected / inactive)
  const [departmentFilters, setDepartmentFilters] = useState<string[] | null>(null);
  const [statusFilters, setStatusFilters] = useState<string[] | null>(null);
  const [priorityFilters, setPriorityFilters] = useState<string[] | null>(null);
  const [categoryFilters, setCategoryFilters] = useState<string[] | null>(null);
  const [typeFilters, setTypeFilters] = useState<string[] | null>(null);
  const [sourceFilters, setSourceFilters] = useState<string[] | null>(null);

  // Per-column sort & Excel-style ColumnFilterPopover rules (matching TicketExplorerView)
  const [sortColumn, setSortColumn] = useState<QueueColumnKey>('dueBy');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [columnRules, setColumnRules] = useState<Partial<Record<QueueColumnKey, ColumnFilterRule>>>({});
  const [openFilterCol, setOpenFilterCol] = useState<QueueColumnKey | null>(null);

  const [page, setPage] = useState<number>(1);
  const [nowMs] = useState<number>(() => Date.now());
  const [manualAgentOverride, setManualAgentOverride] = useState<string>(() =>
    loadAgentOverride(access.email)
  );

  // Sync manual agent override when switching/impersonating user accounts
  useEffect(() => {
    setManualAgentOverride(loadAgentOverride(access.email));
  }, [access.email]);

  // Clear department multi-select if user scope narrows
  useEffect(() => {
    if (!canSwitchDepartments) {
      setDepartmentFilters(null);
      return;
    }
    setDepartmentFilters((prev) => {
      if (!prev) return null;
      const allowedSet = new Set(availableDepartments.map((d) => d.toLowerCase()));
      const pruned = prev.filter((d) => allowedSet.has(d.toLowerCase()));
      return pruned.length === 0 ? null : pruned;
    });
  }, [canSwitchDepartments, availableDepartments]);

  const availableAgents = useMemo(() => getAvailableQueueAgents(tickets), [tickets]);

  const effectiveOverride = useMemo(() => {
    if (!manualAgentOverride) return '';
    return availableAgents.some((a) => a.toLowerCase() === manualAgentOverride.toLowerCase())
      ? manualAgentOverride
      : '';
  }, [manualAgentOverride, availableAgents]);

  const agentIdentity = useMemo(
    () =>
      resolveMatchedAgentIdentity(
        tickets,
        access.email,
        access.displayName,
        effectiveOverride || null
      ),
    [tickets, access.email, access.displayName, effectiveOverride]
  );

  const handleChangeAgentOverride = (next: string) => {
    setManualAgentOverride(next);
    if (canPersistPreferences) {
      saveAgentOverride(access.email, next);
    }
    setPage(1);
  };

  // All tickets matching the selected status scope, partitioned into mine / unassigned
  const queueEntries = useMemo<QueueEntry[]>(() => {
    const out: QueueEntry[] = [];
    for (const t of tickets) {
      const bucket = classifyQueueTicket(t, access.email, agentIdentity, statusScope);
      if (bucket === 'mine' || bucket === 'unassigned') {
        out.push({ticket: t, bucket});
      }
    }
    return out;
  }, [tickets, access.email, agentIdentity, statusScope]);

  // Facet options for the Excel-style multi-select filter bar
  const facetOptions = useMemo(() => {
    return {
      group: buildMultiSelectOptions(queueEntries, (e) => e.ticket.group, (a, b) =>
        a.value.localeCompare(b.value)
      ),
      status: buildMultiSelectOptions(queueEntries, (e) => e.ticket.status, (a, b) =>
        compareTicketStatuses(a.value, b.value)
      ),
      priority: buildMultiSelectOptions(queueEntries, (e) => e.ticket.priority, (a, b) => {
        const ra = PRIORITY_RANK[a.value as TicketPriority] ?? 99;
        const rb = PRIORITY_RANK[b.value as TicketPriority] ?? 99;
        return ra - rb || a.value.localeCompare(b.value);
      }),
      category: buildMultiSelectOptions(
        queueEntries,
        (e) => e.ticket.category || 'Uncategorized'
      ),
      type: buildMultiSelectOptions(queueEntries, (e) => e.ticket.type),
      source: buildMultiSelectOptions(queueEntries, (e) => e.ticket.source),
    };
  }, [queueEntries]);

  // Base filtered (everything except per-column rules, used for KPI counts & distinct popover values)
  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queueEntries.filter((entry) => {
      const t = entry.ticket;
      if (segment !== 'all' && entry.bucket !== segment) return false;
      if (
        canSwitchDepartments &&
        departmentFilters &&
        !departmentFilters.includes(t.group)
      ) {
        return false;
      }
      if (statusFilters && !statusFilters.includes(t.status)) return false;
      if (priorityFilters && !priorityFilters.includes(t.priority)) return false;
      if (
        categoryFilters &&
        !categoryFilters.includes(t.category || 'Uncategorized')
      ) {
        return false;
      }
      if (typeFilters && !typeFilters.includes(t.type)) return false;
      if (sourceFilters && !sourceFilters.includes(t.source)) return false;
      if (
        attentionOnly &&
        !(
          (isTicketActiveStatus(t.status) && t.priority === 'Urgent') ||
          isTicketOverdue(t, nowMs) ||
          (isTicketActiveStatus(t.status) && t.slaBreached)
        )
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          `#${t.id}`,
          String(t.id),
          t.subject,
          t.description || '',
          t.category,
          t.type,
          t.group,
          t.source,
          t.requester,
          t.requesterEmail || '',
          t.agent,
          t.status,
          t.state || '',
          t.station || '',
          t.battalion || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    queueEntries,
    segment,
    canSwitchDepartments,
    departmentFilters,
    statusFilters,
    priorityFilters,
    categoryFilters,
    typeFilters,
    sourceFilters,
    attentionOnly,
    search,
    nowMs,
  ]);

  const filteredEntries = useMemo(() => {
    const activeRuleEntries = Object.entries(columnRules).filter(
      (item): item is [QueueColumnKey, ColumnFilterRule] => Boolean(item[1])
    );
    if (activeRuleEntries.length === 0) return baseFiltered;
    return baseFiltered.filter((entry) =>
      activeRuleEntries.every(([key, rule]) => matchesQueueColumnRule(entry, key, rule))
    );
  }, [baseFiltered, columnRules]);

  const sortedEntries = useMemo(() => {
    const copy = [...filteredEntries];
    copy.sort((a, b) => {
      const cmp = compareEntries(a, b, sortColumn);
      if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp;
      return b.ticket.id - a.ticket.id;
    });
    return copy;
  }, [filteredEntries, sortColumn, sortDir]);

  // KPI strip reflects the current status scope (Mine + Unassigned overview)
  const kpis = useMemo(() => {
    let mine = 0;
    let unassigned = 0;
    let attention = 0;
    for (const {ticket: t, bucket} of queueEntries) {
      if (bucket === 'mine') mine += 1;
      else unassigned += 1;
      const isUrgentActive = isTicketActiveStatus(t.status) && t.priority === 'Urgent';
      if (
        isUrgentActive ||
        isTicketOverdue(t, nowMs) ||
        (isTicketActiveStatus(t.status) && t.slaBreached)
      ) {
        attention += 1;
      }
    }
    return {total: queueEntries.length, mine, unassigned, attention};
  }, [queueEntries, nowMs]);

  useEffect(() => {
    setPage(1);
  }, [
    segment,
    statusScope,
    departmentFilters,
    statusFilters,
    priorityFilters,
    categoryFilters,
    typeFilters,
    sourceFilters,
    attentionOnly,
    search,
    columnRules,
    sortColumn,
    sortDir,
  ]);

  const getDistinctValuesForColumn = (
    colKey: QueueColumnKey
  ): Array<{value: string; count: number}> => {
    const otherRules = Object.entries(columnRules).filter(
      (item): item is [QueueColumnKey, ColumnFilterRule] =>
        item[0] !== colKey && Boolean(item[1])
    );
    const pool =
      otherRules.length === 0
        ? baseFiltered
        : baseFiltered.filter((entry) =>
            otherRules.every(([k, rule]) => matchesQueueColumnRule(entry, k, rule))
          );

    const counts = new Map<string, number>();
    for (const entry of pool) {
      const val = getEntryDisplayValue(entry, colKey);
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    const list = Array.from(counts.entries()).map(([value, count]) => ({value, count}));
    if (colKey === 'id') {
      list.sort((a, b) => Number(b.value.slice(1)) - Number(a.value.slice(1)));
    } else if (colKey === 'createdAt' || colKey === 'dueBy') {
      list.sort((a, b) => b.value.localeCompare(a.value));
    } else if (colKey === 'priority') {
      list.sort(
        (a, b) =>
          (PRIORITY_RANK[a.value as TicketPriority] ?? 99) -
          (PRIORITY_RANK[b.value as TicketPriority] ?? 99)
      );
    } else if (colKey === 'status') {
      list.sort((a, b) => compareTicketStatuses(a.value, b.value));
    } else {
      list.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
    }
    return list;
  };

  const toggleSortColumn = (colKey: QueueColumnKey) => {
    if (sortColumn === colKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(colKey);
      setSortDir(
        colKey === 'createdAt' || colKey === 'id' ? 'desc' : 'asc'
      );
    }
  };

  const applyColumnRule = (colKey: QueueColumnKey, rule: ColumnFilterRule | null) => {
    setColumnRules((prev) => {
      if (!rule) {
        const next = {...prev};
        delete next[colKey];
        return next;
      }
      return {...prev, [colKey]: rule};
    });
  };

  const activeColumnFilterEntries = Object.entries(columnRules).filter(
    (item): item is [QueueColumnKey, ColumnFilterRule] => Boolean(item[1])
  );

  const hasMultiSelectFilters = Boolean(
    departmentFilters ||
      statusFilters ||
      priorityFilters ||
      categoryFilters ||
      typeFilters ||
      sourceFilters
  );

  const hasActiveFilters =
    segment !== 'all' ||
    statusScope !== 'active' ||
    hasMultiSelectFilters ||
    activeColumnFilterEntries.length > 0 ||
    search.trim().length > 0 ||
    attentionOnly;

  const resetFilters = () => {
    setSegment('all');
    setStatusScope('active');
    setDepartmentFilters(null);
    setStatusFilters(null);
    setPriorityFilters(null);
    setCategoryFilters(null);
    setTypeFilters(null);
    setSourceFilters(null);
    setColumnRules({});
    setOpenFilterCol(null);
    setSearch('');
    setAttentionOnly(false);
    setSortColumn('dueBy');
    setSortDir('asc');
    setPage(1);
  };

  const handleExportCsv = () => {
    const csv = exportTicketsToCsv(sortedEntries.map((e) => e.ticket));
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-queue-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalPages = Math.max(1, Math.ceil(sortedEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageEntries = sortedEntries.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const scopeLabel = canSwitchDepartments
    ? departmentFilters && departmentFilters.length > 0
      ? departmentFilters.length === 1
        ? departmentFilters[0]
        : `${departmentFilters.length} departments`
      : access.allDepartments
        ? 'All departments'
        : `${access.departments.length} assigned departments`
    : availableDepartments[0] || access.departments[0] || 'Assigned department';

  const identitySubtitle =
    agentIdentity.mode === 'none'
      ? `No Freshservice agent automatically matched ${access.email}`
      : agentIdentity.mode === 'manual'
        ? `Matched as ${agentIdentity.label} (selected)`
        : `Matched as ${agentIdentity.label}`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface flex items-center gap-2">
            <Inbox className="w-5 h-5 text-md-primary shrink-0" />
            <span>My Queue</span>
          </h2>
          <p className="text-xs sm:text-sm text-md-on-surface-variant mt-0.5 tabular-nums">
            <span>{scopeLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>{identitySubtitle}</span>
            <span aria-hidden="true"> · </span>
            <span>
              {sortedEntries.length === queueEntries.length
                ? `${sortedEntries.length} tickets`
                : `${sortedEntries.length} of ${queueEntries.length} tickets`}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-md-on-surface-variant">
            <span className="whitespace-nowrap">My agent:</span>
            <select
              aria-label="Match my tickets to agent"
              value={effectiveOverride}
              onChange={(e) => handleChangeAgentOverride(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-md-surface-lowest text-md-on-surface border border-md-outline-variant/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-md-primary/40 max-w-[200px]"
            >
              <option value="">
                Auto (
                {agentIdentity.mode !== 'none' && agentIdentity.mode !== 'manual'
                  ? agentIdentity.label
                  : 'email/name'}
                )
              </option>
              {availableAgents.map((agentName) => (
                <option key={agentName} value={agentName}>
                  {agentName}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={sortedEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant/80 bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Inline guidance if no agent matched automatically */}
      {agentIdentity.mode === 'none' && availableAgents.length > 0 && (
        <div className="rounded-2xl border border-md-outline-variant/70 bg-md-surface-container px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-md-on-surface">
            We couldn&apos;t automatically match tickets assigned to{' '}
            <span className="font-semibold">{access.email}</span>. Choose your Freshservice agent
            name in <span className="font-semibold">My agent</span> to include your assigned
            tickets alongside unassigned tickets.
          </div>
          <select
            aria-label="Choose your Freshservice agent name"
            value=""
            onChange={(e) => {
              if (e.target.value) handleChangeAgentOverride(e.target.value);
            }}
            className="px-3 py-1.5 text-xs font-medium bg-md-surface-lowest text-md-on-surface border border-md-outline-variant rounded-lg focus:outline-none focus:ring-2 focus:ring-md-primary/40"
          >
            <option value="">Select your agent name…</option>
            {availableAgents.map((agentName) => (
              <option key={agentName} value={agentName}>
                {agentName}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setSegment('all');
            setAttentionOnly(false);
          }}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            segment === 'all' && !attentionOnly
              ? 'bg-md-secondary-container/70 border-md-primary/40'
              : 'bg-md-surface-lowest border-md-outline-variant/60 hover:bg-md-surface-container/60'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
            <span>Total Queue</span>
            <Inbox className="w-4 h-4 opacity-75" />
          </div>
          <div className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-md-on-surface">
            {kpis.total}
          </div>
          <div className="mt-0.5 text-[11px] text-md-on-surface-variant">
            {statusScope === 'active'
              ? 'Active my + unassigned'
              : statusScope === 'closed'
                ? 'Closed my + unassigned'
                : 'All statuses combined'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSegment('mine');
            setAttentionOnly(false);
          }}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            segment === 'mine' && !attentionOnly
              ? 'bg-md-secondary-container/70 border-md-primary/40'
              : 'bg-md-surface-lowest border-md-outline-variant/60 hover:bg-md-surface-container/60'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
            <span>My Tickets</span>
            <User className="w-4 h-4 opacity-75" />
          </div>
          <div className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-md-on-surface">
            {kpis.mine}
          </div>
          <div className="mt-0.5 text-[11px] text-md-on-surface-variant truncate">
            {agentIdentity.mode === 'none' ? 'Select agent to match' : agentIdentity.label}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSegment('unassigned');
            setAttentionOnly(false);
          }}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            segment === 'unassigned' && !attentionOnly
              ? 'bg-md-secondary-container/70 border-md-primary/40'
              : 'bg-md-surface-lowest border-md-outline-variant/60 hover:bg-md-surface-container/60'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
            <span>Unassigned</span>
            <UserMinus className="w-4 h-4 opacity-75" />
          </div>
          <div className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-md-on-surface">
            {kpis.unassigned}
          </div>
          <div className="mt-0.5 text-[11px] text-md-on-surface-variant">
            Ready to be picked up
          </div>
        </button>

        <button
          type="button"
          onClick={() => setAttentionOnly((prev) => !prev)}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            attentionOnly
              ? 'bg-md-error/10 border-md-error/40'
              : 'bg-md-surface-lowest border-md-outline-variant/60 hover:bg-md-surface-container/60'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
            <span>Urgent / Overdue</span>
            <AlertTriangle
              className={`w-4 h-4 ${kpis.attention > 0 ? 'text-md-error' : 'opacity-75'}`}
            />
          </div>
          <div
            className={`mt-1.5 text-2xl font-display font-semibold tabular-nums ${
              kpis.attention > 0 ? 'text-md-error' : 'text-md-on-surface'
            }`}
          >
            {kpis.attention}
          </div>
          <div className="mt-0.5 text-[11px] text-md-on-surface-variant">
            {attentionOnly ? 'Filter active · click to clear' : 'Urgent, overdue, or SLA breached'}
          </div>
        </button>
      </div>

      {/* Excel-style Filter Bar (matches other views) */}
      <div className="rounded-2xl border border-md-outline-variant/60 bg-md-surface-lowest p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Queue ownership filter"
            className="inline-flex items-center gap-1 p-1 bg-md-surface-container rounded-full"
          >
            {(
              [
                {id: 'all', label: `All (${kpis.total})`},
                {id: 'mine', label: `My tickets (${kpis.mine})`},
                {id: 'unassigned', label: `Unassigned (${kpis.unassigned})`},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSegment(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  segment === opt.id
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Ticket status scope"
              className="inline-flex items-center gap-1 p-1 bg-md-surface-container rounded-full"
            >
              {(
                [
                  {id: 'active', label: 'Active'},
                  {id: 'all', label: 'All statuses'},
                  {id: 'closed', label: 'Closed'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusScope(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                    statusScope === opt.id
                      ? 'bg-md-surface-lowest text-md-on-surface shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-md-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search #, subject, requester, category, station…"
              aria-label="Search queue tickets"
              className="w-full pl-8 pr-8 py-1.5 text-xs bg-md-surface-container/60 text-md-on-surface placeholder:text-md-on-surface-variant/70 border border-md-outline-variant/60 rounded-full focus:outline-none focus:ring-2 focus:ring-md-primary/40"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <ExcelMultiSelectFilter
            label="Department"
            allLabel={
              access.allDepartments
                ? 'All Departments'
                : canSwitchDepartments
                  ? `All Assigned (${availableDepartments.length})`
                  : `Department: ${availableDepartments[0] ?? 'Assigned'}`
            }
            pluralLabel="Departments"
            options={facetOptions.group}
            selectedValues={canSwitchDepartments ? departmentFilters : null}
            disabled={!canSwitchDepartments}
            lockedTitle="Scoped to your assigned department"
            onChange={(next) => {
              if (!canSwitchDepartments) return;
              setDepartmentFilters(next);
            }}
          />

          <ExcelMultiSelectFilter
            label="Status"
            allLabel="All Statuses"
            pluralLabel="Statuses"
            options={facetOptions.status}
            selectedValues={statusFilters}
            onChange={setStatusFilters}
          />

          <ExcelMultiSelectFilter
            label="Priority"
            allLabel="All Priorities"
            pluralLabel="Priorities"
            options={facetOptions.priority}
            selectedValues={priorityFilters}
            onChange={setPriorityFilters}
          />

          <ExcelMultiSelectFilter
            label="Category"
            allLabel="All Categories"
            pluralLabel="Categories"
            options={facetOptions.category}
            selectedValues={categoryFilters}
            onChange={setCategoryFilters}
            alignRight
          />

          <ExcelMultiSelectFilter
            label="Type"
            allLabel="All Types"
            pluralLabel="Types"
            options={facetOptions.type}
            selectedValues={typeFilters}
            onChange={setTypeFilters}
            alignRight
          />

          <ExcelMultiSelectFilter
            label="Source"
            allLabel="All Sources"
            pluralLabel="Sources"
            options={facetOptions.source}
            selectedValues={sourceFilters}
            onChange={setSourceFilters}
            alignRight
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-md-on-secondary-container bg-md-secondary-container hover:brightness-95 rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Active column filter & sort summary chips */}
        {activeColumnFilterEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-md-outline-variant/40 text-[11px]">
            <span className="text-md-on-surface-variant font-medium mr-1">Column filters:</span>
            {activeColumnFilterEntries.map(([colKey, rule]) => {
              const colDef = QUEUE_COLUMNS.find((c) => c.key === colKey);
              return (
                <button
                  key={colKey}
                  type="button"
                  onClick={() => applyColumnRule(colKey, null)}
                  title={`Clear ${colDef?.label ?? colKey} filter`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-md-primary/10 text-md-primary font-medium hover:bg-md-primary/20 transition-colors cursor-pointer"
                >
                  <span>
                    {colDef?.label ?? colKey}: {describeColumnRule(rule)}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setColumnRules({})}
              className="text-md-on-surface-variant hover:text-md-on-surface underline ml-1 cursor-pointer"
            >
              Clear column filters
            </button>
          </div>
        )}
      </div>

      {/* Queue Table with per-column Sort & ColumnFilterPopover */}
      <div className="rounded-2xl border border-md-outline-variant/60 bg-md-surface-lowest overflow-hidden">
        <div
          className={`overflow-x-auto ${openFilterCol ? 'min-h-[380px]' : ''}`}
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-md-outline-variant/60 bg-md-surface-container/50 text-md-on-surface-variant font-medium">
                {QUEUE_COLUMNS.map((col, idx) => {
                  const isSorted = sortColumn === col.key;
                  const hasRule = Boolean(columnRules[col.key]);
                  const isOpen = openFilterCol === col.key;
                  const alignRightPopover = idx >= Math.max(0, QUEUE_COLUMNS.length - 4);
                  const hideFilterButton = col.key === 'group' && !canSwitchDepartments;

                  return (
                    <th
                      key={col.key}
                      className={`relative py-2.5 px-2.5 font-medium whitespace-nowrap select-none ${
                        idx === 0 ? 'pl-4' : ''
                      } ${idx === QUEUE_COLUMNS.length - 1 ? 'pr-4' : ''} ${
                        col.minWidthClass ?? ''
                      }`}
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSortColumn(col.key)}
                          title={`Sort by ${col.label}`}
                          className={`inline-flex items-center gap-1 min-w-0 hover:text-md-on-surface cursor-pointer ${
                            isSorted ? 'text-md-on-surface font-semibold' : ''
                          }`}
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

                        {!hideFilterButton && (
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
                      </div>

                      {isOpen && (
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
                          }}
                          onApply={(rule) => {
                            applyColumnRule(col.key, rule);
                            setOpenFilterCol(null);
                          }}
                          onClose={() => setOpenFilterCol(null)}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-md-outline-variant/40">
              {pageEntries.length === 0 ? (
                <tr>
                  <td colSpan={QUEUE_COLUMNS.length} className="px-6 py-14 text-center">
                    <div className="space-y-2">
                      <Inbox className="w-8 h-8 mx-auto text-md-on-surface-variant/60" />
                      <div className="text-sm font-semibold text-md-on-surface">
                        No tickets match your current queue filters
                      </div>
                      <p className="text-xs text-md-on-surface-variant max-w-md mx-auto">
                        {statusScope === 'active'
                          ? 'Your active queue and unassigned list are clear for the selected filters. Switch to All statuses or reset filters to check other tickets.'
                          : 'Try broadening your search, multi-select, or column filters.'}
                      </p>
                      {hasActiveFilters && (
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={resetFilters}
                            className="px-3.5 py-1.5 text-xs font-medium rounded-full bg-md-secondary-container text-md-on-secondary-container hover:brightness-95 transition-all cursor-pointer"
                          >
                            Reset all filters
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                pageEntries.map(({ticket: t, bucket}) => {
                  const url = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                  const closed = isTicketClosedStatus(t.status);
                  const due = formatDueSummary(t.dueBy, closed, nowMs);
                  const location = extractTicketLocation(t);
                  const stateLabel = t.state && t.state.trim() ? t.state.trim() : t.status;
                  const isOverdueState =
                    !closed && (due.overdue || stateLabel.toLowerCase().includes('overdue'));

                  return (
                    <tr
                      key={t.id}
                      onClick={() => onInspectTicket(t)}
                      className="hover:bg-md-surface-container/45 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pl-4 pr-2.5 whitespace-nowrap">
                        {bucket === 'mine' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-md-primary">
                            <User className="w-3 h-3 shrink-0" />
                            Mine
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                            <UserMinus className="w-3 h-3 shrink-0" />
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap font-mono tabular-nums">
                        {url ? (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-md-primary font-semibold hover:underline"
                            title={`Open #${t.id} in Freshservice`}
                          >
                            #{t.id}
                            <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                          </a>
                        ) : (
                          <span className="text-md-on-surface font-medium">#{t.id}</span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 max-w-[340px]">
                        <div className="font-medium text-md-on-surface truncate" title={t.subject}>
                          {t.subject}
                        </div>
                        {location && (
                          <div className="text-[11px] text-md-on-surface-variant truncate mt-0.5">
                            {location}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <div className="text-md-on-surface font-medium">{t.status}</div>
                        {stateLabel.toLowerCase() !== t.status.toLowerCase() && (
                          <div
                            className={`text-[11px] ${
                              isOverdueState ? 'text-md-error font-medium' : 'text-md-on-surface-variant'
                            }`}
                          >
                            {stateLabel}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-2.5 whitespace-nowrap ${
                          PRIORITY_STYLE[t.priority] || 'text-md-on-surface'
                        }`}
                      >
                        {t.priority}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap text-md-on-surface-variant max-w-[160px] truncate" title={t.category}>
                        {t.category || 'Uncategorized'}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap text-md-on-surface-variant">
                        {t.type}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap text-md-on-surface-variant">
                        {t.group}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap text-md-on-surface-variant">
                        {t.source}
                      </td>
                      <td
                        className="py-3 px-2.5 whitespace-nowrap text-md-on-surface max-w-[150px] truncate"
                        title={t.requester}
                      >
                        {t.requester}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap tabular-nums text-md-on-surface-variant">
                        <div>{t.createdAt ? t.createdAt.slice(0, 10) : '—'}</div>
                        <div className="text-[11px]">{formatRelativeAge(t.createdAt, nowMs)}</div>
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap tabular-nums">
                        <div className={isOverdueState ? 'text-md-error font-semibold' : 'text-md-on-surface'}>
                          {due.label}
                        </div>
                        {t.dueBy && (
                          <div className="text-[11px] text-md-on-surface-variant">
                            {t.dueBy.slice(0, 10)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pl-2.5 pr-4 whitespace-nowrap text-md-on-surface-variant">
                        {bucket === 'unassigned' ? 'Unassigned' : t.agent}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {sortedEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-md-outline-variant/60 bg-md-surface-container/30 text-xs text-md-on-surface-variant tabular-nums">
            <div>
              Showing{' '}
              <span className="font-semibold text-md-on-surface">
                {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, sortedEntries.length)}
              </span>{' '}
              of <span className="font-semibold text-md-on-surface">{sortedEntries.length}</span>{' '}
              {sortedEntries.length === 1 ? 'ticket' : 'tickets'}
              {sortedEntries.length !== queueEntries.length && (
                <span> (filtered from {queueEntries.length})</span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="p-1.5 rounded-lg border border-md-outline-variant/70 bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className="p-1.5 rounded-lg border border-md-outline-variant/70 bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
