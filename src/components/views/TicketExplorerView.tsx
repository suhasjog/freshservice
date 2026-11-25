import React, {useMemo, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  Download,
  ExternalLink,
  Filter,
  Search,
  X,
} from 'lucide-react';
import type {Granularity, TicketRecord} from '../../types/ticket';
import {formatHours, getPeriodInfo} from '../../utils/analytics';
import {exportTicketsToCsv} from '../../utils/csvParser';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';
import {
  type ColumnDataType,
  ColumnFilterPopover,
  type ColumnFilterRule,
} from './ColumnFilterPopover';

export interface ExplorerFilterState {
  search: string;
  group: string;
  status: string;
  statusGroup?: 'all' | 'active' | 'closed';
  agingBucket?: 'all' | '0_24h' | '24_48h' | '48h_7d' | 'over_48h' | 'over_7d' | 'breached_open';
  priority: string;
  priorityGroup?: 'all' | 'urgent_high' | 'medium_low';
  type: string;
  category: string;
  agent: string;
  source: string;
  slaOnly: 'all' | 'breached' | 'met';
  periodKey: string;
  periodGranularity?: Granularity;
}

interface TicketExplorerViewProps {
  tickets: TicketRecord[];
  granularity: Granularity;
  filters: ExplorerFilterState;
  freshserviceDomain?: string | null;
  onChangeFilters: (next: ExplorerFilterState) => void;
  onInspectTicket: (ticket: TicketRecord) => void;
  onCreateChart?: (subset: TicketRecord[], label: string) => void;
}

type ColumnKey =
  | 'id'
  | 'subject'
  | 'type'
  | 'category'
  | 'priority'
  | 'status'
  | 'agent'
  | 'group'
  | 'source'
  | 'requester'
  | 'createdAt'
  | 'firstResponseHours'
  | 'resolutionHours'
  | 'sla';

interface ColumnDef {
  key: ColumnKey;
  label: string;
  dataType: ColumnDataType;
  alignRight?: boolean;
}

const COLUMNS: ColumnDef[] = [
  {key: 'id', label: 'ID', dataType: 'number'},
  {key: 'subject', label: 'Subject', dataType: 'text'},
  {key: 'type', label: 'Type', dataType: 'text'},
  {key: 'category', label: 'Category', dataType: 'text'},
  {key: 'priority', label: 'Priority', dataType: 'text'},
  {key: 'status', label: 'Status', dataType: 'text'},
  {key: 'agent', label: 'Agent', dataType: 'text'},
  {key: 'group', label: 'Group', dataType: 'text'},
  {key: 'source', label: 'Source', dataType: 'text'},
  {key: 'requester', label: 'Requester', dataType: 'text'},
  {key: 'createdAt', label: 'Created', dataType: 'date', alignRight: true},
  {key: 'firstResponseHours', label: 'First Resp.', dataType: 'number', alignRight: true},
  {key: 'resolutionHours', label: 'Resolution', dataType: 'number', alignRight: true},
  {key: 'sla', label: 'SLA', dataType: 'text', alignRight: true},
];

