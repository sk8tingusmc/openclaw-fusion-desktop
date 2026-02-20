import { useState, useEffect } from 'react';

type ModelRole = 'primary' | 'code-review' | 'reasoning' | 'coding' | 'fallback';

interface ModelTeamMember {
  modelName: string;
  role: ModelRole;
  contextLimit: number;
  active: boolean;
}

interface ModelTeamConfig {
  enabled: boolean;
  members: ModelTeamMember[];
  contextHandoffThreshold: number;
  routingStrategy: 'sequential' | 'role-based' | 'manual';
  autoSummarize: boolean;
}

const ROLE_OPTIONS: { value: ModelRole; label: string; description: string }[] = [
  { value: 'primary', label: 'Primary', description: 'Default model for general tasks' },
  { value: 'coding', label: 'Coding', description: 'Optimized for code generation' },
  { value: 'reasoning', label: 'Reasoning', description: 'Advanced logical reasoning' },
  { value: 'code-review', label: 'Code Review', description: 'Code analysis and review' },
  { value: 'fallback', label: 'Fallback', description: 'Used when others fail' },
];

const ROUTING_STRATEGIES = [
  { value: 'sequential' as const, label: 'Sequential', description: 'Cycle through models in order' },
  { value: 'role-based' as const, label: 'Role-Based', description: 'Route by task keywords' },
  { value: 'manual' as const, label: 'Manual', description: 'Only switch when requested' },
];

