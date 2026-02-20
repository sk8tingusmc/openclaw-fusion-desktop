import { useState, useEffect, useCallback } from 'react';
import { ModelTeamSettings } from './ModelTeamSettings';

interface GPUInfo {
  available: boolean;
  name: string;
  vramMB: number;
  driverVersion: string;
  computeCapability: string;
  capable: boolean;
}


interface LocalLLMSettingsProps {
  onClose: () => void;
}

export function LocalLLMSettings({ onClose }: LocalLLMSettingsProps) {
  const [activeTab, setActiveTab] = useState<'models' | 'team' | 'skills'>('models');
  const [gpuInfo, setGpuInfo] = useState<GPUInfo | null>(null);
  const [prereqsInstalled, setPrereqsInstalled] = useState<{ ollamaExists: boolean; llmExists: boolean } | null>(null);
  const [installingPrereqs, setInstallingPrereqs] = useState(false);
  const [loading, setLoading] = useState(true);

  // Load data on mount
  useEffect(() => {
    const loadData = async () => {
      if (!window.localLLM) {
        setLoading(false);
        return;
      }

      try {
        const [gpu, prereqs] = await Promise.all([
          window.localLLM.getGPUInfo(),
          window.localLLM.checkInstalled(),
        ]);

        setGpuInfo(gpu);
        setPrereqsInstalled(prereqs);
      } catch (err) {
        console.error('Failed to load LLM data:', err);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  const handleInstallPrereqs = useCallback(async () => {
    setInstallingPrereqs(true);
    try {
      const result = await window.localLLM?.installPrereqs();
      if (result?.success) {
        const prereqs = await window.localLLM?.checkInstalled();
        if (prereqs) setPrereqsInstalled(prereqs);
      }
    } catch (err) {
      console.error('Failed to install prerequisites:', err);
    } finally {
      setInstallingPrereqs(false);
    }
  }, []);

  const handleRefreshGPU = useCallback(async () => {
    const gpu = await window.localLLM?.refreshGPUInfo();
    if (gpu) {
      setGpuInfo(gpu);
    }
  }, []);

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div className="bg-[#0d1117] rounded-lg shadow-xl p-6 max-w-md">
          <div className="flex items-center gap-3">
            <svg className="w-6 h-6 animate-spin text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            <span className="text-white">Loading Local LLM Settings...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div
        className="bg-[#0d1117] rounded-lg shadow-xl w-full max-w-2xl max-h-[80vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-col border-b border-[#30363d]">
          <div className="flex items-center justify-between px-6 py-4">
            <div className="flex items-center gap-3">
              <svg className="w-6 h-6 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
              </svg>
              <h2 className="text-lg font-semibold text-white">Local LLM Settings</h2>
            </div>
            <button
              onClick={onClose}
              className="p-1 text-[#8b949e] hover:text-white rounded transition-colors"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Tabs */}
          <div className="flex px-6 gap-1">
            <button
              onClick={() => setActiveTab('models')}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'models'
                  ? 'text-emerald-400 border-emerald-400'
                  : 'text-[#8b949e] border-transparent hover:text-[#e6edf3]'
              }`}
            >
              Models
            </button>
            <button
              onClick={() => setActiveTab('team')}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'team'
                  ? 'text-emerald-400 border-emerald-400'
                  : 'text-[#8b949e] border-transparent hover:text-[#e6edf3]'
              }`}
            >
              Team Mode
            </button>
            <button
              onClick={() => setActiveTab('skills')}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'skills'
                  ? 'text-emerald-400 border-emerald-400'
                  : 'text-[#8b949e] border-transparent hover:text-[#e6edf3]'
              }`}
            >
              Skills
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(80vh-120px)] space-y-6">
          {activeTab === 'models' ? (
            <>
          {/* Prerequisites Section */}
          {prereqsInstalled && (!prereqsInstalled.ollamaExists || !prereqsInstalled.llmExists) && (
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <svg className="w-5 h-5 text-yellow-400 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
                </svg>
                <div className="flex-1">
                  <h3 className="text-yellow-400 font-medium">Prerequisites Required</h3>
                  <p className="text-sm text-[#8b949e] mt-1">
                    {!prereqsInstalled.ollamaExists && 'Ollama is not installed. '}
                    {!prereqsInstalled.llmExists && 'LLM CLI is not installed. '}
                    Click below to install automatically.
                  </p>
                  <button
                    onClick={handleInstallPrereqs}
                    disabled={installingPrereqs}
                    className="mt-3 px-4 py-2 bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-400 rounded transition-colors text-sm disabled:opacity-50"
                  >
                    {installingPrereqs ? 'Installing...' : 'Install Prerequisites'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* GPU Information */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-[#8b949e] uppercase tracking-wide">GPU Information</h3>
              <button
                onClick={handleRefreshGPU}
                className="text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                Refresh
              </button>
            </div>
            {gpuInfo ? (
              <div className="bg-[#161b22] rounded-lg p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className={`w-3 h-3 rounded-full ${gpuInfo.capable ? 'bg-emerald-400' : 'bg-red-400'}`} />
                  <span className={`font-medium ${gpuInfo.capable ? 'text-emerald-400' : 'text-red-400'}`}>
                    {gpuInfo.capable ? 'GPU Capable' : 'GPU Not Capable'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="text-[#484f58]">GPU:</span>
                    <span className="text-white ml-2">{gpuInfo.name || 'Unknown'}</span>
                  </div>
                  <div>
                    <span className="text-[#484f58]">VRAM:</span>
                    <span className="text-white ml-2">{gpuInfo.vramMB ? `${Math.round(gpuInfo.vramMB / 1024)}GB` : 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[#484f58]">Driver:</span>
                    <span className="text-white ml-2">{gpuInfo.driverVersion || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[#484f58]">Compute:</span>
                    <span className="text-white ml-2">{gpuInfo.computeCapability || 'N/A'}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-[#161b22] rounded-lg p-4 text-[#484f58] text-center">
                No GPU information available
              </div>
            )}
          </div>
          </>
          ) : activeTab === 'team' ? (
            <ModelTeamSettings />
          ) : (
            <SkillSettings />
          )}
        </div>
      </div>
    </div>
  );
}

// Skill Settings Component
function SkillSettings() {
  const [settings, setSettings] = useState<{
    autoRouteSkills: boolean;
    autoConfirmDelay: number;
    enabledSkills: string[];
  } | null>(null);

  const availableSkills = [
    { name: 'brainstorming', label: 'Brainstorming', icon: '💡', description: 'Explore design alternatives' },
    { name: 'systematic-debugging', label: 'Systematic Debugging', icon: '🔍', description: 'Methodically fix issues' },
    { name: 'test-driven-development', label: 'Test-Driven Development', icon: '✅', description: 'Write tests first' },
    { name: 'writing-plans', label: 'Writing Plans', icon: '📋', description: 'Create implementation plans' },
    { name: 'verification-before-completion', label: 'Verification', icon: '✓', description: 'Verify work before completion' },
  ];

  useEffect(() => {
    const loadSettings = async () => {
      const s = await (window.localLLM as any)?.getSkillSettings?.();
      if (s) setSettings(s);
    };
    loadSettings();
  }, []);

  const handleToggleSkill = async (skillName: string) => {
    if (!settings) return;

    const newEnabledSkills = settings.enabledSkills.includes(skillName)
      ? settings.enabledSkills.filter(s => s !== skillName)
      : [...settings.enabledSkills, skillName];

    const newSettings = { ...settings, enabledSkills: newEnabledSkills };
    setSettings(newSettings);
    await (window.localLLM as any)?.setSkillSettings?.(newSettings);
  };

  const handleToggleAutoRoute = async () => {
    if (!settings) return;
    const newSettings = { ...settings, autoRouteSkills: !settings.autoRouteSkills };
    setSettings(newSettings);
    await (window.localLLM as any)?.setSkillSettings?.(newSettings);
  };

  const handleDelayChange = async (delay: number) => {
    if (!settings) return;
    const newSettings = { ...settings, autoConfirmDelay: delay };
    setSettings(newSettings);
    await (window.localLLM as any)?.setSkillSettings?.(newSettings);
  };

  if (!settings) {
    return (
      <div className="flex items-center justify-center py-8">
        <svg className="w-6 h-6 animate-spin text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h3 className="text-lg font-medium text-white mb-2">Skill Invocation</h3>
        <p className="text-sm text-[#8b949e]">
          Automatically detect when models request Claude Code skills and route execution
        </p>
      </div>

      {/* Auto-routing Toggle */}
      <div className="bg-[#161b22] rounded-lg p-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-white font-medium">Auto-Route Skills</h4>
            <p className="text-sm text-[#8b949e] mt-1">
              Automatically switch to Claude Code when skills are detected
            </p>
          </div>
          <button
            onClick={handleToggleAutoRoute}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              settings.autoRouteSkills ? 'bg-emerald-500' : 'bg-[#30363d]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                settings.autoRouteSkills ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Auto-confirm Delay */}
      {settings.autoRouteSkills && (
        <div className="bg-[#161b22] rounded-lg p-4">
          <h4 className="text-white font-medium mb-3">Auto-Confirm Delay</h4>
          <p className="text-sm text-[#8b949e] mb-3">
            Time before automatically executing skill (0 = require manual confirmation)
          </p>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="0"
              max="10000"
              step="1000"
              value={settings.autoConfirmDelay}
              onChange={(e) => handleDelayChange(Number(e.target.value))}
              className="flex-1"
            />
            <span className="text-white font-mono text-sm w-16">
              {settings.autoConfirmDelay === 0 ? 'Manual' : `${settings.autoConfirmDelay / 1000}s`}
            </span>
          </div>
        </div>
      )}

      {/* Enabled Skills */}
      <div className="bg-[#161b22] rounded-lg p-4">
        <h4 className="text-white font-medium mb-3">Enabled Skills</h4>
        <p className="text-sm text-[#8b949e] mb-4">
          Select which skills can be auto-routed to Claude Code
        </p>
        <div className="space-y-2">
          {availableSkills.map((skill) => (
            <label
              key={skill.name}
              className="flex items-center gap-3 p-3 bg-[#0d1117] rounded-lg cursor-pointer hover:bg-[#21262d] transition-colors"
            >
              <input
                type="checkbox"
                checked={settings.enabledSkills.includes(skill.name)}
                onChange={() => handleToggleSkill(skill.name)}
                className="w-4 h-4 text-emerald-500 bg-[#21262d] border-[#30363d] rounded focus:ring-emerald-500"
              />
              <span className="text-2xl">{skill.icon}</span>
              <div className="flex-1">
                <div className="text-white font-medium">{skill.label}</div>
                <div className="text-xs text-[#8b949e]">{skill.description}</div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Info */}
      <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
        <div className="flex items-start gap-3">
          <svg className="w-5 h-5 text-blue-400 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="text-sm text-blue-300">
            <strong>How it works:</strong> When any CLI detects skill keywords (like "I should use brainstorming" or "/debug"),
            the system will automatically switch to Claude Code and invoke the skill with context from the original request.
            Requires Team Mode to be enabled.
          </div>
        </div>
      </div>
    </div>
  );
}
