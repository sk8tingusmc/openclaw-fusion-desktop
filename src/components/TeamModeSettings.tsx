import { Fragment, useState, useEffect } from 'react';
import { CLI_CONFIGS, type CLIType } from '../types';

interface TeamConfig {
  supervisor: CLIType | null;
  customInjection: string;
  enabled: boolean;
  consultCLIs: Record<CLIType, boolean>;
  cliTimeout: number;
  minEffortMinutes: number;
  handoffThreshold: number;
}

interface TeamModeSettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

const CLI_ACCENT_COLORS: Record<string, string> = {
  claude: '#60a5fa',
  gemini: '#a855f7',
  codex: '#22c55e',
  copilot: '#f97316',
  qwen: '#ec4899',
  llm: '#10b981',
  openclaw: '#06b6d4',
  nanoclaw: '#84cc16',
};

const buildDefaultConsultCLIs = (): Record<CLIType, boolean> => {
  const defaults: Record<CLIType, boolean> = {} as Record<CLIType, boolean>;
  for (const cliType of Object.keys(CLI_CONFIGS)) {
    defaults[cliType as CLIType] = true;
  }
  return defaults;
};

const buildDefaultConfig = (): TeamConfig => ({
  supervisor: null,
  customInjection: '',
  enabled: false,
  consultCLIs: buildDefaultConsultCLIs(),
  cliTimeout: 120,
  minEffortMinutes: 0,
  handoffThreshold: 80,
});

