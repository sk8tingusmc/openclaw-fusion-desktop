import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { Terminal } from '@xterm/xterm';
import { CLI_CONFIGS, type CLIType, type Session, type SessionState, type UpdateStatus } from '../types';
import { buildLaneKickoffPrompt, type LaneDefinition } from '../utils/lane-planner';

interface ClaudeUsageData {
  sessionPct: number;
  weeklyPct: number;
  resetTime: string;
  weeklyResetTime: string;
  plan: string;
  error?: string;
}

interface SessionContextType {
  state: SessionState;
  activeSessionId: string;
  loading: boolean;
  recentDirectories: string[];
  teamModeSupervisor: CLIType | null;
  teamMembers: Record<string, boolean>;
  claudeUsage: ClaudeUsageData | null;
  setActiveSession: (sessionId: string) => void;
  getSession: (sessionId: string) => Session;
  updateSession: (sessionId: string, updates: Partial<Session>) => void;
  resetSession: (sessionId: string) => Promise<void>;
  initializeSession: (sessionId: string, terminal: Terminal) => Promise<string>;
  toggleBypassMode: (sessionId: string) => Promise<void>;
  toggleTeamMode: (sessionId: string) => Promise<void>;
  selectProjectDirectory: (sessionId: string) => Promise<void>;
  selectRecentDirectory: (sessionId: string, dir: string) => Promise<void>;
  exportConversation: (sessionId: string) => Promise<void>;
  openLogsDir: () => Promise<void>;
  setTheme: (sessionId: string, theme: string | null) => Promise<void>;
  createSession: () => Promise<string>;
  /** Close the tab for a session (keeps session in DB for later). */
  closeSession: (sessionId: string) => Promise<void>;
  /** Open a DB session as a tab (switch if already open). */
  openSession: (sessionId: string) => Promise<void>;
  /** Switch Claude model. Restarts with --model for new sessions, uses /model for ongoing ones. */
  setModel: (sessionId: string, modelName: string) => Promise<void>;
  /** Permanently delete a session from DB and close its tab. */
  deleteSession: (sessionId: string) => Promise<void>;
  renameSession: (sessionId: string, name: string) => Promise<void>;
  launchLaneSessions: (lanes: LaneLaunchRequest[]) => Promise<string[]>;
}

export interface LaneLaunchRequest {
  lane: LaneDefinition;
  objective: string;
  workingDir: string;
  handoffFile: string;
  allLanes: LaneDefinition[];
}

