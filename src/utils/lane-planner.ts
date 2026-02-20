import type { CLIType } from '../types';

export interface LaneDefinition {
  id: string;
  cliType: CLIType;
  ownership: string;
  deliverable: string;
  extraInstructions: string;
  agentSlot: number;
  supervisorOnly: boolean;
  monitorHandoff: boolean;
  enabled: boolean;
}

export interface LanePlanContext {
  objective: string;
  workingDir: string;
  handoffFile: string;
  lanes: LaneDefinition[];
}

export interface AgentSlotAssignment {
  slot: number;
  laneIds: string[];
}

export interface CoSupervisorStatus {
  ok: boolean;
  missing: Array<'claude' | 'codex'>;
}

export function normalizeLaneId(raw: string): string {
  const trimmed = String(raw || '').trim().toUpperCase();
  if (!trimmed) return 'A';
  const safe = trimmed.replace(/[^A-Z0-9_-]/g, '');
  return safe || 'A';
}

export function defaultLaneDefinitions(): LaneDefinition[] {
  return [
    {
      id: 'A',
      cliType: 'claude',
      ownership: 'AGENT_HANDOFF.md, lane coordination, verification gates',
      deliverable: 'Co-supervisor planning with Codex and final go/no-go decisions',
      extraInstructions: '',
      agentSlot: 1,
      supervisorOnly: true,
      monitorHandoff: true,
      enabled: true,
    },
    {
      id: 'B',
      cliType: 'codex',
      ownership: 'AGENT_HANDOFF.md, technical challenge review, task routing',
      deliverable: 'Co-supervisor validation with Claude and delegation quality control',
      extraInstructions: '',
      agentSlot: 2,
      supervisorOnly: true,
      monitorHandoff: true,
      enabled: true,
    },
    {
      id: 'C',
      cliType: 'gemini',
      ownership: 'electron/** runtime, process, IPC',
      deliverable: 'Core runtime behavior and launch stability',
      extraInstructions: '',
      agentSlot: 3,
      supervisorOnly: false,
      monitorHandoff: true,
      enabled: true,
    },
    {
      id: 'D',
      cliType: 'openclaw',
      ownership: 'src/** UI, state, component wiring',
      deliverable: 'Frontend behavior and UX consistency',
      extraInstructions: '',
      agentSlot: 4,
      supervisorOnly: false,
      monitorHandoff: true,
      enabled: true,
    },
    {
      id: 'E',
      cliType: 'nanoclaw',
      ownership: 'tests/**, scripts/** verification tooling',
      deliverable: 'Tests, regressions, release validation evidence',
      extraInstructions: '',
      agentSlot: 5,
      supervisorOnly: false,
      monitorHandoff: true,
      enabled: false,
    },
  ];
}

export function getCoSupervisorStatus(lanes: LaneDefinition[]): CoSupervisorStatus {
  const activeSupervisors = lanes.filter((lane) => lane.enabled && lane.supervisorOnly);
  const hasClaude = activeSupervisors.some((lane) => lane.cliType === 'claude');
  const hasCodex = activeSupervisors.some((lane) => lane.cliType === 'codex');
  const missing: Array<'claude' | 'codex'> = [];
  if (!hasClaude) missing.push('claude');
  if (!hasCodex) missing.push('codex');
  return {
    ok: missing.length === 0,
    missing,
  };
}