export function TeamModeSettings({ isOpen, onClose }: TeamModeSettingsProps) {
  const [config, setConfig] = useState<TeamConfig>(() => buildDefaultConfig());
  const [liveSupervisor, setLiveSupervisor] = useState<CLIType | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Load config on mount
  useEffect(() => {
    if (isOpen) {
      loadConfig();
    }
  }, [isOpen]);

  const loadConfig = async () => {
    try {
      setLoading(true);
      const loaded = await window.store.getTeamConfig();
      const defaults = buildDefaultConfig();
      // Use live supervisor from electron-store as source of truth
      const currentSupervisor = await window.store.getCurrentSupervisor();
      setLiveSupervisor(currentSupervisor as CLIType | null);

      if (loaded) {
        // Merge consultCLIs with supervisor for display (supervisor shows as checked)
        const displayConsultCLIs = { ...defaults.consultCLIs, ...(loaded.consultCLIs || {}) };
        if (currentSupervisor) {
          displayConsultCLIs[currentSupervisor as CLIType] = true;
        }

        setConfig({
          supervisor: (currentSupervisor as CLIType) || null,
          customInjection: loaded.customInjection || defaults.customInjection,
          enabled: loaded.enabled || defaults.enabled,
          consultCLIs: displayConsultCLIs,
          cliTimeout: loaded.cliTimeout || defaults.cliTimeout,
          minEffortMinutes: loaded.minEffortMinutes || defaults.minEffortMinutes,
          handoffThreshold: loaded.handoffThreshold || defaults.handoffThreshold,
        });
      } else {
        setConfig(defaults);
      }
    } catch (err) {
      console.error('Failed to load team config:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);

      const currentSupervisor = liveSupervisor;
      const newSupervisor = config.supervisor;

      // Build consultCLIs for DB: exclude the supervisor (can't consult itself)
      const dbConsultCLIs = { ...config.consultCLIs };
      if (newSupervisor) {
        dbConsultCLIs[newSupervisor] = false;
      }

      // Save config to DB first (so file generation picks up new settings)
      await window.store.setTeamConfig({
        ...config,
        consultCLIs: dbConsultCLIs,
      });

      // Handle supervisor changes
      if (currentSupervisor !== newSupervisor) {
        // Remove team mode from old supervisor's file
        if (currentSupervisor) {
          const oldSession = await window.store.getSession(currentSupervisor);
          if (oldSession?.workingDir) {
            await window.shell.setTeamModeFile(oldSession.workingDir, false, currentSupervisor);
          }
        }

        // Set up new supervisor and create instruction file
        if (newSupervisor) {
          const newSession = await window.store.getSession(newSupervisor);
          if (newSession?.workingDir) {
            await window.shell.setTeamModeFile(newSession.workingDir, true, newSupervisor);
          }
        }
      } else if (newSupervisor) {
        // Same supervisor, regenerate file with updated settings
        const session = await window.store.getSession(newSupervisor);
        if (session?.workingDir) {
          await window.shell.setTeamModeFile(session.workingDir, true, newSupervisor);
        }
      }

      // Notify SessionContext about ALL changes (supervisor + members)
      window.dispatchEvent(new CustomEvent('team-config-changed', {
        detail: {
          supervisor: newSupervisor,
          consultCLIs: dbConsultCLIs,
        },
      }));

      onClose();
    } catch (err) {
      console.error('Failed to save team config:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setConfig(buildDefaultConfig());
  };

  const toggleConsultCLI = (cli: CLIType) => {
    setConfig(prev => ({
      ...prev,
      consultCLIs: {
        ...prev.consultCLIs,
        [cli]: !prev.consultCLIs[cli],
      },
    }));
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      {/* Modal */}
      <div className="relative w-full max-w-2xl bg-[#0d1117] border border-[#30363d] rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#30363d]">
          <h2 className="text-lg font-semibold text-[#e6edf3]">Team Mode Settings</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-[#21262d] rounded transition-colors"
          >
            <svg className="w-5 h-5 text-[#8b949e]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="text-[#8b949e]">Loading configuration...</div>
            </div>
          ) : (
            <>
              {/* Supervisor Selection */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#e6edf3]">
                  Supervisor CLI
                </label>
                <p className="text-xs text-[#8b949e]">
                  Which CLI should be the team coordinator?
                </p>
                <select
                  value={config.supervisor || ''}
                  onChange={(e) => {
                    const newSup = (e.target.value as CLIType) || null;
                    setConfig(prev => {
                      const newConsultCLIs = { ...prev.consultCLIs };
                      // Auto-check the new supervisor in Available Team Members
                      if (newSup) {
                        newConsultCLIs[newSup] = true;
                      }
                      return { ...prev, supervisor: newSup, consultCLIs: newConsultCLIs };
                    });
                  }}
                  className="w-full px-3 py-2 bg-[#161b22] border border-[#30363d] rounded text-[#e6edf3] focus:outline-none focus:border-[#60a5fa]"
                >
                  <option value="">None (Disabled)</option>
                  {Object.entries(CLI_CONFIGS).map(([key, cli]) => (
                    <option key={key} value={key}>
                      {cli.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Consultation Toggles */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#e6edf3]">
                  Available Team Members
                </label>
                <p className="text-xs text-[#8b949e]">
                  Select which CLIs can be consulted by the supervisor
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(CLI_CONFIGS).map(([key, cli]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 px-3 py-2 bg-[#161b22] border border-[#30363d] rounded hover:border-[#484f58] transition-colors cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={config.consultCLIs[key as CLIType]}
                        onChange={() => toggleConsultCLI(key as CLIType)}
                        className="w-4 h-4 rounded bg-[#0d1117] border-[#30363d] text-[#60a5fa] focus:ring-2 focus:ring-[#60a5fa] focus:ring-offset-0"
                      />
                      <span className="text-sm text-[#e6edf3]">
                        {cli.name}
                        {key === config.supervisor && (
                          <span className="text-green-400 ml-1 text-xs">(Supervisor)</span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* CLI Timeout */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#e6edf3]">
                  CLI Consultation Timeout
                  <span className="ml-2 font-normal text-[#60a5fa]">
                    {config.cliTimeout >= 60 ? `${Math.round(config.cliTimeout / 60)} min` : `${config.cliTimeout}s`}
                  </span>
                </label>
                <p className="text-xs text-[#8b949e]">
                  How long to wait for each advisor CLI response before timing out
                </p>
                <input
                  type="range"
                  min={30}
                  max={600}
                  step={30}
                  value={config.cliTimeout}
                  onChange={(e) => setConfig({ ...config, cliTimeout: parseInt(e.target.value) })}
                  className="w-full h-2 bg-[#161b22] rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between text-xs text-[#484f58]">
                  <span>30s</span>
                  <span>5 min</span>
                  <span>10 min</span>
                </div>
              </div>

              {/* Minimum Effort Time */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#e6edf3]">
                  Minimum Effort Time
                  <span className="ml-2 font-normal text-[#60a5fa]">
                    {config.minEffortMinutes === 0
                      ? 'Off'
                      : config.minEffortMinutes >= 60
                        ? `${(config.minEffortMinutes / 60).toFixed(config.minEffortMinutes % 60 ? 1 : 0)} hr`
                        : `${config.minEffortMinutes} min`}
                  </span>
                </label>
                <p className="text-xs text-[#8b949e]">
                  Set a minimum working time for complex tasks. Simple questions are exempt. Set to 0 to disable.
                </p>
                <input
                  type="range"
                  min={0}
                  max={480}
                  step={15}
                  value={config.minEffortMinutes}
                  onChange={(e) => setConfig({ ...config, minEffortMinutes: parseInt(e.target.value) })}
                  className="w-full h-2 bg-[#161b22] rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between text-xs text-[#484f58]">
                  <span>Off</span>
                  <span>4 hr</span>
                  <span>8 hr</span>
                </div>
                {config.minEffortMinutes > 0 && (
                  <p className="text-xs text-yellow-400/80 mt-1">
                    Supervisor will create TIMER.md and ADVISOR_TALLY.md to track effort and consultations
                  </p>
                )}
              </div>

              {/* Supervisor Handoff Threshold */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#e6edf3]">
                  Supervisor Handoff Threshold
                  <span className="ml-2 font-normal text-[#60a5fa]">
                    {config.handoffThreshold}%
                  </span>
                </label>
                <p className="text-xs text-[#8b949e]">
                  Auto-switch to the next team member when supervisor usage reaches this threshold
                </p>
                <input
                  type="range"
                  min={50}
                  max={100}
                  step={5}
                  value={config.handoffThreshold}
                  onChange={(e) => setConfig({ ...config, handoffThreshold: parseInt(e.target.value) })}
                  className="w-full h-2 bg-[#161b22] rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between text-xs text-[#484f58]">
                  <span>50%</span>
                  <span>75%</span>
                  <span>100%</span>
                </div>
              </div>

              {/* Instruction Files Reference */}
              <div className="space-y-3 p-4 bg-[#161b22] border border-[#30363d] rounded-lg">
                <label className="block text-sm font-medium text-[#e6edf3]">
                  Advanced: Instruction Files
                </label>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[#e6edf3]">Instruction file per CLI:</p>
                  <div className="grid grid-cols-2 gap-1 text-xs font-mono">
                    {Object.entries(CLI_CONFIGS)
                      .filter(([, cli]) => cli.instructionFile)
                      .map(([key, cli]) => (
                        <Fragment key={key}>
                          <span style={{ color: CLI_ACCENT_COLORS[key] ?? '#8b949e' }}>{`${cli.name}:`}</span>
                          <span className="text-[#8b949e]">{`<project>/${cli.instructionFile}`}</span>
                        </Fragment>
                      ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[#30363d]">
          <button
            onClick={handleReset}
            className="px-4 py-2 text-sm text-[#8b949e] hover:text-[#e6edf3] hover:bg-[#21262d] rounded transition-colors"
          >
            Reset to Defaults
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm text-[#8b949e] hover:text-[#e6edf3] hover:bg-[#21262d] rounded transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={loading || saving}
              className="px-4 py-2 text-sm bg-[#238636] text-white rounded hover:bg-[#2ea043] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