const SessionContext = createContext<SessionContextType | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>({
    sessions: {},
    activeSessionId: '',
    sessionOrder: [],
    updateStatus: {},
  });
  const [recentDirectories, setRecentDirectories] = useState<string[]>([]);
  const [teamModeSupervisor, setTeamModeSupervisor] = useState<CLIType | null>(null);
  const [teamMembers, setTeamMembers] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [claudeUsage, setClaudeUsage] = useState<ClaudeUsageData | null>(null);

  const dataListenersRef = useRef<Map<string, (data: string) => void>>(new Map());
  const terminalsRef = useRef<Map<string, Terminal>>(new Map());
  const dataBufferRef = useRef<Map<string, string[]>>(new Map());
  const autoReconnectRef = useRef<Map<string, boolean>>(new Map());
  const settingsLoadedRef = useRef<Promise<void> | null>(null);

  // Load persisted chat sessions on mount
  useEffect(() => {
    const loadSettings = async () => {
      if (!window.store) return;

      try {
        // Load chat sessions from database
        let chatSessions = await window.store.getChatSessions();

        // Purge ghost Claude sessions: Claude never started (no resumeSessionId means no PTY session was detected).
        // Keep non-Claude sessions even without resume IDs so multi-CLI lane sessions persist.
        for (const s of chatSessions) {
          if (s.cliType === 'claude' && !s.resumeSessionId) {
            await window.store.deleteChatSession(s.id).catch(() => {});
          }
        }

        // Deduplicate: if multiple sessions share the same resume_session_id,
        // keep the one with a descriptive name (not date-formatted), delete the rest.
        const resumeGroups = new Map<string, typeof chatSessions>();
        for (const s of chatSessions) {
          if (!s.resumeSessionId) continue;
          const group = resumeGroups.get(s.resumeSessionId) || [];
          group.push(s);
          resumeGroups.set(s.resumeSessionId, group);
        }
        const dateNamePattern = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{1,2}:\d{2}\s*(AM|PM)$/i;
        for (const [, group] of resumeGroups) {
          if (group.length <= 1) continue;
          // Prefer the session with a descriptive name (not date-formatted)
          const sorted = [...group].sort((a, b) => {
            const aIsDate = dateNamePattern.test(a.name);
            const bIsDate = dateNamePattern.test(b.name);
            if (aIsDate !== bIsDate) return aIsDate ? 1 : -1; // descriptive names first
            return 0;
          });
          // Keep first (best name), delete the rest
          for (let i = 1; i < sorted.length; i++) {
            await window.store.deleteChatSession(sorted[i].id).catch(() => {});
          }
        }

        // Rename date-named sessions from their JSONL first message
        const remaining = await window.store.getChatSessions();
        for (const s of remaining) {
          if (s.resumeSessionId && dateNamePattern.test(s.name)) {
            try {
              const firstMsg = await window.chat?.getFirstMessage(s.resumeSessionId);
              if (firstMsg) {
                const label = firstMsg.substring(0, 40);
                await window.store.updateChatSession(s.id, { name: label });
              }
            } catch { /**/ }
          }
        }

        // Create a fresh in-memory session for the active tab.
        // NOT written to DB yet — only persisted when Claude starts and session ID is detected.
        const tempId = 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        const now = new Date();
        const tempName = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
          now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

        const loadedSessions: Record<string, Session> = {
          [tempId]: {
            id: tempId,
            cliType: 'claude',
            name: tempName,
            sessionId: null,
            terminal: null,
            isActive: false,
            isConnected: false,
            bypassMode: false,
            workingDir: null,
            theme: null,
            createdAt: Math.floor(Date.now() / 1000),
            role: 'general',
            resumeSessionId: null,
            modelName: null,
          },
        };
        const updateStatus: Record<string, UpdateStatus> = { [tempId]: 'idle' };
        const order: string[] = [tempId];

        const firstId = tempId;

        // Don't set any session as active yet — let the window fully render first.
        // We'll activate the first session after a short delay so fitAddon.fit()
        // gets accurate dimensions and Claude's banner renders full-width.
        setState({
          sessions: loadedSessions,
          activeSessionId: '',
          sessionOrder: order,
          updateStatus,
        });

        stateRef.current = {
          sessions: loadedSessions,
          activeSessionId: '',
          sessionOrder: order,
          updateStatus,
        };

        // Activate the first session after the window has fully painted
        setTimeout(() => {
          if (firstId && loadedSessions[firstId]) {
            loadedSessions[firstId].isActive = true;
          }
          setState(prev => ({
            ...prev,
            sessions: {
              ...prev.sessions,
              ...(firstId ? { [firstId]: { ...prev.sessions[firstId], isActive: true } } : {}),
            },
            activeSessionId: firstId,
          }));
          stateRef.current = {
            ...stateRef.current,
            activeSessionId: firstId,
          };
        }, 300);

        // Load recent directories
        const dirs = await window.store.getRecentDirectories();
        setRecentDirectories(dirs || []);

        // Detect Team Mode supervisor
        const detectedSupervisor = await window.store.detectTeamModeFromFiles();
        setTeamModeSupervisor(detectedSupervisor as CLIType | null);

        // Load team member config
        const teamConfig = await window.store.getTeamConfig();
        if (teamConfig?.consultCLIs) {
          setTeamMembers(teamConfig.consultCLIs);
        }

      } catch (err) {
        console.error('Failed to load session settings:', err);
      } finally {
        setLoading(false);
      }
    };

    settingsLoadedRef.current = loadSettings();
  }, []);

  // Listen for team config changes
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) {
        if ('supervisor' in detail) {
          setTeamModeSupervisor(detail.supervisor || null);
        }
        if (detail.consultCLIs) {
          setTeamMembers(detail.consultCLIs);
        }
      }
    };
    window.addEventListener('team-config-changed', handler);
    return () => window.removeEventListener('team-config-changed', handler);
  }, []);

  // Claude usage monitoring
  useEffect(() => {
    if (!window.claudeUsage) return;
    const cleanup = window.claudeUsage.onUsageUpdate((data) => setClaudeUsage(data));
    window.claudeUsage.startPolling();
    window.claudeUsage.getUsage().then((data) => { if (data) setClaudeUsage(data); });
    return () => { cleanup(); window.claudeUsage.stopPolling(); };
  }, []);

  // Initialization lock
  const initializingRef = useRef<Map<string, Promise<string>>>(new Map());

  // State ref for synchronous access
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Listen for Claude session ID auto-detection.
  // This is the moment a session becomes "real" — we persist to DB here.
  useEffect(() => {
    const cleanup = window.shell.onClaudeSessionDetected(async (chatSessionId: string, claudeSessionId: string, jsonlPath?: string) => {
      const session = stateRef.current.sessions[chatSessionId];
      if (!session) return;

      // Update in-memory state
      setState((prev) => {
        if (!prev.sessions[chatSessionId]) return prev;
        return {
          ...prev,
          sessions: {
            ...prev.sessions,
            [chatSessionId]: { ...prev.sessions[chatSessionId], resumeSessionId: claudeSessionId },
          },
        };
      });

      // Get a good name from the JSONL first message (wait a beat for Claude to write it)
      let label = session.name;
      try {
        await new Promise<void>((r) => setTimeout(r, 2000));
        const firstMsg = await window.chat.getFirstMessage(claudeSessionId);
        if (firstMsg) label = firstMsg.substring(0, 40);
      } catch { /**/ }

      // Persist to DB: if this is a temp session (never written to DB), INSERT.
      // If it already exists in DB (e.g. resumed session), UPDATE.
      const isTemp = chatSessionId.startsWith('temp-');
      try {
        if (isTemp) {
          // First time this session is persisted — create DB row
          const dbSession = await window.store.createChatSession({
            name: label,
            cliType: session.cliType || 'claude',
            workingDir: session.workingDir,
            bypassMode: session.bypassMode,
            resumeSessionId: claudeSessionId,
            jsonlPath: jsonlPath || null,
          } as any);
          // Remap in-memory ID from temp to real DB ID
          setState((prev) => {
            const newSessions = { ...prev.sessions };
            const old = newSessions[chatSessionId];
            if (old) {
              delete newSessions[chatSessionId];
              newSessions[dbSession.id] = { ...old, id: dbSession.id, name: label, resumeSessionId: claudeSessionId };
            }
            const newOrder = prev.sessionOrder.map((id) => id === chatSessionId ? dbSession.id : id);
            const newActive = prev.activeSessionId === chatSessionId ? dbSession.id : prev.activeSessionId;
            const newStatus = { ...prev.updateStatus };
            if (newStatus[chatSessionId]) { newStatus[dbSession.id] = newStatus[chatSessionId]; delete newStatus[chatSessionId]; }
            return { sessions: newSessions, activeSessionId: newActive, sessionOrder: newOrder, updateStatus: newStatus };
          });
        } else {
          // Already in DB — just update resumeSessionId + name
          await window.store.updateChatSession(chatSessionId, { resumeSessionId: claudeSessionId, name: label, jsonlPath: jsonlPath || null } as any);
          setState((prev) => {
            if (!prev.sessions[chatSessionId]) return prev;
            return { ...prev, sessions: { ...prev.sessions, [chatSessionId]: { ...prev.sessions[chatSessionId], name: label, resumeSessionId: claudeSessionId } } };
          });
        }
      } catch (err) {
        console.error('Failed to persist session:', err);
      }
    });
    return cleanup;
  }, []);

  // Set up shell data listener
  useEffect(() => {
    const cleanup = window.shell.onData((sessionId, data) => {
      const listener = dataListenersRef.current.get(sessionId);
      if (listener) {
        listener(data);
      } else {
        const buffer = dataBufferRef.current.get(sessionId) || [];
        buffer.push(data);
        dataBufferRef.current.set(sessionId, buffer);
      }
    });

    return cleanup;
  }, []);

  // Set up shell exit listener with auto-reconnect
  useEffect(() => {
    const cleanup = window.shell.onExit((ptySessionId, exitCode) => {
      // Find which chat session this PTY belongs to
      let exitedSessionId: string | null = null;
      for (const [id, session] of Object.entries(stateRef.current.sessions)) {
        if (session.sessionId === ptySessionId) {
          exitedSessionId = id;
          break;
        }
      }

      // Mark as disconnected
      setState((prev) => {
        const newSessions = { ...prev.sessions };
        for (const [id, session] of Object.entries(newSessions)) {
          if (session.sessionId === ptySessionId) {
            newSessions[id] = {
              ...session,
              isConnected: false,
              sessionId: null,
            };
          }
        }
        return { ...prev, sessions: newSessions };
      });

      // Auto-reconnect if unexpectedly disconnected
      if (exitedSessionId && exitCode !== 0) {
        const terminal = terminalsRef.current.get(exitedSessionId);
        const session = stateRef.current.sessions[exitedSessionId];

        if (terminal && session?.isActive && !autoReconnectRef.current.get(exitedSessionId)) {
          autoReconnectRef.current.set(exitedSessionId, true);
          terminal.writeln(`\x1b[33m[Auto-reconnect] Session ended unexpectedly, reconnecting...\x1b[0m`);

          setTimeout(() => {
            autoReconnectRef.current.delete(exitedSessionId!);
            initializingRef.current.delete(exitedSessionId!);
            setState((prev) => ({
              ...prev,
              sessions: {
                ...prev.sessions,
                [exitedSessionId!]: {
                  ...prev.sessions[exitedSessionId!],
                  sessionId: null,
                  isConnected: false,
                },
              },
            }));
          }, 1000);
        }
      }
    });

    return cleanup;
  }, []);

  // Set up shell error listener
  useEffect(() => {
    const cleanup = window.shell.onError((ptySessionId, error) => {
      console.error(`Shell error for ${ptySessionId}:`, error);
      for (const [id, terminal] of terminalsRef.current) {
        const session = stateRef.current.sessions[id];
        if (session.sessionId === ptySessionId && terminal) {
          terminal.writeln(`\x1b[31mError: ${error}\x1b[0m`);
        }
      }
    });

    return cleanup;
  }, []);

  const setActiveSession = useCallback((sessionId: string) => {
    setState((prev) => {
      const newSessions = { ...prev.sessions };
      for (const key of Object.keys(newSessions)) {
        newSessions[key] = { ...newSessions[key], isActive: key === sessionId };
      }
      return {
        ...prev,
        sessions: newSessions,
        activeSessionId: sessionId,
      };
    });
    // Notify main process - pass cli type for IDE window
    const session = stateRef.current.sessions[sessionId];
    window.app?.setActiveCLI?.(session?.cliType || 'claude');
  }, []);

  const getSession = useCallback(
    (sessionId: string): Session => {
      return state.sessions[sessionId];
    },
    [state.sessions]
  );

  const updateSession = useCallback((sessionId: string, updates: Partial<Session>) => {
    if (updates.terminal) {
      terminalsRef.current.set(sessionId, updates.terminal);
    }
    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: { ...prev.sessions[sessionId], ...updates },
      },
    }));
  }, []);

  const initializeSession = useCallback(
    async (sessionId: string, terminal: Terminal): Promise<string> => {
      const existing = stateRef.current.sessions[sessionId];
      if (existing?.sessionId && existing.isConnected) {
        return existing.sessionId;
      }

      const inflight = initializingRef.current.get(sessionId);
      if (inflight) {
        return inflight;
      }

      terminalsRef.current.set(sessionId, terminal);

      // Register the promise BEFORE any await so concurrent calls see it as inflight
      const initPromise = (async () => {
        try {
          if (settingsLoadedRef.current) {
            await settingsLoadedRef.current;
          }

          const session = stateRef.current.sessions[sessionId];
          const cliType = session?.cliType || 'claude';
          const bypassMode = session?.bypassMode || false;
          const workingDir = session?.workingDir;
          const resumeSessionId = session?.resumeSessionId || undefined;
          const ptySessionId = await window.shell.create(cliType as CLIType, bypassMode, workingDir || undefined, undefined, sessionId, terminal.cols || undefined, terminal.rows || undefined, resumeSessionId);

          const writeToTerminal = (data: string) => {
            try {
              terminal.write(data);
            } catch (err) {
              console.error('Error writing to terminal:', err);
            }
          };

          dataListenersRef.current.set(ptySessionId, writeToTerminal);

          const bufferedData = dataBufferRef.current.get(ptySessionId);
          if (bufferedData && bufferedData.length > 0) {
            setTimeout(() => {
              bufferedData.forEach(data => writeToTerminal(data));
              dataBufferRef.current.delete(ptySessionId);
            }, 100);
          }

          setState((prev) => ({
            ...prev,
            sessions: {
              ...prev.sessions,
              [sessionId]: {
                ...prev.sessions[sessionId],
                sessionId: ptySessionId,
                isConnected: true,
                terminal,
              },
            },
          }));

          return ptySessionId;
        } catch (error) {
          console.error('Failed to create shell:', error);
          terminal.writeln(`\x1b[31mFailed to start shell: ${error}\x1b[0m`);
          throw error;
        }
      })();

      // Register immediately (before awaiting) so concurrent callers get the same promise
      initializingRef.current.set(sessionId, initPromise);

      try {
        return await initPromise;
      } finally {
        initializingRef.current.delete(sessionId);
      }
    },
    []
  );

  const resetSession = useCallback(async (sessionId: string) => {
    const currentSession = stateRef.current.sessions[sessionId];
    const currentPtyId = currentSession?.sessionId;

    if (currentPtyId) {
      await window.shell.kill(currentPtyId);
      dataListenersRef.current.delete(currentPtyId);
      dataBufferRef.current.delete(currentPtyId);
    }

    const terminal = terminalsRef.current.get(sessionId);
    if (terminal) {
      terminal.reset();
      terminal.write('\x1b[2J\x1b[3J\x1b[H');
    }

    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          sessionId: null,
          isConnected: false,
        },
      },
    }));

    if (terminal) {
      setTimeout(() => {
        initializeSession(sessionId, terminal).catch((err) => {
          console.error('Failed to restart session after reset:', err);
          terminal.writeln(`\x1b[31mFailed to restart: ${err.message || err}\x1b[0m`);
        });
      }, 100);
    }
  }, [initializeSession]);

  const toggleBypassMode = useCallback(async (sessionId: string) => {
    const currentSession = stateRef.current.sessions[sessionId];
    const newBypassMode = !currentSession?.bypassMode;

    // Persist to chat_sessions table
    if (window.store) {
      await window.store.updateChatSession(sessionId, { bypassMode: newBypassMode });
    }

    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          bypassMode: newBypassMode,
        },
      },
    }));

    const currentPtyId = currentSession?.sessionId;
    if (currentPtyId) {
      await window.shell.kill(currentPtyId);
      dataListenersRef.current.delete(currentPtyId);
      dataBufferRef.current.delete(currentPtyId);
    }

    const terminal = terminalsRef.current.get(sessionId);
    if (terminal) {
      terminal.reset();
      terminal.write('\x1b[2J\x1b[3J\x1b[H');
    }

    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          sessionId: null,
          isConnected: false,
          bypassMode: newBypassMode,
        },
      },
    }));

    if (terminal) {
      setTimeout(() => {
        initializeSession(sessionId, terminal).catch((err) => {
          console.error('Failed to restart session after bypass toggle:', err);
          terminal.writeln(`\x1b[31mFailed to restart: ${err.message || err}\x1b[0m`);
        });
      }, 100);
    }
  }, [initializeSession]);

  // Helper: save consultCLIs to team config DB and regenerate instruction file
  const updateTeamMembersAndRegenerate = useCallback(async (newMembers: Record<string, boolean>) => {
    setTeamMembers(newMembers);
    const teamConfig = await window.store.getTeamConfig();
    await window.store.setTeamConfig({
      ...teamConfig,
      consultCLIs: newMembers,
    });

    const supervisor = await window.store.getCurrentSupervisor();
    if (supervisor) {
      // Find a session with a workingDir for the supervisor CLI type
      const sessions = stateRef.current.sessions;
      for (const session of Object.values(sessions)) {
        if (session.workingDir) {
          await window.shell.setTeamModeFile(session.workingDir, true, supervisor);
          break;
        }
      }
    }
  }, []);

  const toggleTeamMode = useCallback(async (sessionId: string) => {
    const session = stateRef.current.sessions[sessionId];
    const cliType = session?.cliType || 'claude';
    const cliConfig = CLI_CONFIGS[cliType];

    if (!cliConfig?.instructionFile) {
      console.warn(`[TEAM MODE] ${cliConfig?.name ?? cliType} does not support Team Mode`);
      return;
    }

    // CASE 1: No supervisor - this session's CLI becomes supervisor
    if (!teamModeSupervisor) {
      const workingDir = session?.workingDir;
      if (!workingDir) {
        console.warn('[TEAM MODE] No working directory set. Select a project directory first.');
        return;
      }

      const result = await window.shell.setTeamModeFile(workingDir, true, cliType);
      if (result.success && result.path) {
        setTeamModeSupervisor(cliType);
      }
      return;
    }

    // CASE 2: This session's CLI IS the supervisor - disable team mode
    if (teamModeSupervisor === cliType) {
      const workingDir = session?.workingDir;
      if (workingDir) {
        const result = await window.shell.setTeamModeFile(workingDir, false, cliType);
        if (result.success) {
          setTeamModeSupervisor(null);
        }
      } else {
        setTeamModeSupervisor(null);
      }
      return;
    }

    // CASE 3: Toggle as team member
    const isCurrentMember = teamMembers[cliType] ?? false;
    const newMembers = { ...teamMembers, [cliType]: !isCurrentMember };
    await updateTeamMembersAndRegenerate(newMembers);
  }, [teamModeSupervisor, teamMembers, updateTeamMembersAndRegenerate]);

  const selectProjectDirectory = useCallback(async (sessionId: string) => {
    const selectedDir = await window.shell.selectDirectory();
    if (!selectedDir) return;

    const session = stateRef.current.sessions[sessionId];

    // Turn off team mode when changing directories
    if (teamModeSupervisor === session?.cliType) {
      const oldWorkingDir = session.workingDir;
      if (oldWorkingDir) {
        await window.shell.setTeamModeFile(oldWorkingDir, false, session.cliType);
      }
      setTeamModeSupervisor(null);
    }

    // Persist to chat_sessions table
    if (window.store) {
      await window.store.updateChatSession(sessionId, { workingDir: selectedDir });
      const updatedDirs = await window.store.addRecentDirectory(selectedDir);
      setRecentDirectories(updatedDirs);
    }

    const currentPtyId = session?.sessionId;
    if (currentPtyId) {
      await window.shell.kill(currentPtyId);
      dataListenersRef.current.delete(currentPtyId);
      dataBufferRef.current.delete(currentPtyId);
    }

    const terminal = terminalsRef.current.get(sessionId);
    if (terminal) {
      terminal.reset();
      terminal.write('\x1b[2J\x1b[3J\x1b[H');
    }

    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          sessionId: null,
          isConnected: false,
          workingDir: selectedDir,
        },
      },
    }));

    if (terminal) {
      terminal.writeln(`\x1b[36m[INFO] Changing directory to: ${selectedDir}\x1b[0m`);
      setTimeout(() => {
        initializeSession(sessionId, terminal).catch((err) => {
          terminal.writeln(`\x1b[31mFailed to restart: ${err.message || err}\x1b[0m`);
        });
      }, 100);
    }
  }, [initializeSession, teamModeSupervisor]);

  const selectRecentDirectory = useCallback(async (sessionId: string, dir: string) => {
    const session = stateRef.current.sessions[sessionId];

    if (teamModeSupervisor === session?.cliType) {
      const oldWorkingDir = session.workingDir;
      if (oldWorkingDir) {
        await window.shell.setTeamModeFile(oldWorkingDir, false, session.cliType);
      }
      setTeamModeSupervisor(null);
    }

    if (window.store) {
      await window.store.updateChatSession(sessionId, { workingDir: dir });
    }

    const currentPtyId = session?.sessionId;
    if (currentPtyId) {
      await window.shell.kill(currentPtyId);
      dataListenersRef.current.delete(currentPtyId);
      dataBufferRef.current.delete(currentPtyId);
    }

    const terminal = terminalsRef.current.get(sessionId);
    if (terminal) {
      terminal.reset();
      terminal.write('\x1b[2J\x1b[3J\x1b[H');
    }

    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          sessionId: null,
          isConnected: false,
          workingDir: dir,
        },
      },
    }));

    if (terminal) {
      terminal.writeln(`\x1b[36m[INFO] Changing directory to: ${dir}\x1b[0m`);
      setTimeout(() => {
        initializeSession(sessionId, terminal).catch((err) => {
          terminal.writeln(`\x1b[31mFailed to restart: ${err.message || err}\x1b[0m`);
        });
      }, 100);
    }
  }, [initializeSession, teamModeSupervisor]);

  const exportConversation = useCallback(async (sessionId: string) => {
    const terminal = terminalsRef.current.get(sessionId);
    if (!terminal) return;

    const buffer = terminal.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (line) {
        lines.push(line.translateToString(true));
      }
    }

    const content = lines.join('\n').trim();
    if (!content) return;

    const session = stateRef.current.sessions[sessionId];
    await window.shell.exportConversation(session?.cliType || 'claude', content);
  }, []);

  const openLogsDir = useCallback(async () => {
    await window.shell.openLogsDir();
  }, []);

  const setTheme = useCallback(async (sessionId: string, theme: string | null) => {
    if (window.store) {
      await window.store.updateChatSession(sessionId, { theme: theme || undefined } as any);
    }

    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          theme,
        },
      },
    }));

    window.dispatchEvent(new CustomEvent('cli-theme-change', { detail: { cli: sessionId, theme } }));
  }, []);

  // Switch Claude model via /model command in-terminal.
  // Always uses the in-terminal /model command — never restarts the session.
  const setModel = useCallback(async (sessionId: string, modelName: string) => {
    const session = stateRef.current.sessions[sessionId];
    const ptySessionId = session?.sessionId;

    // Update model name in session state
    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: { ...prev.sessions[sessionId], modelName },
      },
    }));

    if (!ptySessionId) return;

    await window.shell.write(ptySessionId, `/model ${modelName}`);
    await new Promise<void>((r) => setTimeout(r, 30));
    await window.shell.write(ptySessionId, '\r');
  }, []);

  interface CreateSessionOptions {
    cliType?: CLIType;
    name?: string;
    bypassMode?: boolean;
    workingDir?: string | null;
    theme?: string | null;
    role?: string;
    resumeSessionId?: string | null;
    modelName?: string | null;
    activate?: boolean;
    persist?: boolean;
  }

  const waitForTerminal = useCallback(async (sessionId: string, timeoutMs = 10000): Promise<Terminal | null> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const terminal = terminalsRef.current.get(sessionId);
      if (terminal) return terminal;
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }, []);

  const createSessionWithOptions = useCallback(async (options: CreateSessionOptions = {}): Promise<string> => {
    const cliType = options.cliType || 'claude';
    const now = new Date();
    const generatedName = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
      now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const name = options.name || generatedName;
    const shouldPersist = options.persist === true && Boolean(window.store);

    let sessionId = 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    let createdAt = Math.floor(Date.now() / 1000);
    let resumeSessionId = options.resumeSessionId || null;

    if (shouldPersist) {
      try {
        const dbSession = await window.store.createChatSession({
          cliType,
          name,
          bypassMode: options.bypassMode || false,
          workingDir: options.workingDir || null,
          theme: options.theme || null,
          role: options.role || 'general',
          resumeSessionId,
          modelName: options.modelName || null,
        } as any);
        sessionId = dbSession.id;
        createdAt = dbSession.createdAt;
        resumeSessionId = (dbSession as any).resumeSessionId || null;
      } catch (err) {
        console.error('Failed to persist session, falling back to temporary in-memory session:', err);
      }
    }

    const session: Session = {
      id: sessionId,
      cliType,
      name,
      sessionId: null,
      terminal: null,
      isActive: false,
      isConnected: false,
      bypassMode: options.bypassMode || false,
      workingDir: options.workingDir || null,
      theme: options.theme || null,
      createdAt,
      role: options.role || 'general',
      resumeSessionId,
      modelName: options.modelName || null,
    };

    setState((prev) => {
      const shouldActivate = options.activate !== false || !prev.activeSessionId;
      const newSessions = { ...prev.sessions };
      if (shouldActivate) {
        for (const key of Object.keys(newSessions)) {
          newSessions[key] = { ...newSessions[key], isActive: false };
        }
      }
      newSessions[sessionId] = { ...session, isActive: shouldActivate };
      const newOrder = prev.sessionOrder.includes(sessionId)
        ? prev.sessionOrder
        : [...prev.sessionOrder, sessionId];
      return {
        ...prev,
        sessions: newSessions,
        activeSessionId: shouldActivate ? sessionId : prev.activeSessionId,
        sessionOrder: newOrder,
        updateStatus: { ...prev.updateStatus, [sessionId]: 'idle' },
      };
    });

    if (options.workingDir) {
      try {
        const updatedDirs = await window.store.addRecentDirectory(options.workingDir);
        setRecentDirectories(updatedDirs);
      } catch (err) {
        console.error('Failed to update recent directories for new session:', err);
      }
    }

    return sessionId;
  }, []);

  // Create a new chat session (in-memory only — no DB write until conversation starts)
  const createSession = useCallback(async (): Promise<string> => {
    return createSessionWithOptions({ cliType: 'claude', persist: false, activate: true });
  }, [createSessionWithOptions]);

  const launchLaneSessions = useCallback(async (requests: LaneLaunchRequest[]): Promise<string[]> => {
    const activeRequests = requests.filter((request) => request.lane.enabled);
    if (activeRequests.length === 0) return [];

    const initialActive = stateRef.current.activeSessionId;
    const createdSessionIds: string[] = [];

    for (const request of activeRequests) {
      const laneId = request.lane.id || 'A';
      const cliName = CLI_CONFIGS[request.lane.cliType]?.name || request.lane.cliType;
      const sessionName = `Lane ${laneId} - ${cliName}`;
      const prompt = buildLaneKickoffPrompt(request.lane, {
        objective: request.objective,
        workingDir: request.workingDir,
        handoffFile: request.handoffFile,
        lanes: request.allLanes,
      });

      const chatSessionId = await createSessionWithOptions({
        cliType: request.lane.cliType,
        name: sessionName,
        workingDir: request.workingDir || null,
        bypassMode: false,
        persist: true,
        activate: true,
        role: `lane-${request.lane.id.toLowerCase()}`,
      });
      createdSessionIds.push(chatSessionId);

      setActiveSession(chatSessionId);
      await new Promise<void>((resolve) => setTimeout(resolve, 140));

      const terminal = await waitForTerminal(chatSessionId);
      if (!terminal) {
        console.warn(`Lane ${laneId}: terminal did not become ready in time`);
        continue;
      }

      try {
        await initializeSession(chatSessionId, terminal);
      } catch (err) {
        console.error(`Lane ${laneId}: failed to initialize session`, err);
        continue;
      }

      const ptySessionId = stateRef.current.sessions[chatSessionId]?.sessionId;
      if (!ptySessionId) {
        console.warn(`Lane ${laneId}: no PTY session ID available after initialization`);
        continue;
      }

      try {
        await window.shell.write(ptySessionId, prompt);
        await new Promise<void>((resolve) => setTimeout(resolve, 30));
        await window.shell.write(ptySessionId, '\r');
      } catch (err) {
        console.error(`Lane ${laneId}: failed to send kickoff prompt`, err);
      }
    }

    if (initialActive && stateRef.current.sessions[initialActive]) {
      setActiveSession(initialActive);
    } else if (createdSessionIds.length > 0) {
      setActiveSession(createdSessionIds[0]);
    }

    return createdSessionIds;
  }, [createSessionWithOptions, initializeSession, setActiveSession, waitForTerminal]);

  // Close the tab for a session.
  // If the session has no conversation history in DB, it's deleted from DB too (empty session).
  // If it has history, it stays in DB so it appears in the session dropdown.
  const closeSession = useCallback(async (sessionId: string) => {
    const currentState = stateRef.current;
    // Don't close the last tab
    if (currentState.sessionOrder.length <= 1) return;

    const session = currentState.sessions[sessionId];
    if (session?.sessionId) {
      await window.shell.kill(session.sessionId);
      dataListenersRef.current.delete(session.sessionId);
      dataBufferRef.current.delete(session.sessionId);
    }

    terminalsRef.current.delete(sessionId);
    // Session stays in DB — accessible via session dropdown.
    // Use the trash icon in the session dropdown to permanently delete.

    setState((prev) => {
      const newSessions = { ...prev.sessions };
      delete newSessions[sessionId];
      const newOrder = prev.sessionOrder.filter(id => id !== sessionId);
      const newUpdateStatus = { ...prev.updateStatus };
      delete newUpdateStatus[sessionId];

      let newActiveId = prev.activeSessionId;
      if (prev.activeSessionId === sessionId) {
        newActiveId = newOrder[0] || '';
        if (newActiveId && newSessions[newActiveId]) {
          newSessions[newActiveId] = { ...newSessions[newActiveId], isActive: true };
        }
      }

      return {
        sessions: newSessions,
        activeSessionId: newActiveId,
        sessionOrder: newOrder,
        updateStatus: newUpdateStatus,
      };
    });
  }, []);

  // Open a DB session as a tab (switch if already tabbed, load from DB if not)
  const openSession = useCallback(async (sessionId: string) => {
    if (stateRef.current.sessionOrder.includes(sessionId)) {
      setActiveSession(sessionId);
      return;
    }

    const dbSession = await window.store.getChatSession(sessionId);
    if (!dbSession) return;

    const session: Session = {
      id: dbSession.id,
      cliType: dbSession.cliType || 'claude',
      name: dbSession.name,
      sessionId: null,
      terminal: null,
      isActive: true,
      isConnected: false,
      bypassMode: dbSession.bypassMode || false,
      workingDir: dbSession.workingDir || null,
      theme: dbSession.theme || null,
      createdAt: dbSession.createdAt,
      role: dbSession.role || 'general',
      resumeSessionId: (dbSession as any).resumeSessionId || null,
      modelName: null,
    };

    setState((prev) => {
      const newSessions = { ...prev.sessions };
      for (const key of Object.keys(newSessions)) {
        newSessions[key] = { ...newSessions[key], isActive: false };
      }
      newSessions[sessionId] = session;
      return {
        ...prev,
        sessions: newSessions,
        activeSessionId: sessionId,
        sessionOrder: [...prev.sessionOrder, sessionId],
        updateStatus: { ...prev.updateStatus, [sessionId]: 'idle' },
      };
    });
  }, [setActiveSession]);

  // Permanently delete a session from DB and close its tab
  const deleteSession = useCallback(async (sessionId: string) => {
    const currentState = stateRef.current;
    const isTabbed = currentState.sessionOrder.includes(sessionId);

    if (isTabbed) {
      const session = currentState.sessions[sessionId];
      if (session?.sessionId) {
        await window.shell.kill(session.sessionId);
        dataListenersRef.current.delete(session.sessionId);
        dataBufferRef.current.delete(session.sessionId);
      }
      terminalsRef.current.delete(sessionId);

      setState((prev) => {
        const newSessions = { ...prev.sessions };
        delete newSessions[sessionId];
        const newOrder = prev.sessionOrder.filter(id => id !== sessionId);
        const newUpdateStatus = { ...prev.updateStatus };
        delete newUpdateStatus[sessionId];

        let newActiveId = prev.activeSessionId;
        if (prev.activeSessionId === sessionId) {
          newActiveId = newOrder[0] || '';
          if (newActiveId && newSessions[newActiveId]) {
            newSessions[newActiveId] = { ...newSessions[newActiveId], isActive: true };
          }
        }

        return {
          sessions: newSessions,
          activeSessionId: newActiveId,
          sessionOrder: newOrder,
          updateStatus: newUpdateStatus,
        };
      });
    }

    await window.store.deleteChatSession(sessionId);
  }, []);

  // Rename a chat session
  const renameSession = useCallback(async (sessionId: string, name: string) => {
    await window.store.updateChatSession(sessionId, { name });
    setState((prev) => ({
      ...prev,
      sessions: {
        ...prev.sessions,
        [sessionId]: {
          ...prev.sessions[sessionId],
          name,
        },
      },
    }));
  }, []);

  const value: SessionContextType = {
    state,
    activeSessionId: state.activeSessionId,
    loading,
    recentDirectories,
    teamModeSupervisor,
    teamMembers,
    claudeUsage,
    setActiveSession,
    getSession,
    updateSession,
    resetSession,
    initializeSession,
    toggleBypassMode,
    toggleTeamMode,
    selectProjectDirectory,
    selectRecentDirectory,
    exportConversation,
    openLogsDir,
    setTheme,
    createSession,
    closeSession,
    openSession,
    deleteSession,
    renameSession,
    setModel,
    launchLaneSessions,
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextType {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession must be used within a SessionProvider');
  }
  return context;
}

export function useActiveSession(): Session {
  const { state } = useSession();
  return state.sessions[state.activeSessionId];
}