const PRIORITY_RANK: Record<string, number> = {
  Urgent: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

const STATUS_RANK: Record<string, number> = {
  Open: 1,
  Pending: 2,
  Resolved: 3,
  Closed: 4,
};

function getDisplayValue(t: TicketRecord, key: ColumnKey): string {
  switch (key) {
    case 'id':
      return String(t.id);
    case 'subject':
      return t.subject;
    case 'type':
      return t.type;
    case 'category':
      return t.category;
    case 'priority':
      return t.priority;
    case 'status':
      return t.status;
    case 'agent':
      return t.agent;
    case 'group':
      return t.group;
    case 'source':
      return t.source;
    case 'requester':
      return t.requester;
    case 'createdAt':
      return t.createdAt.slice(0, 10);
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
    const dateStr = t.createdAt.slice(0, 10);
    if (rule.dateFrom && dateStr < rule.dateFrom) return false;
    if (rule.dateTo && dateStr > rule.dateTo) return false;
  }

  return true;
}

export const TicketExplorerView: React.FC<TicketExplorerViewProps> = ({
  tickets,
  granularity,
  filters,
  freshserviceDomain,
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

  const effectiveGranularity = filters.periodGranularity || granularity;

  const uniquePeriods = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tickets) {
      const info = getPeriodInfo(new Date(t.createdAt), effectiveGranularity);
      map.set(info.key, info.label);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [tickets, effectiveGranularity]);

  // First apply top/drilldown filters (from Overview/Executive/Workload or search/period bar)
  const baseFiltered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const nowMs = Date.now();
    return tickets.filter((t) => {
      if (q) {
        const hay = `${t.id} ${t.subject} ${t.agent} ${t.group} ${t.requester} ${t.requesterEmail || ''} ${t.category} ${t.type} ${t.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.group !== 'All' && t.group !== filters.group) return false;
      if (filters.status !== 'All' && t.status !== filters.status) return false;
      if (filters.statusGroup === 'active' && t.status !== 'Open' && t.status !== 'Pending') {
        return false;
      }
      if (filters.statusGroup === 'closed' && t.status !== 'Resolved' && t.status !== 'Closed') {
        return false;
      }
      if (filters.agingBucket && filters.agingBucket !== 'all') {
        const isActive = t.status === 'Open' || t.status === 'Pending';
        if (!isActive) return false;
        const ageHrs = Math.max(0, (nowMs - new Date(t.createdAt).getTime()) / 3600_000);
        if (filters.agingBucket === '0_24h' && ageHrs > 24) return false;
        if (filters.agingBucket === '24_48h' && (ageHrs <= 24 || ageHrs > 48)) return false;
        if (filters.agingBucket === '48h_7d' && (ageHrs <= 48 || ageHrs > 7 * 24)) return false;
        if (filters.agingBucket === 'over_48h' && ageHrs <= 48) return false;
        if (filters.agingBucket === 'over_7d' && ageHrs <= 7 * 24) return false;
        if (filters.agingBucket === 'breached_open' && !t.slaBreached) return false;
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
      return true;
    });
  }, [tickets, filters, effectiveGranularity]);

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
          cmp = STATUS_RANK[a.status] - STATUS_RANK[b.status];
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
    filters.slaOnly !== 'all' ||
    filters.periodKey !== 'All';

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
      slaOnly: 'all',
      periodKey: 'All',
      periodGranularity: undefined,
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
      ? 'Queue: Active (Open & Pending)'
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
                : null,
    filters.type !== 'All' ? `Type: ${filters.type}` : null,
    filters.source !== 'All' ? `Source: ${filters.source}` : null,
    filters.slaOnly !== 'all' ? `SLA: ${filters.slaOnly}` : null,
    filters.periodKey !== 'All' ? `Period (${effectiveGranularity}): ${filters.periodKey}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Ticket Explorer
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
            Showing {sorted.length} of {tickets.length} tickets
            {activeColumnFilterCount > 0 ? ` · ${activeColumnFilterCount} column filter(s) active` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasAnyFilter && (
            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-sky-700 dark:bg-sky-600 text-white hover:bg-sky-800 dark:hover:bg-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Create Chart
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
        </div>
      </div>

      {/* Quick Search + Period Bar + Drilldown Context */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => {
              onChangeFilters({...filters, search: e.target.value});
              setPage(1);
            }}
            placeholder="Quick search across all columns..."
            aria-label="Search tickets"
            className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-sky-600"
          />
        </div>

        <select
          value={filters.periodKey}
          onChange={(e) => {
            onChangeFilters({...filters, periodKey: e.target.value});
            setPage(1);
          }}
          aria-label="Filter by period"
          className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-100"
        >
          <option value="All">All {effectiveGranularity}s</option>
          {uniquePeriods.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>

        <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">
          Click any column title to sort · Click <Filter className="w-3 h-3 inline -mt-0.5" /> on any column for Excel filters
        </span>
      </div>

      {activeDrilldownSummary.length > 0 && (
        <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2 py-1.5 px-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
          <span className="font-medium text-slate-800 dark:text-slate-100">Active drill-down:</span>
          <span>{activeDrilldownSummary.join(' · ')}</span>
        </div>
      )}

      {/* Excel-style Sortable & Filterable Data Grid */}
      <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800 min-h-[380px]">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300">
              {COLUMNS.map((col, idx) => {
                const isSorted = sortColumn === col.key;
                const hasRule = Boolean(columnRules[col.key]);
                const isOpen = openFilterCol === col.key;
                const alignRightPopover = idx >= COLUMNS.length - 4;

                return (
                  <th
                    key={col.key}
                    className={`relative py-2.5 px-2.5 font-medium whitespace-nowrap select-none ${
                      col.alignRight ? 'text-right' : 'text-left'
                    }`}
                  >
                    <div
                      className={`inline-flex items-center gap-1 ${
                        col.alignRight ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSortColumn(col.key)}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer ${
                          isSorted ? 'text-slate-900 dark:text-white font-semibold' : ''
                        }`}
                        title={`Sort by ${col.label}`}
                      >
                        <span>{col.label}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-sky-700 dark:text-sky-400" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-sky-700 dark:text-sky-400" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-300 dark:text-slate-600" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenFilterCol(isOpen ? null : col.key)}
                        aria-label={`Filter ${col.label} column`}
                        title={`Filter ${col.label}`}
                        className={`p-0.5 rounded transition-colors cursor-pointer ${
                          hasRule
                            ? 'bg-sky-700 dark:bg-sky-600 text-white hover:bg-sky-800 dark:hover:bg-sky-500'
                            : isOpen
                              ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                              : 'text-slate-400 dark:text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                      >
                        {hasRule ? (
                          <Filter className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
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
                          setPage(1);
                        }}
                        onApply={(rule) => applyColumnRule(col.key, rule)}
                        onClose={() => setOpenFilterCol(null)}
                      />
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {pageRows.length > 0 ? (
              pageRows.map((t) => {
                const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                return (
                <tr
                  key={t.id}
                  onClick={() => onInspectTicket(t)}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-2.5 font-mono tabular-nums whitespace-nowrap">
                    {ticketUrl ? (
                      <a
                        href={ticketUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title={`Open ticket #${t.id} in Freshservice`}
                        aria-label={`Open Freshservice ticket #${t.id} in new tab`}
                        className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 hover:underline font-medium"
                      >
                        <span>#{t.id}</span>
                        <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">#{t.id}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-2.5 max-w-[260px]">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate" title={t.subject}>
                      {t.subject}
                    </div>
                  </td>
                  <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">{t.type}</td>
                  <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">{t.category}</td>
                  <td
                    className={`py-2.5 px-2.5 font-medium whitespace-nowrap ${
                      t.priority === 'Urgent'
                        ? 'text-red-700 dark:text-red-400'
                        : t.priority === 'High'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {t.priority}
                  </td>
                  <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">{t.status}</td>
                  <td className="py-2.5 px-2.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">{t.agent}</td>
                  <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">{t.group}</td>
                  <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">{t.source}</td>
                  <td className="py-2.5 px-2.5 whitespace-nowrap">
                    <div className="font-medium text-slate-800 dark:text-slate-200">{t.requester}</div>
                    {t.requesterEmail && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.requesterEmail}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {t.createdAt.slice(0, 10)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {t.firstResponseHours !== null ? formatHours(t.firstResponseHours) : '—'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {t.resolutionHours !== null ? formatHours(t.resolutionHours) : '—'}
                  </td>
                  <td
                    className={`py-2.5 px-2.5 text-right font-medium whitespace-nowrap ${
                      t.slaBreached ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {t.slaBreached ? 'Breached' : 'Met'}
                  </td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={COLUMNS.length} className="py-14 text-center text-slate-500 dark:text-slate-400">
                  No tickets match the active column filters. Try clearing one or more filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-mono tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
