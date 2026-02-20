import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../contexts/SessionContext';
import { CLI_CONFIGS, type CLIType } from '../types';
import {
  assignLanesToAgentSlots,
  buildLaneKickoffPrompt,
  defaultLaneDefinitions,
  normalizeLaneId,
  summarizeAgentSlots,
  type LaneDefinition,
} from '../utils/lane-planner';

const STORAGE_KEY = 'lane-orchestrator-v1';

interface LaneOrchestratorProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PersistedLaneConfig {
  objective: string;
  workingDir: string;
  handoffFile: string;
  agentSlots: number;
  lanes: LaneDefinition[];
}

function buildHandoffPath(workingDir: string, handoffFile: string): string {
  const handoff = handoffFile.trim();
  if (!handoff) return 'AGENT_HANDOFF.md';
  if (handoff.includes('/') || handoff.includes('\\')) return handoff;
  const wd = workingDir.trim().replace(/[\\/]+$/, '');
  if (!wd) return handoff;
  const separator = wd.includes('\\') ? '\\' : '/';
  return `${wd}${separator}${handoff}`;
}

function sanitizeLane(lane: LaneDefinition): LaneDefinition {
  return {
    ...lane,
    id: normalizeLaneId(lane.id),
    cliType: lane.cliType || 'claude',
    ownership: String(lane.ownership || '').trim(),
    deliverable: String(lane.deliverable || '').trim(),
    extraInstructions: String(lane.extraInstructions || '').trim(),
    agentSlot: Math.max(1, Math.floor(Number(lane.agentSlot) || 1)),
    supervisorOnly: Boolean(lane.supervisorOnly),
    monitorHandoff: lane.monitorHandoff !== false,
    enabled: Boolean(lane.enabled),
  };
}

