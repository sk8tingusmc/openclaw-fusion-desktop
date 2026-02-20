import { useState, useEffect } from 'react';
import { SessionProvider, useSession } from './contexts/SessionContext';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { TerminalContainer } from './components/Terminal';
import { CommandPalette } from './components/CommandPalette';
import { ThemeSettings } from './components/ThemeSettings';
import { LocalLLMSettings } from './components/LocalLLMSettings';
import { GPUDashboard } from './components/GPUDashboard';
import { ContextTransfer } from './components/ContextTransfer';
import { TeamModeSettings } from './components/TeamModeSettings';
import { ChatPanel } from './components/ChatPanel';
import { LaneOrchestrator } from './components/LaneOrchestrator';

function AppContent() {
  const { activeSessionId, setActiveSession, state, loading } = useSession();
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [themeSettingsOpen, setThemeSettingsOpen] = useState(false);
  const [localLLMSettingsOpen, setLocalLLMSettingsOpen] = useState(false);
  const [gpuDashboardOpen, setGpuDashboardOpen] = useState(false);
  const [contextTransferOpen, setContextTransferOpen] = useState(false);
  const [teamModeSettingsOpen, setTeamModeSettingsOpen] = useState(false);
  const [laneOrchestratorOpen, setLaneOrchestratorOpen] = useState(false);
  const [chatPanelOpen, setChatPanelOpen] = useState(false);

  // Listen for theme settings open event from command palette
  useEffect(() => {
    const handleOpenThemeSettings = () => {
      setThemeSettingsOpen(true);
    };
    window.addEventListener('open-theme-settings', handleOpenThemeSettings);
    return () => window.removeEventListener('open-theme-settings', handleOpenThemeSettings);
  }, []);

  // Listen for local LLM settings open event from command palette
  useEffect(() => {
    const handleOpenLocalLLMSettings = () => {
      setLocalLLMSettingsOpen(true);
    };
    window.addEventListener('open-local-llm-settings', handleOpenLocalLLMSettings);
    return () => window.removeEventListener('open-local-llm-settings', handleOpenLocalLLMSettings);
  }, []);

  // Listen for dashboard and context transfer open events
  useEffect(() => {
    const handleOpenGPU = () => setGpuDashboardOpen(true);
    const handleOpenTransfer = () => setContextTransferOpen(true);
    const handleOpenTeamMode = () => setTeamModeSettingsOpen(true);
    const handleOpenLaneOrchestrator = () => setLaneOrchestratorOpen(true);
    const handleOpenChat = () => setChatPanelOpen(true);
    window.addEventListener('open-gpu-dashboard', handleOpenGPU);
    window.addEventListener('open-context-transfer', handleOpenTransfer);
    window.addEventListener('open-team-mode-settings', handleOpenTeamMode);
    window.addEventListener('open-lane-orchestrator', handleOpenLaneOrchestrator);
    window.addEventListener('open-chat-panel', handleOpenChat);
    return () => {
      window.removeEventListener('open-gpu-dashboard', handleOpenGPU);
      window.removeEventListener('open-context-transfer', handleOpenTransfer);
      window.removeEventListener('open-team-mode-settings', handleOpenTeamMode);
      window.removeEventListener('open-lane-orchestrator', handleOpenLaneOrchestrator);
      window.removeEventListener('open-chat-panel', handleOpenChat);
    };
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+Shift+P: Command Palette
      if (e.ctrlKey && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }
      // Ctrl+Shift+G: GPU Dashboard
      if (e.ctrlKey && e.shiftKey && e.key === 'G') {
        e.preventDefault();
        setGpuDashboardOpen((prev) => !prev);
        return;
      }
      // Ctrl+Shift+T: Context Transfer
      if (e.ctrlKey && e.shiftKey && e.key === 'T') {
        e.preventDefault();
        setContextTransferOpen(true);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Listen for Alt+1-N session switch events from Terminal component
  useEffect(() => {
    const handleSwitchSession = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      const key = customEvent.detail;
      const sessionIndex = parseInt(key) - 1;
      const targetSession = state.sessionOrder[sessionIndex];
      if (targetSession) {
        setActiveSession(targetSession);
      }
    };

    window.addEventListener('switch-cli-shortcut', handleSwitchSession);
    return () => window.removeEventListener('switch-cli-shortcut', handleSwitchSession);
  }, [setActiveSession, state.sessionOrder]);

  // Build sessions map for context transfer
  const sessions = Object.fromEntries(
    Object.keys(state.sessions).map((id) => [
      id,
      {
        sessionId: state.sessions[id]?.sessionId || null,
        isConnected: state.sessions[id]?.isConnected || false,
      },
    ])
  ) as Record<string, { sessionId: string | null; isConnected: boolean }>;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-[#0d1117]">
        <div className="text-[#8b949e] text-sm">Loading sessions...</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-[#0d1117]">
      <Header />

      <main className="flex-1 overflow-hidden">
        {/* Empty state when no sessions exist */}
        {state.sessionOrder.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <div className="text-[#8b949e] text-sm">No sessions</div>
          </div>
        )}

        {/* Session terminals - all rendered but only active one visible */}
        <div className="relative h-full">
          {state.sessionOrder.map((sessionId) => {
            const visible = sessionId === activeSessionId;

            return (
              <div
                key={sessionId}
                className="absolute"
                style={{
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  visibility: visible ? 'visible' : 'hidden',
                  pointerEvents: visible ? 'auto' : 'none',
                }}
              >
                <TerminalContainer sessionId={sessionId} isVisible={visible} />
              </div>
            );
          })}
        </div>
      </main>

      <Footer />

      {/* Command Palette */}
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
      />

      {/* Theme Settings */}
      <ThemeSettings
        isOpen={themeSettingsOpen}
        onClose={() => setThemeSettingsOpen(false)}
      />

      {/* Local LLM Settings */}
      {localLLMSettingsOpen && (
        <LocalLLMSettings
          onClose={() => setLocalLLMSettingsOpen(false)}
        />
      )}

      {/* GPU Dashboard */}
      <GPUDashboard
        isOpen={gpuDashboardOpen}
        onClose={() => setGpuDashboardOpen(false)}
      />

      {/* Context Transfer */}
      <ContextTransfer
        isOpen={contextTransferOpen}
        onClose={() => setContextTransferOpen(false)}
        sessions={sessions}
      />

      {/* Team Mode Settings */}
      <TeamModeSettings
        isOpen={teamModeSettingsOpen}
        onClose={() => setTeamModeSettingsOpen(false)}
      />

      <LaneOrchestrator
        isOpen={laneOrchestratorOpen}
        onClose={() => setLaneOrchestratorOpen(false)}
      />

      {/* Chat Panel */}
      {(() => {
        const activeSession = state.sessions[activeSessionId];
        return (
          <ChatPanel
            isOpen={chatPanelOpen}
            onClose={() => setChatPanelOpen(false)}
            chatSessionId={activeSession?.id ?? null}
            ptySessionId={activeSession?.sessionId ?? null}
            sessionName={activeSession?.name ?? ''}
          />
        );
      })()}
    </div>
  );
}

function App() {
  return (
    <SessionProvider>
      <AppContent />
    </SessionProvider>
  );
}

export default App;