export function ModelTeamSettings() {
  const [config, setConfig] = useState<ModelTeamConfig | null>(null);
  const [installedModels, setInstalledModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    try {
      const llm = window.localLLM as any;
      const [teamConfig, models] = await Promise.all([
        llm.getModelTeamConfig?.(),
        llm.getModels?.(),
      ]);
      setConfig(teamConfig);
      setInstalledModels(models.map((m: any) => m.name));
    } catch (error) {
      console.error('Failed to load model team config:', error);
    } finally {
      setLoading(false);
    }
  };

  const saveConfig = async () => {
    if (!config) return;

    setSaving(true);
    try {
      await (window.localLLM as any).setModelTeamConfig?.(config);
    } catch (error) {
      console.error('Failed to save model team config:', error);
      alert('Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const updateMember = (index: number, updates: Partial<ModelTeamMember>) => {
    if (!config) return;

    const newMembers = [...config.members];
    newMembers[index] = { ...newMembers[index], ...updates };
    setConfig({ ...config, members: newMembers });
  };

  const addMember = () => {
    if (!config) return;

    const newMember: ModelTeamMember = {
      modelName: installedModels[0] || '',
      role: 'primary',
      contextLimit: 8000,
      active: true,
    };
    setConfig({ ...config, members: [...config.members, newMember] });
  };

  const removeMember = (index: number) => {
    if (!config) return;

    const newMembers = config.members.filter((_: any, i: number) => i !== index);
    setConfig({ ...config, members: newMembers });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <svg className="w-6 h-6 animate-spin text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="p-4 text-center text-[#8b949e]">
        Failed to load configuration
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Model Team Configuration</h2>
          <p className="text-[#8b949e] text-sm mt-1">
            Configure multiple models to work together on complex tasks
          </p>
        </div>
        <label className="flex items-center gap-3 cursor-pointer">
          <span className="text-sm text-[#8b949e]">Enable Team Mode</span>
          <div className="relative">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-[#30363d] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
          </div>
        </label>
      </div>

      {config.enabled && (
        <>
          {/* Global Settings */}
          <div className="bg-[#161b22] rounded-lg p-4 space-y-4">
            <h3 className="text-lg font-semibold text-white">Global Settings</h3>

            {/* Routing Strategy */}
            <div>
              <label className="block text-sm font-medium text-[#c9d1d9] mb-2">
                Routing Strategy
              </label>
              <select
                value={config.routingStrategy}
                onChange={(e) => setConfig({ ...config, routingStrategy: e.target.value as any })}
                className="w-full px-3 py-2 bg-[#21262d] text-white rounded border border-[#30363d] focus:border-emerald-500 focus:outline-none"
              >
                {ROUTING_STRATEGIES.map(strategy => (
                  <option key={strategy.value} value={strategy.value}>
                    {strategy.label} - {strategy.description}
                  </option>
                ))}
              </select>
            </div>

            {/* Context Handoff Threshold */}
            <div>
              <label className="block text-sm font-medium text-[#c9d1d9] mb-2">
                Context Handoff Threshold: {config.contextHandoffThreshold}%
              </label>
              <input
                type="range"
                min="50"
                max="95"
                step="5"
                value={config.contextHandoffThreshold}
                onChange={(e) => setConfig({ ...config, contextHandoffThreshold: parseInt(e.target.value) })}
                className="w-full"
              />
              <p className="text-xs text-[#484f58] mt-1">
                Switch to next model when context usage reaches this percentage
              </p>
            </div>

            {/* Auto-Summarize */}
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="autoSummarize"
                checked={config.autoSummarize}
                onChange={(e) => setConfig({ ...config, autoSummarize: e.target.checked })}
                className="w-4 h-4 text-emerald-500 bg-[#21262d] border-[#30363d] rounded focus:ring-emerald-500"
              />
              <label htmlFor="autoSummarize" className="text-sm text-[#c9d1d9]">
                Auto-generate context summary on handoff
              </label>
            </div>
          </div>

          {/* Team Members */}
          <div className="bg-[#161b22] rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Team Members</h3>
              <button
                onClick={addMember}
                className="px-3 py-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm transition-colors"
              >
                + Add Model
              </button>
            </div>

            <div className="space-y-3">
              {config.members.map((member: any, index: number) => (
                <div key={index} className="bg-[#21262d] rounded p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 grid grid-cols-2 gap-3">
                      {/* Model Name */}
                      <div>
                        <label className="block text-xs font-medium text-[#8b949e] mb-1">
                          Model
                        </label>
                        <select
                          value={member.modelName}
                          onChange={(e) => updateMember(index, { modelName: e.target.value })}
                          className="w-full px-2 py-1 bg-[#30363d] text-white rounded border border-[#484f58] focus:border-emerald-500 focus:outline-none text-sm"
                        >
                          {installedModels.map(model => (
                            <option key={model} value={model}>{model}</option>
                          ))}
                        </select>
                      </div>

                      {/* Role */}
                      <div>
                        <label className="block text-xs font-medium text-[#8b949e] mb-1">
                          Role
                        </label>
                        <select
                          value={member.role}
                          onChange={(e) => updateMember(index, { role: e.target.value as ModelRole })}
                          className="w-full px-2 py-1 bg-[#30363d] text-white rounded border border-[#484f58] focus:border-emerald-500 focus:outline-none text-sm"
                        >
                          {ROLE_OPTIONS.map(role => (
                            <option key={role.value} value={role.value}>
                              {role.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Context Limit */}
                      <div>
                        <label className="block text-xs font-medium text-[#8b949e] mb-1">
                          Context Limit (tokens)
                        </label>
                        <input
                          type="number"
                          value={member.contextLimit}
                          onChange={(e) => updateMember(index, { contextLimit: parseInt(e.target.value) })}
                          className="w-full px-2 py-1 bg-[#30363d] text-white rounded border border-[#484f58] focus:border-emerald-500 focus:outline-none text-sm"
                          min="1000"
                          step="1000"
                        />
                      </div>

                      {/* Active */}
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id={`active-${index}`}
                          checked={member.active}
                          onChange={(e) => updateMember(index, { active: e.target.checked })}
                          className="w-4 h-4 text-emerald-500 bg-[#30363d] border-[#484f58] rounded focus:ring-emerald-500"
                        />
                        <label htmlFor={`active-${index}`} className="text-sm text-[#c9d1d9]">
                          Active
                        </label>
                      </div>
                    </div>

                    {/* Remove Button */}
                    <button
                      onClick={() => removeMember(index)}
                      className="p-1 text-[#8b949e] hover:text-red-400 transition-colors"
                      title="Remove model"
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>

                  {/* Role Description */}
                  <p className="text-xs text-[#484f58]">
                    {ROLE_OPTIONS.find(r => r.value === member.role)?.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Save Button */}
          <div className="flex justify-end">
            <button
              onClick={saveConfig}
              disabled={saving}
              className="px-6 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-[#30363d] text-white rounded transition-colors font-medium"
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