export function LaneOrchestrator({ isOpen, onClose }: LaneOrchestratorProps) {
  const { state, activeSessionId, launchLaneSessions } = useSession();
  const activeSession = state.sessions[activeSessionId];

  const [objective, setObjective] = useState('');
  const [workingDir, setWorkingDir] = useState('');
  const [handoffFile, setHandoffFile] = useState('AGENT_HANDOFF.md');
  const [agentSlots, setAgentSlots] = useState(3);
  const [lanes, setLanes] = useState<LaneDefinition[]>(defaultLaneDefinitions());
  const [launching, setLaunching] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;

    const fallbackObjective = 'Implement requested features with no lane collisions and full verification evidence.';
    const fallbackWorkingDir = activeSession?.workingDir || '';
    let loaded: PersistedLaneConfig | null = null;

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        loaded = JSON.parse(raw) as PersistedLaneConfig;
      }
    } catch {
      loaded = null;
    }

    setObjective(loaded?.objective || fallbackObjective);
    setWorkingDir(loaded?.workingDir || fallbackWorkingDir);
    setHandoffFile(loaded?.handoffFile || 'AGENT_HANDOFF.md');
    setAgentSlots(Math.max(1, Math.floor(Number(loaded?.agentSlots) || 3)));
    const nextLanes = Array.isArray(loaded?.lanes) && loaded!.lanes.length > 0
      ? loaded!.lanes.map(sanitizeLane)
      : defaultLaneDefinitions();
    setLanes(nextLanes);
    setStatus('');
    setError('');
  }, [activeSession?.workingDir, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const payload: PersistedLaneConfig = {
      objective,
      workingDir,
      handoffFile,
      agentSlots,
      lanes,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Best effort only.
    }
  }, [agentSlots, handoffFile, isOpen, lanes, objective, workingDir]);

  const activeLanes = useMemo(() => lanes.filter((lane) => lane.enabled).map(sanitizeLane), [lanes]);

  const kickoffPreview = useMemo(() => {
    const handoffPath = buildHandoffPath(workingDir, handoffFile);
    return activeLanes.map((lane) => ({
      lane,
      prompt: buildLaneKickoffPrompt(lane, {
        objective,
        workingDir,
        handoffFile: handoffPath,
        lanes: activeLanes,
      }),
    }));
  }, [activeLanes, handoffFile, objective, workingDir]);
  const slotSummary = useMemo(() => summarizeAgentSlots(activeLanes), [activeLanes]);

  const updateLane = (index: number, patch: Partial<LaneDefinition>) => {
    setLanes((prev) => prev.map((lane, i) => (i === index ? sanitizeLane({ ...lane, ...patch }) : lane)));
  };

  const addLane = () => {
    const nextId = String.fromCharCode(65 + lanes.length);
    setLanes((prev) => ([
      ...prev,
      sanitizeLane({
        id: nextId,
        cliType: 'claude',
        ownership: '',
        deliverable: '',
        extraInstructions: '',
        agentSlot: Math.max(1, Math.min(12, agentSlots)),
        supervisorOnly: false,
        monitorHandoff: true,
        enabled: true,
      }),
    ]));
  };

  const removeLane = (index: number) => {
    setLanes((prev) => prev.filter((_, i) => i !== index));
  };

  const useCurrentWorkingDir = () => {
    if (activeSession?.workingDir) {
      setWorkingDir(activeSession.workingDir);
    }
  };

  const browseWorkingDir = async () => {
    const selected = await window.shell.selectDirectory();
    if (selected) setWorkingDir(selected);
  };

  const autoAssignAgents = () => {
    setLanes((prev) => assignLanesToAgentSlots(prev.map(sanitizeLane), agentSlots));
    setStatus(`Assigned enabled lanes across ${Math.max(1, agentSlots)} agent slot(s).`);
    setError('');
  };

  const handleLaunch = async () => {
    setStatus('');
    setError('');

    if (!objective.trim()) {
      setError('Objective is required.');
      return;
    }
    if (!workingDir.trim()) {
      setError('Working directory is required.');
      return;
    }
    if (activeLanes.length === 0) {
      setError('Enable at least one lane.');
      return;
    }

    const ids = activeLanes.map((lane) => normalizeLaneId(lane.id));
    if (new Set(ids).size !== ids.length) {
      setError('Lane IDs must be unique.');
      return;
    }

    const handoffPath = buildHandoffPath(workingDir, handoffFile);
    setLaunching(true);
    try {
      const created = await launchLaneSessions(
        activeLanes.map((lane) => ({
          lane,
          objective,
          workingDir,
          handoffFile: handoffPath,
          allLanes: activeLanes,
        })),
      );
      setStatus(`Launched ${created.length} lane session(s).`);
    } catch (err) {
      setError(`Failed to launch lanes: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLaunching(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-5xl bg-[#0d1117] border border-[#30363d] rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#30363d]">
          <h2 className="text-lg font-semibold text-[#e6edf3]">Lane Orchestrator</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-[#21262d] rounded transition-colors text-[#8b949e]"
            title="Close"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#e6edf3]">Shared Objective</label>
            <textarea
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              className="w-full h-20 px-3 py-2 bg-[#161b22] border border-[#30363d] rounded text-[#e6edf3] focus:outline-none focus:border-[#60a5fa]"
              placeholder="What all lanes are jointly trying to deliver"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#e6edf3]">Working Directory</label>
              <input
                value={workingDir}
                onChange={(e) => setWorkingDir(e.target.value)}
                className="w-full px-3 py-2 bg-[#161b22] border border-[#30363d] rounded text-[#e6edf3] focus:outline-none focus:border-[#60a5fa]"
                placeholder="C:\\Users\\Blake\\dev\\project"
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={browseWorkingDir}
                  className="px-3 py-1.5 text-xs bg-[#1f2937] hover:bg-[#293548] text-[#e6edf3] rounded transition-colors"
                >
                  Browse
                </button>
                <button
                  onClick={useCurrentWorkingDir}
                  className="px-3 py-1.5 text-xs bg-[#1f2937] hover:bg-[#293548] text-[#e6edf3] rounded transition-colors"
                >
                  Use Active Session Dir
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#e6edf3]">Handoff File</label>
              <input
                value={handoffFile}
                onChange={(e) => setHandoffFile(e.target.value)}
                className="w-full px-3 py-2 bg-[#161b22] border border-[#30363d] rounded text-[#e6edf3] focus:outline-none focus:border-[#60a5fa]"
                placeholder="AGENT_HANDOFF.md"
              />
              <p className="text-xs text-[#8b949e]">
                Absolute or relative path used in lane kickoff prompts.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#e6edf3]">Agent Slots</label>
              <input
                type="number"
                min={1}
                max={12}
                value={agentSlots}
                onChange={(e) => setAgentSlots(Math.max(1, Math.min(12, parseInt(e.target.value || '1', 10))))}
                className="w-full px-3 py-2 bg-[#161b22] border border-[#30363d] rounded text-[#e6edf3] focus:outline-none focus:border-[#60a5fa]"
              />
              <p className="text-xs text-[#8b949e]">
                Use explicit agent slot IDs (Agent 1, Agent 2, ...).
              </p>
            </div>
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#e6edf3]">Auto Assignment</label>
              <button
                onClick={autoAssignAgents}
                className="px-3 py-2 text-xs bg-[#1f2937] hover:bg-[#293548] text-[#e6edf3] rounded transition-colors"
              >
                Auto-Assign Enabled Lanes
              </button>
              <div className="text-xs text-[#8b949e]">
                {slotSummary.length === 0
                  ? 'No active lanes.'
                  : slotSummary.map((entry) => `Agent ${entry.slot}: ${entry.laneIds.join(', ')}`).join(' | ')}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-[#e6edf3]">Lane Assignments</h3>
              <button
                onClick={addLane}
                className="px-3 py-1.5 text-xs bg-[#1f2937] hover:bg-[#293548] text-[#e6edf3] rounded transition-colors"
              >
                Add Lane
              </button>
            </div>

            {lanes.map((lane, index) => (
              <div key={`${lane.id}-${index}`} className="p-4 bg-[#161b22] border border-[#30363d] rounded-lg space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  <label className="flex items-center gap-2 text-sm text-[#e6edf3]">
                    <input
                      type="checkbox"
                      checked={lane.enabled}
                      onChange={() => updateLane(index, { enabled: !lane.enabled })}
                      className="w-4 h-4 rounded bg-[#0d1117] border-[#30363d]"
                    />
                    Enabled
                  </label>
                  <div>
                    <div className="text-xs text-[#8b949e] mb-1">Lane</div>
                    <input
                      value={lane.id}
                      onChange={(e) => updateLane(index, { id: e.target.value })}
                      className="w-full px-2 py-1.5 bg-[#0d1117] border border-[#30363d] rounded text-[#e6edf3] text-sm"
                    />
                  </div>
                  <div>
                    <div className="text-xs text-[#8b949e] mb-1">CLI</div>
                    <select
                      value={lane.cliType}
                      onChange={(e) => updateLane(index, { cliType: e.target.value as CLIType })}
                      className="w-full px-2 py-1.5 bg-[#0d1117] border border-[#30363d] rounded text-[#e6edf3] text-sm"
                    >
                      {Object.entries(CLI_CONFIGS).map(([key, cli]) => (
                        <option key={key} value={key}>{cli.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="text-xs text-[#8b949e] mb-1">Agent Slot</div>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={lane.agentSlot}
                      onChange={(e) => updateLane(index, { agentSlot: Math.max(1, Math.min(12, parseInt(e.target.value || '1', 10))) })}
                      className="w-full px-2 py-1.5 bg-[#0d1117] border border-[#30363d] rounded text-[#e6edf3] text-sm"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      onClick={() => removeLane(index)}
                      disabled={lanes.length <= 1}
                      className="px-2 py-1.5 text-xs bg-[#3b1d24] hover:bg-[#5a2732] disabled:opacity-50 text-[#fda4af] rounded transition-colors"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <label className="flex items-center gap-2 text-[#e6edf3]">
                    <input
                      type="checkbox"
                      checked={lane.supervisorOnly}
                      onChange={() => updateLane(index, { supervisorOnly: !lane.supervisorOnly })}
                      className="w-4 h-4 rounded bg-[#0d1117] border-[#30363d]"
                    />
                    Supervisor lane (coordination/review-only)
                  </label>
                  <label className="flex items-center gap-2 text-[#e6edf3]">
                    <input
                      type="checkbox"
                      checked={lane.monitorHandoff}
                      onChange={() => updateLane(index, { monitorHandoff: !lane.monitorHandoff })}
                      className="w-4 h-4 rounded bg-[#0d1117] border-[#30363d]"
                    />
                    Monitor AGENT_HANDOFF.md continuously
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs text-[#8b949e] mb-1">Ownership Scope (anti-collision)</div>
                    <input
                      value={lane.ownership}
                      onChange={(e) => updateLane(index, { ownership: e.target.value })}
                      className="w-full px-2 py-1.5 bg-[#0d1117] border border-[#30363d] rounded text-[#e6edf3] text-sm"
                      placeholder="electron/**, src/components/**"
                    />
                  </div>
                  <div>
                    <div className="text-xs text-[#8b949e] mb-1">Deliverable</div>
                    <input
                      value={lane.deliverable}
                      onChange={(e) => updateLane(index, { deliverable: e.target.value })}
                      className="w-full px-2 py-1.5 bg-[#0d1117] border border-[#30363d] rounded text-[#e6edf3] text-sm"
                      placeholder="Implement session launch IPC and tests"
                    />
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#8b949e] mb-1">Extra Lane Instructions</div>
                  <textarea
                    value={lane.extraInstructions}
                    onChange={(e) => updateLane(index, { extraInstructions: e.target.value })}
                    className="w-full h-16 px-2 py-1.5 bg-[#0d1117] border border-[#30363d] rounded text-[#e6edf3] text-sm"
                    placeholder="Any lane-specific constraints"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-medium text-[#e6edf3]">Kickoff Prompt Preview</h3>
            <div className="space-y-2">
              {kickoffPreview.map(({ lane, prompt }) => (
                <details key={`preview-${lane.id}`} className="bg-[#11161d] border border-[#2d3748] rounded">
                  <summary className="px-3 py-2 text-sm text-[#93c5fd] cursor-pointer">
                    Lane {lane.id} ({CLI_CONFIGS[lane.cliType]?.name || lane.cliType})
                  </summary>
                  <pre className="px-3 pb-3 text-xs whitespace-pre-wrap text-[#cbd5e1]">{prompt}</pre>
                </details>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[#30363d] flex items-center justify-between gap-3">
          <div>
            {error && <div className="text-xs text-red-400">{error}</div>}
            {status && <div className="text-xs text-green-400">{status}</div>}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm text-[#8b949e] hover:text-[#e6edf3] hover:bg-[#21262d] rounded transition-colors"
            >
              Close
            </button>
            <button
              onClick={handleLaunch}
              disabled={launching}
              className="px-4 py-2 text-sm bg-[#238636] text-white rounded hover:bg-[#2ea043] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {launching ? 'Launching...' : 'Launch Lanes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