export function enforceClaudeCodexCoSupervisors(lanes: LaneDefinition[]): LaneDefinition[] {
  const next = lanes.map((lane) => ({ ...lane }));
  const laneAIndex = next.findIndex((lane) => normalizeLaneId(lane.id) === 'A');

  const claudeLane: LaneDefinition = {
    id: 'A',
    cliType: 'claude',
    ownership: 'AGENT_HANDOFF.md, lane coordination, verification gates',
    deliverable: 'Co-supervisor planning with Codex and final go/no-go decisions',
    extraInstructions: '',
    agentSlot: 1,
    supervisorOnly: true,
    monitorHandoff: true,
    enabled: true,
  };
  const codexLane: LaneDefinition = {
    id: 'B',
    cliType: 'codex',
    ownership: 'AGENT_HANDOFF.md, technical challenge review, task routing',
    deliverable: 'Co-supervisor validation with Claude and delegation quality control',
    extraInstructions: '',
    agentSlot: 2,
    supervisorOnly: true,
    monitorHandoff: true,
    enabled: true,
  };

  if (laneAIndex >= 0) {
    next[laneAIndex] = {
      ...next[laneAIndex],
      ...claudeLane,
      ownership: next[laneAIndex].ownership || claudeLane.ownership,
      deliverable: next[laneAIndex].deliverable || claudeLane.deliverable,
      extraInstructions: next[laneAIndex].extraInstructions || '',
    };
  } else {
    next.unshift(claudeLane);
  }

  const laneBIndex = next.findIndex((lane) => normalizeLaneId(lane.id) === 'B');
  if (laneBIndex >= 0) {
    next[laneBIndex] = {
      ...next[laneBIndex],
      ...codexLane,
      ownership: next[laneBIndex].ownership || codexLane.ownership,
      deliverable: next[laneBIndex].deliverable || codexLane.deliverable,
      extraInstructions: next[laneBIndex].extraInstructions || '',
    };
  } else {
    const afterAIndex = next.findIndex((lane) => normalizeLaneId(lane.id) === 'A');
    if (afterAIndex >= 0) {
      next.splice(afterAIndex + 1, 0, codexLane);
    } else {
      next.unshift(codexLane);
    }
  }

  return next;
}

export function assignLanesToAgentSlots(lanes: LaneDefinition[], requestedSlots: number): LaneDefinition[] {
  const slotCount = Math.max(1, Math.floor(requestedSlots || 1));
  const enabled = lanes.filter((lane) => lane.enabled);
  const reservedSupervisorSlots = new Set(
    enabled
      .filter((lane) => lane.supervisorOnly)
      .map((lane) => Math.max(1, Math.min(slotCount, Math.floor(lane.agentSlot || 1))))
  );
  const workerSlots = Array.from({ length: slotCount }, (_, index) => index + 1)
    .filter((slot) => !reservedSupervisorSlots.has(slot));
  const workerCycle = workerSlots.length > 0
    ? workerSlots
    : Array.from({ length: slotCount }, (_, index) => index + 1);
  let roundRobinIndex = 0;

  const assigned = lanes.map((lane) => {
    if (!lane.enabled) {
      return {
        ...lane,
        agentSlot: Math.max(1, Math.floor(lane.agentSlot || 1)),
      };
    }

    if (lane.supervisorOnly) {
      return {
        ...lane,
        agentSlot: Math.max(1, Math.min(slotCount, Math.floor(lane.agentSlot || 1))),
      };
    }

    const slot = workerCycle[roundRobinIndex % workerCycle.length];
    roundRobinIndex += 1;

    return {
      ...lane,
      agentSlot: slot,
    };
  });

  return assigned;
}

export function summarizeAgentSlots(lanes: LaneDefinition[]): AgentSlotAssignment[] {
  const bySlot = new Map<number, string[]>();
  for (const lane of lanes) {
    if (!lane.enabled) continue;
    const slot = Math.max(1, Math.floor(lane.agentSlot || 1));
    const group = bySlot.get(slot) || [];
    group.push(normalizeLaneId(lane.id));
    bySlot.set(slot, group);
  }

  return Array.from(bySlot.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([slot, laneIds]) => ({ slot, laneIds }));
}

