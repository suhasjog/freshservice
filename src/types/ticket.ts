export type TicketPriority = 'Urgent' | 'High' | 'Medium' | 'Low';
export type TicketStatus = string;
export type TicketType = 'Incident' | 'Service Request' | 'Problem' | 'Change';
export type TicketSource = 'Portal' | 'Email' | 'Phone' | 'Slack' | 'Teams';
export type Granularity = 'week' | 'month' | 'quarter';

export interface TicketRecord {
  id: number;
  subject: string;
  status: TicketStatus;
  state?: string;
  priority: TicketPriority;
  type: TicketType;
  category: string;
  agent: string;
  agentEmail?: string | null;
  group: string;
  source: TicketSource;
  requester: string;
  requesterEmail?: string | null;
  createdAt: string; // ISO string
  firstResponseAt: string | null;
  resolvedAt: string | null;
  dueBy: string;
  firstResponseHours: number | null;
  resolutionHours: number | null;
  slaTargetHours: number;
  slaBreached: boolean;
  reopenedCount: number;
  resolutionNotes?: string | null;
  description?: string;
  station?: string;
  battalion?: string;
}

export interface PeriodBucket {
  key: string; // e.g. '2026-W47', '2026-11', '2026-Q4'
  label: string; // e.g. 'W47 (Nov 16)', 'Nov 2026', 'Q4 2026'
  startDate: string;
  endDate: string;
  createdCount: number;
  resolvedCount: number;
  openBacklogCount: number;
  slaCompliantCount: number;
  slaBreachedCount: number;
  slaCompliancePct: number;
  medianResolutionHours: number;
  p90ResolutionHours: number;
  meanResolutionHours: number;
  medianFirstResponseMinutes: number;
  reopenedCount: number;
  tickets: TicketRecord[];
}

export interface CategoryBreakdown {
  category: string;
  count: number;
  resolvedCount: number;
  sharePct: number;
  medianResolutionHours: number;
  slaBreachedCount: number;
  slaCompliancePct: number;
}

export interface PriorityBreakdown {
  priority: TicketPriority;
  count: number;
  resolvedCount: number;
  slaTargetHours: number;
  medianResolutionHours: number;
  p90ResolutionHours: number;
  slaCompliancePct: number;
  breachedCount: number;
}

export interface AgentWeekCell {
  weekKey: string;
  weekLabel: string;
  totalAssigned: number;
  resolvedInSla: number;
  resolvedBreached: number;
  stillOpen: number;
  weightedEffort: number;
  medianResolutionHours: number;
  medianFirstResponseMinutes: number;
  utilizationPct: number;
  tickets: TicketRecord[];
}

export interface AgentProfile {
  agent: string;
  group: string;
  weeklyCapacityTarget: number;
  totalTickets: number;
  avgWeeklyTickets: number;
  overallSlaPct: number;
  medianResolutionHours: number;
  weeks: Record<string, AgentWeekCell>;
}

export interface ForecastPoint {
  weekKey: string;
  weekLabel: string;
  isForecast: boolean;
  actualVolume: number | null;
  forecastVolume: number;
  lower80Volume: number;
  upper80Volume: number;
  lower90Volume: number;
  upper90Volume: number;
  projectedMeanResHours: number;
  projectedAgentHoursDemand: number;
  upper90AgentHoursDemand: number;
  teamCapacityHours: number;
  deficitHours: number;
  recommendedAgents: number;
}

export interface ResourcePlanConfig {
  horizonWeeks: number;
  expectedGrowthPct: number;
  activeAgents: number;
  productiveHoursPerAgent: number;
  automationDeflectionPct: number;
  avgHandleHoursPerTicket: number;
}

export interface ActionableInsight {
  id: string;
  severity: 'warning' | 'critical' | 'positive';
  title: string;
  detail: string;
  metricLabel: string;
  filterPatch: {
    priority?: TicketPriority | 'All';
    category?: string;
    periodKey?: string;
    slaOnly?: 'all' | 'breached';
  };
}

export interface DataSourceMeta {
  kind: 'sample' | 'csv' | 'freshservice_api';
  label: string;
  syncedAt: string;
  ticketCount: number;
  domain?: string;
}

export type AnomalyDirection = 'spike' | 'dip';
export type AnomalyCause = 'high_impact_incident' | 'planned_change';

export interface VolumeAnomaly {
  periodKey: string;
  periodLabel: string;
  direction: AnomalyDirection;
  cause: AnomalyCause;
  causeLabel: string; // e.g. 'High-Impact Incident' | 'Planned Change'
  count: number;
  baselineAvg: number;
  deviationPct: number;
  zScore: number;
  shortTag: string; // compact SVG callout e.g. '+36% Incident'
  contextSummary: string;
  topCategory: string;
  highUrgentCount: number;
  changeAndRequestCount: number;
  slaCompliancePct: number;
}

export type AnomalySensitivity = 'sensitive' | 'standard' | 'strict';

export type WorkspaceViewId =
  | 'overview'
  | 'simple'
  | 'queue'
  | 'executive'
  | 'workload'
  | 'forecast'
  | 'hygiene'
  | 'explorer';

export interface AppSettings {
  anomalyDetectionEnabled: boolean;
  anomalySensitivity: AnomalySensitivity;
  criticalVolumeAlertEnabled: boolean;
  criticalVolumeThreshold: number;
  freshserviceDomain?: string;
  hiddenViews?: WorkspaceViewId[];
  ticketHygieneEnabled?: boolean;
  hygieneTabMigrated?: boolean;
}

export type TopInsightKind =
  | 'department_spike'
  | 'volume_anomaly'
  | 'department_sla'
  | 'category_trend';

export interface TopInsightAnnotation {
  id: string;
  kind: TopInsightKind;
  categoryLabel: string;
  severity: 'critical' | 'warning' | 'info' | 'positive';
  title: string;
  annotation: string;
  metricLabel: string;
  periodKey?: string;
  periodLabel?: string;
  filterPatch: {
    group?: string;
    periodKey?: string;
    category?: string;
    priority?: TicketPriority | 'All';
    slaOnly?: 'all' | 'breached';
  };
}

