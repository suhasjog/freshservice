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

const IT_STATION_SEEDS = [
  {station: 'HQ / Admin', battalion: 'Headquarters', weight: 2.3},
  {station: 'Station 85', battalion: 'Battalion 8', weight: 1.45},
  {station: 'Station 6', battalion: 'Battalion 1', weight: 1.25},
  {station: 'Station 14', battalion: 'Battalion 2', weight: 1.1},
  {station: 'Station 42', battalion: 'Battalion 4', weight: 1.0},
  {station: 'Station 70', battalion: 'Battalion 7', weight: 0.9},
  {station: 'Station 9', battalion: 'Battalion 1', weight: 0.85},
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
  // Anchor to current hour so Current Week/Month/Quarter and open ticket ages match today's date
  const nowDate = new Date();
  nowDate.setMinutes(15, 0, 0);
  const referenceNow = nowDate.getTime();
  // Monday of the week 52 weeks prior
  const currentDay = nowDate.getDay() || 7;
  const currentMonday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate() - (currentDay - 1),
    8,
    0,
    0,
    0
  );
  const startMonday = currentMonday.getTime() - 52 * 7 * 86400_000;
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
    const weekCount = isCurrentPartialWeek ? Math.max(10, Math.round(rawWeekCount * 0.52)) : rawWeekCount;

    for (let i = 0; i < weekCount; i++) {
      // Skew arrivals toward Mon-Wed (day offsets 0..4, light weekend traffic)
      const dayRoll = rng();
      const dayOffset = isCurrentPartialWeek
        ? Math.min(Math.max(0, currentDay - 1), dayRoll < 0.62 ? 0 : 1)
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
      const itLocationSeed = pickWeighted(IT_STATION_SEEDS, rng);
      const isClosedTicket = status === 'Closed' || status === 'Resolved';
      const isUnassignedActive = !isClosedTicket && rng() < 0.11;
      const hasResNotes = isClosedTicket && rng() > 0.11;

      tickets.push({
        id: ticketId++,
        subject,
        status,
        state: !resolvedMs && slaBreached ? 'Overdue' : status,
        priority,
        type: cat.type,
        category: cat.name,
        agent: isUnassignedActive ? 'Unassigned' : agentSeed.name,
        group: agentSeed.group,
        source: SOURCES[Math.floor(rng() * SOURCES.length)],
        requester: requesterSeed.name,
        requesterEmail: requesterSeed.email,
        station: itLocationSeed.station,
        battalion: itLocationSeed.battalion,
        createdAt: new Date(createdMs).toISOString(),
        firstResponseAt: firstResponseMs <= referenceNow ? new Date(firstResponseMs).toISOString() : null,
        resolvedAt: resolvedMs ? new Date(resolvedMs).toISOString() : null,
        dueBy: new Date(dueByMs).toISOString(),
        firstResponseHours: firstResponseMs <= referenceNow ? firstResponseHours : null,
        resolutionHours: actualResHours,
        slaTargetHours: targetSla,
        slaBreached,
        reopenedCount,
        resolutionNotes: hasResNotes
          ? 'Completed troubleshooting steps and verified resolution with requester.'
          : null,
      });
    }
  }

  // Generate realistic Facilities Division tickets (group: 'Facilities') spanning 53 weeks
  const facRng = createRng(20261210);
  const facilitiesAgents = [
    {name: 'Facilities Tech 1', weight: 1.38},
    {name: 'Facilities Tech 2', weight: 1.14},
    {name: 'Facilities Tech 3', weight: 0.96},
    {name: 'Facilities Coordinator', weight: 0.72},
  ];
  const facilitiesStations = [
    {station: 'Station 85', battalion: 'Battalion 8', weight: 1.9},
    {station: 'Station 6', battalion: 'Battalion 1', weight: 1.25},
    {station: 'Station 14', battalion: 'Battalion 2', weight: 1.15},
    {station: 'Station 42', battalion: 'Battalion 4', weight: 1.0},
    {station: 'Station 70', battalion: 'Battalion 7', weight: 0.95},
    {station: 'Station 9', battalion: 'Battalion 1', weight: 0.85},
    {station: 'HQ / Admin', battalion: 'Headquarters', weight: 0.8},
  ];
  const facilitiesIssues: Array<{
    weight: number;
    type: TicketType;
    priority: TicketPriority;
    templates: Array<{subject: string; description: string}>;
  }> = [
    {
      weight: 0.34,
      type: 'Incident',
      priority: 'High',
      templates: [
        {
          subject: 'HVAC unit blowing warm air in dayroom',
          description:
            'Dayroom HVAC rooftop package unit compressor tripping thermal overload; indoor temp reached 81F despite thermostat reset.',
        },
        {
          subject: 'Sleeping quarters thermostat unresponsive',
          description:
            'Dorm wing HVAC zone damper stuck closed and wall thermostat screen blank after overnight power dip.',
        },
        {
          subject: 'HVAC condenser fan noise & cooling loss',
          description:
            'Loud bearing rattle from west HVAC condenser followed by warm airflow in turnout and office areas.',
        },
      ],
    },
    {
      weight: 0.27,
      type: 'Incident',
      priority: 'Urgent',
      templates: [
        {
          subject: 'Apparatus bay door #2 reversing mid-close',
          description:
            'Roll-up apparatus bay door #2 reverses halfway down; photo-eye safety sensor bracket bent and wiring loose.',
        },
        {
          subject: 'Bay door #1 torsion spring tension warning',
          description:
            'Engine bay roll-up door hesitating during morning check; contractor inspection requested for torsion spring and motor drive.',
        },
        {
          subject: 'Security gate keypad unresponsive for apparatus entry',
          description:
            'East apparatus apron gate keypad intermittently fails to trigger hydraulic arm during response.',
        },
      ],
    },
    {
      weight: 0.21,
      type: 'Service Request',
      priority: 'Medium',
      templates: [
        {
          subject: 'Kitchen sink slow drain & grease trap backup',
          description:
            'Double-basin station kitchen sink draining slowly with odor near floor cleanout; needs plumber snaking and trap service.',
        },
        {
          subject: 'Restroom shower mixing valve leak',
          description:
            'Bunkroom shower mixing valve dripping continuously and fluctuating hot water pressure.',
        },
        {
          subject: 'Water heater pilot fault in utility closet',
          description:
            'Commercial gas water heater locked out with ignition fault code; crew had lukewarm water this morning.',
        },
      ],
    },
    {
      weight: 0.18,
      type: 'Service Request',
      priority: 'Low',
      templates: [
        {
          subject: 'Apparatus bay high-bay LED fixture flickering',
          description:
            'Two overhead LED fixtures above Truck bay flicker continuously; driver replacement needed via lift.',
        },
        {
          subject: 'Backup generator weekly transfer test warning',
          description:
            'Generator controller logged coolant level sensor warning during Tuesday load test; awaiting vendor inspection.',
        },
        {
          subject: 'Roof flashing drip near extractor vent',
          description:
            'Minor ceiling tile stain below exhaust extractor curb following heavy rain; roof contractor patch needed.',
        },
      ],
    },
  ];

  let facId = 24101;
  for (let weekIdx = 0; weekIdx < totalWeeks; weekIdx++) {
    const isCurrentPartialWeek = weekIdx === totalWeeks - 1;
    const isRecent12Weeks = weekIdx >= totalWeeks - 12;
    const baseCount = isRecent12Weeks ? 9 : 7;
    const wave = Math.round(Math.sin(weekIdx * 0.7) * 2 + (facRng() - 0.5) * 3);
    const rawCount = Math.max(4, baseCount + wave);
    const count = isCurrentPartialWeek ? Math.max(4, Math.round(rawCount * 0.55)) : rawCount;

    for (let i = 0; i < count; i++) {
      const daySpan = isCurrentPartialWeek ? Math.max(1, currentDay) : 7;
      const dayOffset = Math.floor(facRng() * daySpan);
      const hourOffset = 7 + Math.floor(facRng() * 10);
      const minuteOffset = Math.floor(facRng() * 60);
      const createdMs =
        startMonday +
        weekIdx * 7 * 86400_000 +
        dayOffset * 86400_000 +
        hourOffset * 3600_000 +
        minuteOffset * 60_000;

      if (createdMs > referenceNow) continue;

      const ageDays = (referenceNow - createdMs) / (24 * 3600_000);
      // Station 85 has elevated HVAC repeat requests in recent 2 months
      const stationSeed =
        ageDays <= 62 && facRng() < 0.24
          ? facilitiesStations[0]
          : pickWeighted(facilitiesStations, facRng);

      const issueGroup =
        stationSeed.station === 'Station 85' && ageDays <= 62 && facRng() < 0.55
          ? facilitiesIssues[0]
          : pickWeighted(facilitiesIssues, facRng);
      const tpl = issueGroup.templates[Math.floor(facRng() * issueGroup.templates.length)];
      const agentSeed = pickWeighted(facilitiesAgents, facRng);
      const requesterSeed = REQUESTERS[Math.floor(facRng() * REQUESTERS.length)];

      // Target open-ticket age distribution matching real Facilities backlog:
      // ~20 open in 0-30d, ~8 in 31-60d, ~5 in 61-90d, ~4 in 90+d
      let keepOpen = false;
      if (ageDays <= 14) keepOpen = facRng() < 0.56;
      else if (ageDays <= 30) keepOpen = facRng() < 0.32;
      else if (ageDays <= 60) keepOpen = facRng() < 0.21;
      else if (ageDays <= 90) keepOpen = facRng() < 0.14;
      else if (ageDays <= 140) keepOpen = facRng() < 0.08;

      const frHours = Number((2.2 + facRng() * 8.4).toFixed(2));
      const frMs = createdMs + frHours * 3600_000;

      let status: TicketStatus = 'Resolved';
      let resolvedMs: number | null = null;
      let resHours: number | null = null;

      if (keepOpen) {
        status =
          ageDays > 60
            ? 'Waiting for Third Party'
            : facRng() < 0.45
              ? 'In Progress'
              : facRng() < 0.72
                ? 'Pending'
                : 'Open';
      } else {
        const resDays = 3.5 + facRng() * 11.5;
        const candidateResolved = createdMs + resDays * 24 * 3600_000;
        if (candidateResolved > referenceNow) {
          status = 'In Progress';
        } else {
          resolvedMs = candidateResolved;
          resHours = Number((resDays * 24).toFixed(2));
          status = ageDays < 45 && facRng() < 0.65 ? 'Resolved' : 'Closed';
        }
      }

      const targetSla = slaHours(issueGroup.priority);
      const dueByMs = createdMs + targetSla * 3600_000;
      const slaBreached = resolvedMs ? resolvedMs > dueByMs : referenceNow > dueByMs;
      const agingNote =
        keepOpen && ageDays > 60
          ? ' Waiting on specialty contractor scheduling and replacement parts delivery.'
          : '';

      const isClosedFac = status === 'Closed' || status === 'Resolved';
      const isUnassignedFac = !isClosedFac && facRng() < 0.14;
      const hasFacResNotes = isClosedFac && facRng() > 0.12;

      tickets.push({
        id: facId++,
        subject: `${stationSeed.station}: ${tpl.subject}`,
        description: `${stationSeed.station} (${stationSeed.battalion}) — ${tpl.description}${agingNote}`,
        station: stationSeed.station,
        battalion: stationSeed.battalion,
        status,
        state: keepOpen && slaBreached ? 'Overdue' : status,
        priority: issueGroup.priority,
        type: issueGroup.type,
        category: 'Facilities',
        agent: isUnassignedFac ? 'Unassigned' : agentSeed.name,
        group: 'Facilities',
        source: SOURCES[Math.floor(facRng() * SOURCES.length)],
        requester: requesterSeed.name,
        requesterEmail: requesterSeed.email,
        createdAt: new Date(createdMs).toISOString(),
        firstResponseAt: frMs <= referenceNow ? new Date(frMs).toISOString() : null,
        resolvedAt: resolvedMs ? new Date(resolvedMs).toISOString() : null,
        dueBy: new Date(dueByMs).toISOString(),
        firstResponseHours: frMs <= referenceNow ? frHours : null,
        resolutionHours: resHours,
        slaTargetHours: targetSla,
        slaBreached,
        reopenedCount: facRng() < 0.04 && ageDays > 3 ? 1 : 0,
        resolutionNotes: hasFacResNotes
          ? 'Repaired on site and confirmed normal operation with station captain.'
          : null,
      });
    }
  }

  return tickets.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
