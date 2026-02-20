import { useState, useRef, useEffect, useCallback } from 'react';
import { useSession } from '../contexts/SessionContext';
import { SkillInvocationModal } from './SkillInvocationModal';

interface GPUInfo {
  available: boolean;
  name: string;
  vramMB: number;
  driverVersion: string;
  computeCapability: string;
  capable: boolean;
}

interface OllamaModel {
  name: string;
  size: string;
  modified: string;
  digest: string;
}

interface ModelRecommendation {
  name: string;
  displayName: string;
  description: string;
  minVRAM: number;
  size: string;
  installed: boolean;
}

interface LLMSessionContext {
  sessionId: string;
  modelName: string;
  estimatedTokens: number;
  contextLimit: number;
  percentUsed: number;
}

type SkillName = 'brainstorming' | 'systematic-debugging' | 'test-driven-development' | 'writing-plans' | 'verification-before-completion';

interface SkillDetectionEvent {
  sessionId: string;
  cliType: CLIType;
  skill: SkillName;
  context: string;
}

export function LLMFooter() {
  const hookContext = useSession();
  const { resetSession } = hookContext;
  const sessions = 'sessions' in hookContext ? (hookContext as any).sessions : {};
  const [gpuInfo, setGpuInfo] = useState<GPUInfo | null>(null);
  const [installedModels, setInstalledModels] = useState<OllamaModel[]>([]);
  const [recommendations, setRecommendations] = useState<ModelRecommendation[]>([]);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [openModelDropdown, setOpenModelDropdown] = useState(false);
  const [openInstallDropdown, setOpenInstallDropdown] = useState(false);
  const [installing, setInstalling] = useState<string | null>(null);
  const [installProgress, setInstallProgress] = useState<string>('');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [teamConfig, setTeamConfig] = useState<any | null>(null);
  const [llmSessionContext, setLLMSessionContext] = useState<LLMSessionContext | null>(null);
  const [handoffInProgress, setHandoffInProgress] = useState(false);
  const [skillInvocation, setSkillInvocation] = useState<{
    isOpen: boolean;
    skill: SkillName;
    context: string;
    sourceCLI: CLIType;
  } | null>(null);
  const [skillSettings, setSkillSettingsState] = useState<{ autoRouteSkills: boolean; autoConfirmDelay: number } | null>(null);

  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const installDropdownRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Load GPU info and models on mount
  useEffect(() => {
    const loadData = async () => {
      if (!window.localLLM) return;

      try {
        const llm = window.localLLM as any;
        const [gpu, models, recs, selected, config, settings] = await Promise.all([
          llm.getGPUInfo(),
          llm.getModels(),
          llm.getRecommendations(),
          llm.getSelectedModel(),
          llm.getModelTeamConfig(),
          llm.getSkillSettings(),
        ]);

        setGpuInfo(gpu);
        setInstalledModels(models);
        setRecommendations(recs);
        setSelectedModel(selected || (models.length > 0 ? models[0].name : null));
        setTeamConfig(config);
        setSkillSettingsState(settings);
      } catch (err) {
        console.error('Failed to load LLM data:', err);
      }
    };

    loadData();

    // Listen for pull progress — strip ANSI escape codes from ollama output
    const cleanupProgress = window.localLLM?.onPullProgress((modelName, progress) => {
      if (modelName === installing) {
        // Strip ANSI escape codes and carriage returns
        const clean = progress.replace(/\x1b\[[0-9;]*[a-zA-Z]|\r/g, '').trim();
        // Extract percentage if present (e.g., "pulling abc123... 42%")
        const pctMatch = clean.match(/(\d+)%/);
        setInstallProgress(pctMatch ? `${pctMatch[1]}%` : (clean.slice(0, 30) || 'Installing...'));
      }
    });

    // Listen for skill detection
    const cleanupSkill = (window.localLLM as any)?.onSkillDetected?.((event: SkillDetectionEvent) => {
      setSkillInvocation({
        isOpen: true,
        skill: event.skill,
        context: event.context,
        sourceCLI: event.cliType,
      });
    });

    return () => {
      cleanupProgress?.();
      cleanupSkill?.();
    };
  }, [installing]);

  // Poll session context when team mode is enabled
  useEffect(() => {
    if (!teamConfig?.enabled) return;

    const llmSession = sessions.llm;
    if (!llmSession?.sessionId) return;

    const pollContext = async () => {
      try {
        const context = await (window.localLLM as any).getSessionContext(llmSession.sessionId!);
        setLLMSessionContext(context);

        // Auto-handoff if threshold reached
        if (context.percentUsed >= teamConfig.contextHandoffThreshold && !handoffInProgress) {
          handleAutoHandoff(llmSession.sessionId!);
        }
      } catch (err) {
        console.error('Failed to get session context:', err);
      }
    };

    const interval = setInterval(pollContext, 5000); // Poll every 5 seconds
    pollContext(); // Initial poll

    return () => clearInterval(interval);
  }, [teamConfig, sessions.llm, handoffInProgress]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as Node)) {
        setOpenModelDropdown(false);
      }
      if (installDropdownRef.current && !installDropdownRef.current.contains(e.target as Node)) {
        setOpenInstallDropdown(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectModel = useCallback(async (modelName: string) => {
    setOpenModelDropdown(false);
    setSelectedModel(modelName);
    await window.localLLM?.setSelectedModel(modelName);
    // Reset session to use the new model
    await resetSession('llm');
  }, [resetSession]);

  const handleInstallModel = useCallback(async (modelName: string) => {
    setOpenInstallDropdown(false);
    setInstalling(modelName);
    setInstallProgress('Starting...');

    try {
      const result = await window.localLLM?.pullModel(modelName);
      if (result?.success) {
        // Refresh models list
        const [models, recs] = await Promise.all([
          window.localLLM!.getModels(),
          window.localLLM!.getRecommendations(),
        ]);
        setInstalledModels(models);
        setRecommendations(recs);
        setSelectedModel(modelName);
        await window.localLLM?.setSelectedModel(modelName);
      }
    } catch (err) {
      console.error('Failed to install model:', err);
    } finally {
      setInstalling(null);
      setInstallProgress('');
    }
  }, []);

  const handleDeleteModel = useCallback(async (modelName: string) => {
    if (!confirm(`Delete model "${modelName}"? This cannot be undone.`)) return;

    try {
      const result = await window.localLLM?.deleteModel(modelName);
      if (result?.success) {
        // Refresh models list
        const [models, recs] = await Promise.all([
          window.localLLM!.getModels(),
          window.localLLM!.getRecommendations(),
        ]);
        setInstalledModels(models);
        setRecommendations(recs);
        if (selectedModel === modelName && models.length > 0) {
          setSelectedModel(models[0].name);
          await window.localLLM?.setSelectedModel(models[0].name);
        }
      }
    } catch (err) {
      console.error('Failed to delete model:', err);
    }
  }, [selectedModel]);

  const handleRefreshGPU = useCallback(async () => {
    const gpu = await window.localLLM?.refreshGPUInfo();
    if (gpu) {
      setGpuInfo(gpu);
      // Also refresh recommendations
      const recs = await window.localLLM?.getRecommendations();
      if (recs) setRecommendations(recs);
    }
  }, []);

  const handleAutoHandoff = useCallback(async (sessionId: string) => {
    if (handoffInProgress) return;

    setHandoffInProgress(true);
    try {
      const result = await (window.localLLM as any).requestHandoff(sessionId);
      if (result.success) {
        // Reset session with new model
        await resetSession('llm');
        setSelectedModel(result.nextModel || null);
      } else {
        console.error('Auto-handoff failed:', result.error);
      }
    } catch (err) {
      console.error('Failed to perform handoff:', err);
    } finally {
      setHandoffInProgress(false);
    }
  }, [handoffInProgress, resetSession]);

  const handleManualHandoff = useCallback(async () => {
    const llmSession = sessions.llm;
    if (!llmSession?.sessionId) return;

    setHandoffInProgress(true);
    try {
      const result = await (window.localLLM as any).requestHandoff(llmSession.sessionId);
      if (result.success) {
        await resetSession('llm');
        setSelectedModel(result.nextModel || null);
      } else {
        alert(`Handoff failed: ${result.error}`);
      }
    } catch (err) {
      console.error('Failed to perform handoff:', err);
      alert('Failed to perform handoff');
    } finally {
      setHandoffInProgress(false);
    }
  }, [sessions.llm, resetSession]);

  const handleSkillConfirm = useCallback(async () => {
    if (!skillInvocation) return;

    try {
      const result = await (window.localLLM as any).invokeSkill(
        skillInvocation.skill,
        skillInvocation.context,
        skillInvocation.sourceCLI
      );

      if (result.success) {
      } else {
        alert(`Skill invocation failed: ${result.error}`);
      }
    } catch (err) {
      console.error('Failed to invoke skill:', err);
      alert('Failed to invoke skill');
    } finally {
      setSkillInvocation(null);
    }
  }, [skillInvocation]);

  const handleSkillCancel = useCallback(() => {
    setSkillInvocation(null);
  }, []);

  // Uninstalled recommended models
  const availableToInstall = recommendations.filter(r => !r.installed);

  if (!gpuInfo?.capable) {
    return (
      <div className="border-t px-4 py-2 bg-[#0d1117] border-[#21262d]">
        <div className="flex items-center justify-center gap-4 text-[#8b949e] text-sm">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
          </svg>
          <span>No GPU available for local LLM inference</span>
          {gpuInfo && <span className="text-xs">({gpuInfo.name})</span>}
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Skill Invocation Modal */}
      {skillInvocation && (
        <SkillInvocationModal
          isOpen={skillInvocation.isOpen}
          skillName={skillInvocation.skill}
          context={skillInvocation.context}
          onConfirm={handleSkillConfirm}
          onCancel={handleSkillCancel}
          autoConfirmDelay={skillSettings?.autoConfirmDelay || 5000}
        />
      )}

      <div className="border-t px-4 py-2 bg-[#0d1117] border-[#21262d]">
        <div className="flex items-center justify-center gap-4 flex-wrap">
        {/* GPU Info */}
        <div className="flex items-center gap-2 text-sm text-[#8b949e]" title={`Driver: ${gpuInfo.driverVersion}`}>
          <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
          </svg>
          <span className="text-emerald-400">{gpuInfo.name}</span>
          <span className="text-xs">({Math.round(gpuInfo.vramMB / 1024)}GB VRAM)</span>
        </div>

        {/* Divider */}
        <div className="h-4 w-px bg-[#30363d]" />

        {/* Team Mode Status */}
        {teamConfig?.enabled && (
          <>
            <div className="flex items-center gap-2 text-sm">
              <svg className="w-4 h-4 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <span className="text-blue-400">Team Mode</span>
              {handoffInProgress && (
                <svg className="w-4 h-4 animate-spin text-yellow-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
              )}
            </div>
            <div className="h-4 w-px bg-[#30363d]" />
          </>
        )}

        {/* Skill Routing Status */}
        {skillSettings?.autoRouteSkills && teamConfig?.enabled && (
          <>
            <div className="flex items-center gap-2 text-sm" title="Auto-routing skills to Claude Code">
              <svg className="w-4 h-4 text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              <span className="text-purple-400">Skills Active</span>
            </div>
            <div className="h-4 w-px bg-[#30363d]" />
          </>
        )}

        {/* Context Usage Meter */}
        {teamConfig?.enabled && llmSessionContext && (
          <>
            <div className="flex items-center gap-2 text-sm">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#8b949e]">Context:</span>
                  <div className="w-24 h-2 bg-[#21262d] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        llmSessionContext.percentUsed >= 90 ? 'bg-red-500' :
                        llmSessionContext.percentUsed >= 70 ? 'bg-yellow-500' :
                        'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(llmSessionContext.percentUsed, 100)}%` }}
                    />
                  </div>
                  <span className="text-xs text-[#8b949e]">{Math.round(llmSessionContext.percentUsed)}%</span>
                </div>
                <div className="text-xs text-[#484f58]">
                  {llmSessionContext.estimatedTokens.toLocaleString()} / {llmSessionContext.contextLimit.toLocaleString()} tokens
                </div>
              </div>
            </div>
            <div className="h-4 w-px bg-[#30363d]" />
          </>
        )}

        {/* Model Selector */}
        <div className="relative" ref={modelDropdownRef}>
          <button
            onClick={async () => {
              if (!openModelDropdown && window.localLLM) {
                // Refresh model list when opening dropdown
                try {
                  const models = await window.localLLM.getModels();
                  setInstalledModels(models);
                } catch {}
              }
              setOpenModelDropdown(!openModelDropdown);
            }}
            className="flex items-center gap-2 px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 rounded transition-colors text-sm"
            title={selectedModel || 'Select a model'}
            disabled={installedModels.length === 0}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            <span>{selectedModel || 'No models'}</span>
            <svg className={`w-3 h-3 transition-transform ${openModelDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {openModelDropdown && installedModels.length > 0 && (
            <div className="absolute bottom-full left-0 mb-1 w-64 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50">
              <div className="px-4 py-1 text-xs text-[#484f58] uppercase">Installed Models</div>
              {installedModels.map((model) => (
                <div key={model.name} className="flex items-center justify-between px-4 py-2 hover:bg-[#1c2128] group">
                  <button
                    onClick={() => handleSelectModel(model.name)}
                    className={`flex-1 text-left text-sm ${model.name === selectedModel ? 'text-emerald-400' : 'text-[#c9d1d9]'}`}
                  >
                    <div className="font-medium">{model.name}</div>
                    <div className="text-xs text-[#484f58]">{model.size}</div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDeleteModel(model.name); }}
                    className="p-1 text-[#484f58] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Delete model"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Install Model Button */}
        {availableToInstall.length > 0 && (
          <div className="relative" ref={installDropdownRef}>
            <button
              onClick={() => setOpenInstallDropdown(!openInstallDropdown)}
              className="flex items-center gap-2 px-3 py-1 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 rounded transition-colors text-sm"
              title="Install a new model"
              disabled={!!installing}
            >
              {installing ? (
                <>
                  <svg className="w-4 h-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span className="max-w-32 truncate">{installProgress || 'Installing...'}</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  <span>Install Model</span>
                </>
              )}
            </button>

            {openInstallDropdown && !installing && (
              <div className="absolute bottom-full left-0 mb-1 w-80 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50 max-h-64 overflow-y-auto">
                <div className="px-4 py-1 text-xs text-[#484f58] uppercase">Recommended for your GPU</div>
                {availableToInstall.map((model) => (
                  <button
                    key={model.name}
                    onClick={() => handleInstallModel(model.name)}
                    className="w-full px-4 py-2 text-left hover:bg-[#1c2128]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-white">{model.displayName}</span>
                      <span className="text-xs text-[#484f58]">{model.size}</span>
                    </div>
                    <div className="text-xs text-[#8b949e]">{model.description}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Divider */}
        <div className="h-4 w-px bg-[#30363d]" />

        {/* More Options */}
        <div className="relative" ref={moreMenuRef}>
          <button
            onClick={() => setShowMoreMenu(!showMoreMenu)}
            className="flex items-center gap-1 px-2 py-1 text-[#8b949e] hover:text-[#e6edf3] rounded transition-colors text-sm"
            title="More options"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
            </svg>
          </button>

          {showMoreMenu && (
            <div className="absolute bottom-full right-0 mb-1 w-48 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50">
              <button
                onClick={() => { setShowMoreMenu(false); handleRefreshGPU(); }}
                className="w-full px-4 py-2 text-left text-sm text-white hover:bg-[#1c2128] flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Refresh GPU Info
              </button>
              {teamConfig?.enabled && sessions.llm?.sessionId && (
                <button
                  onClick={() => { setShowMoreMenu(false); handleManualHandoff(); }}
                  disabled={handoffInProgress}
                  className="w-full px-4 py-2 text-left text-sm text-white hover:bg-[#1c2128] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                  </svg>
                  Handoff to Next Model
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
    </>
  );
}
