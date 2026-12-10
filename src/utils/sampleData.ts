import type {
  TicketPriority,
  TicketRecord,
  TicketSource,
  TicketStatus,
  TicketType,
} from '../types/ticket';

// Deterministic PRNG (Mulberry32) so sample analytics stay consistent across renders
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface AgentSeed {
  name: string;
  group: string;
  weight: number; // relative ticket share
  speedFactor: number; // < 1 faster, > 1 slower
}

const AGENTS: AgentSeed[] = [
  {name: 'Maya Lin', group: 'Tier 1 Service Desk', weight: 1.38, speedFactor: 0.85},
  {name: 'Devon Brooks', group: 'Tier 1 Service Desk', weight: 1.12, speedFactor: 0.98},
  {name: 'Priya Nair', group: 'Workplace IT', weight: 1.05, speedFactor: 0.92},
  {name: 'Carlos Mendez', group: 'Infrastructure & Cloud', weight: 0.86, speedFactor: 1.24},
  {name: 'Hannah Richter', group: 'Security & Identity', weight: 0.94, speedFactor: 1.08},
  {name: 'Sam Patel', group: 'Workplace IT', weight: 0.68, speedFactor: 0.95},
];

const CATEGORIES: Array<{
  name: string;
  type: TicketType;
  weight: number;
  baseResHours: number;
  subjects: string[];
}> = [
  {
    name: 'Access & Identity',
    type: 'Service Request',
    weight: 0.26,
    baseResHours: 2.6,
    subjects: [
      'Okta MFA token reset after device upgrade',
      'SSO provisioning for Finance BI workspace',
      'Shared mailbox delegation request for Legal',
      'Elevated AWS sandbox role approval',
      'Password lock recovery on AD domain account',
    ],
  },
  {
    name: 'Hardware & Endpoints',
    type: 'Service Request',
    weight: 0.21,
    baseResHours: 14.5,
    subjects: [
      'MacBook Pro battery swelling replacement',
      'Docking station dual-monitor flicker on USB-C',
      'Replacement Dell Ultrasharp monitor request',
      'Laptop keyboard unresponsive keys repair',
      'Headset microphone static on Zoom calls',
    ],
  },
  {
    name: 'Network & VPN',
    type: 'Incident',
    weight: 0.16,
    baseResHours: 6.4,
    subjects: [
      'WireGuard VPN tunnel dropping every 15 minutes',
      'Building 3 floor 2 Wi-Fi roaming packet loss',
      'DNS resolution timeout for internal Git mirror',
      'Branch office firewall failover alert',
      'Remote contractor split-tunnel routing failure',
    ],
  },
  {
    name: 'Enterprise Apps',
    type: 'Incident',
    weight: 0.17,
    baseResHours: 5.2,
    subjects: [
      'NetSuite invoice export CSV formatting error',
      'Salesforce Lightning OAuth session expiry loop',
      'Slack huddle audio unavailable on desktop client',
      'Jira workflow transition permission blocked',
      'Confluence PDF macro rendering timeout',
    ],
  },
  {
    name: 'Onboarding & Offboarding',
    type: 'Service Request',
    weight: 0.12,
    baseResHours: 18.0,
    subjects: [
      'New hire engineering laptop & account bundle',
      'Contractor offboarding license revocation',
      'Department transfer RBAC group migration',
      'Intern badge & Google Workspace provisioning',
    ],
  },
  {
    name: 'Cloud & Infrastructure',
    type: 'Problem',
    weight: 0.08,
    baseResHours: 22.0,
    subjects: [
      'Staging Kubernetes node disk pressure warning',
      'CI runner cache volume latency spike',
      'Internal cert renewal alert on bastion host',
      'RDS read replica lag exceeding 45 seconds',
    ],
  },
];

const SOURCES: TicketSource[] = ['Portal', 'Portal', 'Email', 'Slack', 'Teams', 'Phone'];

