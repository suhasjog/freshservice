import {useEffect, useMemo, useState} from 'react';
import {BarChart3, Upload} from 'lucide-react';
import type {DataSourceMeta, Granularity, TicketRecord} from './types/ticket';
import {buildPeriodBuckets} from './utils/analytics';
import {generateSampleFreshserviceTickets} from './utils/sampleData';
import {AgentWorkloadView} from './components/views/AgentWorkloadView';
import {CustomChartBuilderModal} from './components/views/CustomChartBuilderModal';
import {DataImportModal} from './components/views/DataImportModal';
import {OverviewView} from './components/views/OverviewView';
import {ResolutionForecastView} from './components/views/ResolutionForecastView';
import {TicketDetailDrawer} from './components/views/TicketDetailDrawer';
import {
  type ExplorerFilterState,
  TicketExplorerView,
} from './components/views/TicketExplorerView';

type ActiveTab = 'overview' | 'workload' | 'forecast' | 'explorer';

const DEFAULT_EXPLORER_FILTERS: ExplorerFilterState = {
  search: '',
  group: 'All',
  status: 'All',
  priority: 'All',
  type: 'All',
  category: 'All',
  agent: 'All',
  source: 'All',
  slaOnly: 'all',
  periodKey: 'All',
};

export default function App() {
  const sampleTickets = useMemo(() => generateSampleFreshserviceTickets(), []);

  const [tickets, setTickets] = useState<TicketRecord[]>(sampleTickets);
  const [sourceMeta, setSourceMeta] = useState<DataSourceMeta>({
    kind: 'sample',
    label: 'Sample 26-Week IT Service Desk',
    syncedAt: new Date().toISOString(),
    ticketCount: sampleTickets.length,
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [granularity, setGranularity] = useState<Granularity>('week');
  const [groupFilter, setGroupFilter] = useState<string>('All');
  const [agentFilter, setAgentFilter] = useState<string>('All');
  const [priorityFilter, setPriorityFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [explorerFilters, setExplorerFilters] = useState<ExplorerFilterState>(DEFAULT_EXPLORER_FILTERS);
  const [inspectedTicket, setInspectedTicket] = useState<TicketRecord | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isInitialSyncing, setIsInitialSyncing] = useState<boolean>(true);
  const [chartBuilderState, setChartBuilderState] = useState<{
    isOpen: boolean;
    tickets: TicketRecord[];
    label: string;
  }>({isOpen: false, tickets: [], label: ''});

  // Auto-sync live Freshservice tickets if server credentials are configured in Secrets
  useEffect(() => {
    let cancelled = false;
    fetch('/api/freshservice/status')
      .then((r) => (r.ok ? r.json() : null))
      .then(async (status) => {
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

  const supportGroups = useMemo(
    () => ['All', ...Array.from(new Set(tickets.map((t) => t.group))).sort()],
    [tickets]
  );

  const availableAgents = useMemo(() => {
    const base = groupFilter === 'All' ? tickets : tickets.filter((t) => t.group === groupFilter);
    return ['All', ...Array.from(new Set(base.map((t) => t.agent))).sort()];
  }, [tickets, groupFilter]);

  const availableCategories = useMemo(
    () => ['All', ...Array.from(new Set(tickets.map((t) => t.category))).sort()],
    [tickets]
  );

  const hasGlobalFilters =
    groupFilter !== 'All' ||
    agentFilter !== 'All' ||
    priorityFilter !== 'All' ||
    statusFilter !== 'All' ||
    categoryFilter !== 'All' ||
    typeFilter !== 'All';

  const resetGlobalFilters = () => {
    setGroupFilter('All');
    setAgentFilter('All');
    setPriorityFilter('All');
    setStatusFilter('All');
    setCategoryFilter('All');
    setTypeFilter('All');
    setSelectedPeriodKey(null);
  };

  const scopedTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (groupFilter !== 'All' && t.group !== groupFilter) return false;
      if (agentFilter !== 'All' && t.agent !== agentFilter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (typeFilter !== 'All' && t.type !== typeFilter) return false;
      return true;
    });
  }, [tickets, groupFilter, agentFilter, priorityFilter, statusFilter, categoryFilter, typeFilter]);

  const activeScopeLabel = useMemo(() => {
    const parts = [
      groupFilter !== 'All' ? `Group: ${groupFilter}` : null,
      agentFilter !== 'All' ? `Agent: ${agentFilter}` : null,
      priorityFilter !== 'All' ? `Priority: ${priorityFilter}` : null,
      statusFilter !== 'All' ? `Status: ${statusFilter}` : null,
      categoryFilter !== 'All' ? `Category: ${categoryFilter}` : null,
      typeFilter !== 'All' ? `Type: ${typeFilter}` : null,
    ].filter(Boolean) as string[];
    return parts.length > 0 ? parts.join(' · ') : 'All Tickets';
  }, [groupFilter, agentFilter, priorityFilter, statusFilter, categoryFilter, typeFilter]);

  const periodBuckets = useMemo(
    () => buildPeriodBuckets(scopedTickets, granularity),
    [scopedTickets, granularity]
  );

  const weeklyBuckets = useMemo(
    () => (granularity === 'week' ? periodBuckets : buildPeriodBuckets(scopedTickets, 'week')),
    [scopedTickets, granularity, periodBuckets]
  );

  const handleChangeGranularity = (next: Granularity) => {
    setGranularity(next);
    setSelectedPeriodKey(null);
  };

  const handleDrillToExplorer = (patch: {
    periodKey?: string;
    category?: string;
    priority?: string;
    slaOnly?: 'all' | 'breached';
  }) => {
    setExplorerFilters({
      ...DEFAULT_EXPLORER_FILTERS,
      periodKey: patch.periodKey ?? 'All',
      category: patch.category ?? 'All',
      priority: patch.priority ?? 'All',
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

  const navItems: Array<{id: ActiveTab; label: string}> = [
    {id: 'overview', label: 'Overview'},
    {id: 'workload', label: 'Agent Workload'},
    {id: 'forecast', label: 'Resolution & Forecast'},
    {id: 'explorer', label: 'Ticket Explorer'},
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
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
                      ? 'border-sky-700 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action button */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import / Sync
            </button>
          </div>
        </div>

        {/* Mobile Nav Fallback */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Workspace Sub-Toolbar (Data context & Global Ticket Filters) */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-800">Freshservice Insights</span>
            <span aria-hidden="true">/</span>
            <span>{navItems.find((n) => n.id === activeTab)?.label}</span>
            <span aria-hidden="true">·</span>
            <span>{sourceMeta.label}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {hasGlobalFilters
                ? `${scopedTickets.length} of ${tickets.length} tickets`
                : `${scopedTickets.length} tickets`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Global filter by support group"
              value={groupFilter}
              onChange={(e) => {
                const nextGroup = e.target.value;
                setGroupFilter(nextGroup);
                if (
                  nextGroup !== 'All' &&
                  agentFilter !== 'All' &&
                  !tickets.some((t) => t.group === nextGroup && t.agent === agentFilter)
                ) {
                  setAgentFilter('All');
                }
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              {supportGroups.map((g) => (
                <option key={g} value={g}>
                  {g === 'All' ? 'All Groups' : g}
                </option>
              ))}
            </select>

            <select
              aria-label="Global filter by agent"
              value={agentFilter}
              onChange={(e) => {
                setAgentFilter(e.target.value);
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              {availableAgents.map((a) => (
                <option key={a} value={a}>
                  {a === 'All' ? 'All Agents' : a}
                </option>
              ))}
            </select>

            <select
              aria-label="Global filter by priority"
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <option value="All">All Priorities</option>
              <option value="Urgent">Urgent</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              aria-label="Global filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <option value="All">All Statuses</option>
              <option value="Open">Open</option>
              <option value="Pending">Pending</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>

            <select
              aria-label="Global filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              {availableCategories.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? 'All Categories' : c}
                </option>
              ))}
            </select>

            <select
              aria-label="Global filter by ticket type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <option value="All">All Types</option>
              <option value="Incident">Incident</option>
              <option value="Service Request">Service Request</option>
              <option value="Problem">Problem</option>
              <option value="Change">Change</option>
            </select>

            {hasGlobalFilters && (
              <button
                type="button"
                onClick={resetGlobalFilters}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}

            <button
              type="button"
              disabled={scopedTickets.length === 0}
              onClick={() =>
                setChartBuilderState({
                  isOpen: true,
                  tickets: scopedTickets,
                  label: activeScopeLabel,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-700 text-white hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Create Chart
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {activeTab === 'overview' && (
          <OverviewView
            tickets={scopedTickets}
            buckets={periodBuckets}
            granularity={granularity}
            activeScopeLabel={activeScopeLabel}
            isInitialSyncing={isInitialSyncing}
            onChangeGranularity={handleChangeGranularity}
            selectedPeriodKey={selectedPeriodKey}
            onSelectPeriodKey={setSelectedPeriodKey}
            onDrillToExplorer={handleDrillToExplorer}
          />
        )}

        {activeTab === 'workload' && (
          <AgentWorkloadView
            tickets={scopedTickets}
            onInspectTicket={setInspectedTicket}
            onJumpToExplorerAgent={handleJumpToExplorerAgent}
          />
        )}

        {activeTab === 'forecast' && (
          <ResolutionForecastView
            tickets={scopedTickets}
            weeklyBuckets={weeklyBuckets}
            onInspectTicket={setInspectedTicket}
          />
        )}

        {activeTab === 'explorer' && (
          <TicketExplorerView
            tickets={scopedTickets}
            granularity={granularity}
            filters={explorerFilters}
            onChangeFilters={setExplorerFilters}
            onInspectTicket={setInspectedTicket}
            onCreateChart={(subset, label) =>
              setChartBuilderState({isOpen: true, tickets: subset, label})
            }
          />
        )}
      </main>

      {/* Slide-over Ticket Inspector, Custom Chart Builder & Data Source Modal */}
      <TicketDetailDrawer ticket={inspectedTicket} onClose={() => setInspectedTicket(null)} />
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
    </div>
  );
}
