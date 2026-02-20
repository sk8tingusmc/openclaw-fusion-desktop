import { describe, expect, it } from 'vitest';
import {
  assignLanesToAgentSlots,
  buildLaneKickoffPrompt,
  defaultLaneDefinitions,
  normalizeLaneId,
  summarizeAgentSlots,
  type LanePlanContext,
} from '../../src/utils/lane-planner';

describe('lane-planner', () => {
  it('normalizes lane ids to uppercase safe tokens', () => {
    expect(normalizeLaneId(' lane-a ')).toBe('LANE-A');
    expect(normalizeLaneId('***')).toBe('A');
  });

  it('returns defaults with at least lanes A/B/C', () => {
    const lanes = defaultLaneDefinitions();
    const ids = lanes.map((lane) => lane.id);
    expect(ids).toContain('A');
    expect(ids).toContain('B');
    expect(ids).toContain('C');
  });

  it('builds kickoff prompt with collision guard and handoff path', () => {
    const lanes = defaultLaneDefinitions();
    const laneA = { ...lanes[0], enabled: true };
    const laneB = { ...lanes[1], enabled: true };
    const ctx: LanePlanContext = {
      objective: 'Ship lane orchestration',
      workingDir: 'C:\\Users\\Blake\\dev\\typescript\\ai-cli-switcher\\fusion-app',
      handoffFile: 'C:\\Users\\Blake\\dev\\typescript\\ai-cli-switcher\\AGENT_HANDOFF.md',
      lanes: [laneA, laneB],
    };
    const prompt = buildLaneKickoffPrompt(laneA, ctx);
    expect(prompt).toContain('Lane A');
    expect(prompt).toContain('Do not edit files owned by lanes: B.');
    expect(prompt).toContain(ctx.handoffFile);
    expect(prompt).toContain('Lane assignments:');
  });

  it('assigns enabled lanes to explicit agent slots', () => {
    const lanes = defaultLaneDefinitions().map((lane) => ({ ...lane, enabled: true, supervisorOnly: false }));
    const assigned = assignLanesToAgentSlots(lanes, 2);
    const slotSummary = summarizeAgentSlots(assigned);
    expect(slotSummary.length).toBeGreaterThanOrEqual(2);
    expect(slotSummary[0].laneIds.length).toBeGreaterThan(0);
  });

  it('builds supervisor-specific lane prompt policy when enabled', () => {
    const lanes = defaultLaneDefinitions();
    const lane = {
      ...lanes[0],
      id: 'A',
      enabled: true,
      supervisorOnly: true,
      monitorHandoff: true,
      agentSlot: 1,
    };
    const ctx: LanePlanContext = {
      objective: 'Coordinate multi-agent execution',
      workingDir: 'C:\\Users\\Blake\\dev\\claw-fusion-desktop',
      handoffFile: 'C:\\Users\\Blake\\dev\\claw-fusion-desktop\\AGENT_HANDOFF.md',
      lanes: [lane],
    };
    const prompt = buildLaneKickoffPrompt(lane, ctx);
    expect(prompt).toContain('Supervisor lane policy');
    expect(prompt).toContain('Do not code by default');
    expect(prompt).toContain('Monitor AGENT_HANDOFF.md');
  });

  it('adds claude-codex co-supervisor protocol when both are supervisors', () => {
    const lanes = defaultLaneDefinitions();
    const laneA = { ...lanes[0], id: 'A', cliType: 'claude', supervisorOnly: true, enabled: true, agentSlot: 1 };
    const laneB = { ...lanes[1], id: 'B', cliType: 'codex', supervisorOnly: true, enabled: true, agentSlot: 2 };
    const ctx: LanePlanContext = {
      objective: 'Joint supervision',
      workingDir: 'C:\\Users\\Blake\\dev\\claw-fusion-desktop',
      handoffFile: 'C:\\Users\\Blake\\dev\\claw-fusion-desktop\\AGENT_HANDOFF.md',
      lanes: [laneA, laneB],
    };
    const prompt = buildLaneKickoffPrompt(laneA, ctx);
    expect(prompt).toContain('Claude+Codex co-supervisor protocol');
    expect(prompt).toContain('Challenge each other');
  });
});