const REQUESTERS: Array<{name: string; email: string}> = [
  {name: 'Alice Chen', email: 'alice.chen@acme-it.org'},
  {name: 'Marcus Kowalski', email: 'marcus.kowalski@acme-it.org'},
  {name: 'Rachel Vance', email: 'rachel.vance@acme-it.org'},
  {name: 'Liam Okafor', email: 'liam.okafor@acme-it.org'},
  {name: 'Julia Lindqvist', email: 'julia.lindqvist@acme-it.org'},
  {name: 'Tomas Morales', email: 'tomas.morales@acme-it.org'},
  {name: 'Sora Takahashi', email: 'sora.takahashi@acme-it.org'},
  {name: 'Karim Al-Mansoor', email: 'karim.almansoor@acme-it.org'},
  {name: 'Elena Rossi', email: 'elena.rossi@acme-it.org'},
  {name: 'Noah Gallagher', email: 'noah.gallagher@acme-it.org'},
];

function slaHours(priority: TicketPriority): number {
  switch (priority) {
    case 'Urgent':
      return 4;
    case 'High':
      return 8;
    case 'Medium':
      return 24;
    case 'Low':
      return 72;
  }
}

function pickWeighted<T extends {weight: number}>(items: T[], r: () => number): T {
  const total = items.reduce((acc, item) => acc + item.weight, 0);
  let cursor = r() * total;
  for (const item of items) {
    cursor -= item.weight;
    if (cursor <= 0) return item;
  }
  return items[items.length - 1];
}