export function buildLaneKickoffPrompt(lane: LaneDefinition, context: LanePlanContext): string {
  const laneId = normalizeLaneId(lane.id);
  const activeLanes = context.lanes.filter((entry) => entry.enabled);
  const laneMap = activeLanes
    .map((entry) => {
      const id = normalizeLaneId(entry.id);
      const slot = Math.max(1, Math.floor(entry.agentSlot || 1));
      const role = entry.supervisorOnly ? 'supervisor' : 'worker';
      return `- Lane ${id}: ${entry.cliType} (Agent ${slot}, ${role}) owns ${entry.ownership || '(ownership not defined)'}`;
    })
    .join('\n');
  const otherLanes = activeLanes
    .filter((entry) => normalizeLaneId(entry.id) !== laneId)
    .map((entry) => normalizeLaneId(entry.id))
    .join(', ');
  const collisionGuard = otherLanes
    ? `Do not edit files owned by lanes: ${otherLanes}.`
    : 'No parallel lanes are active.';

  const extra = lane.extraInstructions.trim();
  const extraSection = extra ? `\nExtra Lane Instructions:\n${extra}\n` : '';
  const slot = Math.max(1, Math.floor(lane.agentSlot || 1));
  const slotLanes = activeLanes
    .filter((entry) => Math.max(1, Math.floor(entry.agentSlot || 1)) === slot)
    .map((entry) => normalizeLaneId(entry.id))
    .join(', ');
  const monitorPolicy = lane.monitorHandoff
    ? 'Monitor AGENT_HANDOFF.md for updates at least every 2-3 minutes and immediately adopt newly assigned work for your slot.'
    : 'Monitor AGENT_HANDOFF.md when requested by supervisor.';
  const coSupervisorLanes = activeLanes.filter(
    (entry) => entry.supervisorOnly && (entry.cliType === 'claude' || entry.cliType === 'codex')
  );
  const isCoSupervisor = lane.supervisorOnly
    && (lane.cliType === 'claude' || lane.cliType === 'codex')
    && coSupervisorLanes.length >= 2;
  const coSupervisorPolicy = isCoSupervisor
    ? [
        'Claude+Codex co-supervisor protocol:',
        '- Jointly plan and assign tasks across CLIs/models using current context/token budgets.',
        '- Each supervisor drafts one independent COA before discussion.',
        '- Score COAs on correctness, risk, context-window fit, and execution cost.',
        '- Challenge each other before finalizing a course of action (COA).',
        '- Do not accept a proposal just because it was first; require cross-check or quick verification.',
        '- If disagreement remains, run a fast A/B validation and choose the best evidence-backed option.',
        '- Merge the best parts of both COAs into one final plan, then delegate.',
        '- Finalize collision-safe lane ownership before delegating to worker lanes.',
      ].join('\n')
    : '';
  const supervisorPolicy = lane.supervisorOnly
    ? [
        'Supervisor lane policy:',
        '- Do not code by default.',
        '- Focus on lane assignment, progress checks, validation, and conflict prevention.',
        '- Reassign lanes when blockers appear and require all workers to update AGENT_HANDOFF.md.',
      ].join('\n')
    : 'Worker lane policy: code and validate only within your lane ownership.';

  return [
    `You are Lane ${laneId} (${lane.cliType}) in a coordinated multi-agent run.`,
    '',
    `Global objective: ${context.objective || 'Complete the requested implementation and verification work.'}`,
    `Working directory: ${context.workingDir}`,
    `Read handoff first: ${context.handoffFile}`,
    '',
    'Lane assignments:',
    laneMap,
    '',
    `Assigned agent slot: Agent ${slot}`,
    `Your agent slot lanes: ${slotLanes || laneId}`,
    `Your lane ownership: ${lane.ownership || '(ownership not defined)'}`,
    `Your expected deliverable: ${lane.deliverable || 'Deliver scoped implementation updates.'}`,
    '',
    `Collision policy: ${collisionGuard}`,
    'If a required change crosses lane boundaries, stop and request coordination.',
    monitorPolicy,
    supervisorPolicy,
    coSupervisorPolicy,
    'Keep AGENT_HANDOFF.md updated with your lane section, commands, and pass/fail evidence.',
    extraSection,
    'Begin immediately by summarizing your lane plan and then execute.',
  ]
    .join('\n')
    .trim();
}