export function generateSampleFreshserviceTickets(): TicketRecord[] {
  const rng = createRng(20261123);
  const tickets: TicketRecord[] = [];
  // 52 full prior weeks + active Current Week (W48, Mon Nov 23 – Tue Nov 24, 2026)
  // Covers 53 ISO weeks, 13 calendar months (Nov 2025 – Nov 2026), and 5 quarters (Q4 2025 – Q4 2026)
  const referenceNow = new Date('2026-11-24T13:15:00-08:00').getTime();
  const startMonday = new Date('2025-11-24T08:00:00-08:00').getTime();
  const totalWeeks = 53;
  let ticketId = 13501;

  for (let weekIdx = 0; weekIdx < totalWeeks; weekIdx++) {
    const isCurrentPartialWeek = weekIdx === totalWeeks - 1;
    // Gradual upward ticket volume trend + seasonal winter/Q3/Q4 onboarding waves
    const trendBase = 20 + weekIdx * 0.28;
    const seasonalWave = Math.sin((weekIdx / totalWeeks) * Math.PI * 3.2) * 3.4;
    const surgeBoost =
      weekIdx === 8 || weekIdx === 21 || weekIdx === 39 || weekIdx === 47 || weekIdx === 50 ? 7 : 0;
    const rawWeekCount = Math.max(
      15,
      Math.round(trendBase + seasonalWave + surgeBoost + (rng() - 0.5) * 4)
    );
    const weekCount = isCurrentPartialWeek ? Math.max(14, Math.round(rawWeekCount * 0.58)) : rawWeekCount;

    for (let i = 0; i < weekCount; i++) {
      // Skew arrivals toward Mon-Wed (day offsets 0..4, light weekend traffic)
      const dayRoll = rng();
      const dayOffset = isCurrentPartialWeek
        ? dayRoll < 0.62
          ? 0
          : 1
        : dayRoll < 0.27
          ? 0
          : dayRoll < 0.51
            ? 1
            : dayRoll < 0.72
              ? 2
              : dayRoll < 0.87
                ? 3
                : dayRoll < 0.96
                  ? 4
                  : dayRoll < 0.985
                    ? 5
                    : 6;

      const hourOffset = isCurrentPartialWeek && dayOffset === 1 ? 8 + Math.floor(rng() * 5) : 8 + Math.floor(rng() * 9);
      const minuteOffset = Math.floor(rng() * 60);
      const createdMs =
        startMonday +
        weekIdx * 7 * 86400_000 +
        dayOffset * 86400_000 +
        hourOffset * 3600_000 +
        minuteOffset * 60_000;

      if (createdMs > referenceNow) continue;

      const cat = pickWeighted(CATEGORIES, rng);
      const subject = cat.subjects[Math.floor(rng() * cat.subjects.length)];

      // Priority distribution (Urgent ~7%, High ~21%, Medium ~48%, Low ~24%)
      const pRoll = rng();
      const priority: TicketPriority =
        pRoll < 0.07 ? 'Urgent' : pRoll < 0.28 ? 'High' : pRoll < 0.76 ? 'Medium' : 'Low';

      // Agent assignment (with realistic weekly variance; Maya takes more in later weeks)
      const adjustedAgents = AGENTS.map((a) => ({
        ...a,
        weight:
          a.name === 'Maya Lin' && weekIdx >= totalWeeks - 8
            ? a.weight * 1.24
            : a.name === 'Sam Patel' && weekIdx >= totalWeeks - 8
              ? a.weight * 0.82
              : a.weight,
      }));
      const agentSeed = pickWeighted(adjustedAgents, rng);

      const targetSla = slaHours(priority);
      const priorityMultiplier =
        priority === 'Urgent' ? 0.28 : priority === 'High' ? 0.52 : priority === 'Medium' ? 1.0 : 1.75;

      // Occasional tail / Network-VPN slowdown in recent weeks for clear actionable insights
      const vpnFriction = cat.name === 'Network & VPN' && weekIdx >= totalWeeks - 7 ? 1.55 : 1.0;
      const logNormalNoise = Math.exp((rng() - 0.35) * 0.95);
      const rawResHours = Math.max(
        0.35,
        cat.baseResHours * priorityMultiplier * agentSeed.speedFactor * vpnFriction * logNormalNoise
      );

      // Recent 2 weeks have higher open/pending ticket proportion
      const ageHours = (referenceNow - createdMs) / 3600_000;
      let status: TicketStatus = 'Closed';
      let resolvedMs: number | null = createdMs + rawResHours * 3600_000;

      if (resolvedMs > referenceNow || (weekIdx >= totalWeeks - 2 && rng() < 0.34)) {
        const activeRoll = rng();
        status =
          activeRoll < 0.24
            ? 'Waiting for Third Party'
            : activeRoll < 0.44
              ? 'Pending'
              : activeRoll < 0.58
                ? 'In Progress'
                : 'Open';
        resolvedMs = null;
      } else if (weekIdx >= totalWeeks - 4 && rng() < 0.28) {
        status = 'Resolved';
      }

      // First response time (10 mins to 3.5 hrs depending on priority)
      const frBaseMin = priority === 'Urgent' ? 14 : priority === 'High' ? 28 : priority === 'Medium' ? 52 : 95;
      const firstResponseHours = Number(
        Math.max(0.12, (frBaseMin * (0.5 + rng() * 1.1)) / 60).toFixed(2)
      );
      const firstResponseMs = createdMs + firstResponseHours * 3600_000;

      const dueByMs = createdMs + targetSla * 3600_000;
      const actualResHours = resolvedMs ? Number(((resolvedMs - createdMs) / 3600_000).toFixed(2)) : null;
      const slaBreached = resolvedMs ? resolvedMs > dueByMs : referenceNow > dueByMs;
      const reopenedCount = rng() < 0.045 && ageHours > 24 ? 1 : 0;

      const requesterSeed = REQUESTERS[Math.floor(rng() * REQUESTERS.length)];

      tickets.push({
        id: ticketId++,
        subject,
        status,
        priority,
        type: cat.type,
        category: cat.name,
        agent: agentSeed.name,
        group: agentSeed.group,
        source: SOURCES[Math.floor(rng() * SOURCES.length)],
        requester: requesterSeed.name,
        requesterEmail: requesterSeed.email,
        createdAt: new Date(createdMs).toISOString(),
        firstResponseAt: firstResponseMs <= referenceNow ? new Date(firstResponseMs).toISOString() : null,
        resolvedAt: resolvedMs ? new Date(resolvedMs).toISOString() : null,
        dueBy: new Date(dueByMs).toISOString(),
        firstResponseHours: firstResponseMs <= referenceNow ? firstResponseHours : null,
        resolutionHours: actualResHours,
        slaTargetHours: targetSla,
        slaBreached,
        reopenedCount,
      });
    }
  }

  return tickets.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
