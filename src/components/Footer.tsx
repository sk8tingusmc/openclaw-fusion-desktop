import { useState, useRef, useEffect, useMemo } from 'react';
import { useSession } from '../contexts/SessionContext';
import { CLI_CONFIGS } from '../types';
import { TeamModeSettings } from './TeamModeSettings';

const CLAUDE_MODELS = [
  { label: 'Default', value: 'default' },
  { label: 'Opus 4.6 [1m]', value: 'opus[1m]' },
  { label: 'Sonnet', value: 'sonnet' },
  { label: 'Sonnet [1m]', value: 'sonnet[1m]' },
  { label: 'Haiku', value: 'haiku' },
];

interface DbSession {
  id: string;
  name: string;
  cliType: string;
  resumeSessionId?: string | null;
}

function SessionDropdown() {
  const { state, activeSessionId, createSession, closeSession, openSession, deleteSession } = useSession();
  const [open, setOpen] = useState(false);
  const [tabbedSessions, setTabbedSessions] = useState<DbSession[]>([]);
  const [previousSessions, setPreviousSessions] = useState<DbSession[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const loadSessions = async () => {
    const dbSessions = await window.store.getChatSessions();
    const tabbedIds = new Set(state.sessionOrder);

    setTabbedSessions(dbSessions.filter((s: DbSession) => tabbedIds.has(s.id)));
    setPreviousSessions(dbSessions.filter((s: DbSession) =>
      !tabbedIds.has(s.id) && (s.resumeSessionId || s.cliType !== 'claude')
    ));
  };

  const handleToggle = async () => {
    if (!open) await loadSessions();
    setOpen((v) => !v);
  };

  const activeSession = state.sessions[activeSessionId];

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={handleToggle}
        className="flex items-center gap-1.5 px-2 py-1 bg-[#161b22] hover:bg-[#1c2128] border border-[#30363d] text-[#8b949e] rounded transition-colors text-xs"
        title="Switch session"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" />
        </svg>
        <span className="max-w-[80px] truncate">{activeSession?.name || 'Session'}</span>
        <svg className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute bottom-full left-0 mb-1 w-72 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50 max-h-96 overflow-y-auto">
          <button
            onClick={() => { setOpen(false); createSession(); }}
            className="w-full px-3 py-1.5 text-left text-xs text-[#8b949e] hover:bg-[#1c2128] hover:text-[#e6edf3] flex items-center gap-2"
          >
            <svg className="w-3.5 h-3.5 text-[#484f58]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New session
          </button>

          {/* Open tabs */}
          {tabbedSessions.length > 0 && (
            <>
              <div className="px-3 py-1 text-[10px] text-[#484f58] uppercase tracking-wider">Open tabs</div>
              {tabbedSessions.map((s) => {
                const isActive = s.id === activeSessionId;
                return (
                  <div key={s.id} className={`flex items-center group ${isActive ? 'bg-[#1c2128]' : ''}`}>
                    <button
                      onClick={() => { setOpen(false); openSession(s.id); }}
                      className="flex-1 min-w-0 px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[#1c2128] transition-colors"
                    >
                      <div className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: isActive ? '#60a5fa' : '#8b949e' }} />
                      <div className="min-w-0">
                        <span className={`block truncate ${isActive ? 'text-[#e6edf3]' : 'text-[#8b949e]'}`}>{s.name}</span>
                        <span className="block truncate text-[10px] text-[#484f58]">{CLI_CONFIGS[s.cliType]?.name || s.cliType}</span>
                      </div>
                    </button>
                    {state.sessionOrder.length > 1 && (
                      <button onClick={(e) => { e.stopPropagation(); closeSession(s.id); }}
                        className="p-1.5 text-[#484f58] hover:text-[#8b949e] opacity-0 group-hover:opacity-100 transition-all" title="Close tab">
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                    <button onClick={(e) => { e.stopPropagation(); deleteSession(s.id); loadSessions(); }}
                      className="p-1.5 text-[#484f58] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all" title="Delete">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </>
          )}

          {/* Previous sessions (closed tabs still in DB with resumeSessionId) */}
          {previousSessions.length > 0 && (
            <>
              <div className="h-px bg-[#30363d] my-1" />
              <div className="px-3 py-1 text-[10px] text-[#484f58] uppercase tracking-wider">Previous sessions</div>
              {previousSessions.map((s) => (
                <div key={s.id} className="flex items-center group">
                  <button
                    onClick={() => { setOpen(false); openSession(s.id); }}
                    className="flex-1 min-w-0 px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[#1c2128] transition-colors"
                  >
                    <div className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#484f58]" />
                    <div className="min-w-0">
                      <span className="block truncate text-[#8b949e]">{s.name}</span>
                      <span className="block truncate text-[10px] text-[#484f58]">{CLI_CONFIGS[s.cliType]?.name || s.cliType}</span>
                    </div>
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); deleteSession(s.id); setPreviousSessions((p) => p.filter((x) => x.id !== s.id)); }}
                    className="p-1.5 text-[#484f58] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all" title="Delete">
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ModelDropdown({ cliType, sessionId }: { cliType: string; sessionId: string }) {
  const { setModel, state } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (cliType !== 'claude') return null;

  const currentModel = state.sessions[sessionId]?.modelName || 'default';
  const selectedModel = CLAUDE_MODELS.find((m) => m.value === currentModel) ?? CLAUDE_MODELS[0];

  const handleSelect = async (value: string) => {
    setOpen(false);
    await setModel(sessionId, value);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-2 py-1 bg-[#161b22] hover:bg-[#1c2128] border border-[#30363d] text-[#8b949e] rounded transition-colors text-xs"
        title="Select Claude model"
      >
        <svg className="w-3.5 h-3.5 text-[#60a5fa]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3H5a2 2 0 00-2 2v4m6-6h10a2 2 0 012 2v4M9 3v18m0 0h10a2 2 0 002-2V9M9 21H5a2 2 0 01-2-2V9m0 0h18" />
        </svg>
        <span>{selectedModel.label}</span>
        <svg className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute bottom-full left-0 mb-1 w-52 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50">
          {CLAUDE_MODELS.map((m) => (
            <button
              key={m.value}
              onClick={() => handleSelect(m.value)}
              className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[#1c2128] transition-colors ${
                m.value === currentModel ? 'text-[#60a5fa]' : 'text-[#8b949e] hover:text-[#e6edf3]'
              }`}
            >
              {m.value === currentModel && (
                <svg className="w-3 h-3 shrink-0" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              )}
              {m.value !== currentModel && <span className="w-3 h-3 shrink-0" />}
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function formatResetDate(isoTime: string): string {
  if (!isoTime) return '';
  const d = new Date(isoTime);
  const month = d.toLocaleString('en-US', { month: 'short' });
  const day = d.getDate();
  const time = d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  return `${month} ${day}, ${time}`;
}

function formatCountdown(resetTime: string): string {
  if (!resetTime) return '';
  const diff = new Date(resetTime).getTime() - Date.now();
  if (diff <= 0) return 'now';
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  return h > 0 ? `${h}h${m.toString().padStart(2, '0')}m` : `${m}m`;
}

function ClaudeUsageBar() {
  const { claudeUsage } = useSession();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const countdown = useMemo(
    () => (claudeUsage?.resetTime ? formatCountdown(claudeUsage.resetTime) : ''),
    [claudeUsage?.resetTime, tick]
  );
  if (!claudeUsage || claudeUsage.error) return null;
  const pct = claudeUsage.sessionPct;
  const barColor = pct >= 80 ? 'bg-red-500' : pct >= 60 ? 'bg-yellow-500' : 'bg-green-500';
  const textColor = pct >= 80 ? 'text-red-400' : pct >= 60 ? 'text-yellow-400' : 'text-green-400';
  const tip = [
    `Plan: ${claudeUsage.plan}`,
    `Session: ${pct}%`,
    `Weekly: ${claudeUsage.weeklyPct}%`,
    claudeUsage.resetTime ? `5hr Resets: ${formatResetDate(claudeUsage.resetTime)}` : '',
    claudeUsage.weeklyResetTime ? `Weekly Resets: ${formatResetDate(claudeUsage.weeklyResetTime)}` : '',
  ].filter(Boolean).join('\n');
  return (
    <div className="flex items-center gap-2" title={tip}>
      <div className="w-16 h-2 bg-[#30363d] rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-500 ${barColor}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className={`text-xs font-mono ${textColor}`}>{pct}%</span>
      {countdown && <span className="text-xs text-[#484f58]">&middot; resets {countdown}</span>}
    </div>
  );
}

export function Footer() {
  return <StandardFooter />;
}

function StandardFooter() {
  const {
    state,
    activeSessionId,
    recentDirectories,
    teamModeSupervisor,
    teamMembers,
    toggleBypassMode,
    toggleTeamMode,
    selectProjectDirectory,
    selectRecentDirectory,
    exportConversation,
    openLogsDir,
  } = useSession();

  const [openDirDropdown, setOpenDirDropdown] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showTeamSettings, setShowTeamSettings] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpenDirDropdown(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleToggleBypass = async () => { await toggleBypassMode(activeSessionId); };
  const handleToggleTeamMode = async () => { await toggleTeamMode(activeSessionId); };

  const session = state.sessions[activeSessionId];
  const cliType = session?.cliType || 'claude';
  const isTeamModeSupervisor = teamModeSupervisor === cliType;
  const isTeamMember = !isTeamModeSupervisor && teamModeSupervisor !== null && (teamMembers[cliType] ?? false);
  const isTeamChecked = isTeamModeSupervisor || isTeamMember;
  const supportsTeamMode = CLI_CONFIGS[cliType]?.instructionFile !== null;

  const handleSelectDirectory = async () => { setOpenDirDropdown(false); await selectProjectDirectory(activeSessionId); };
  const handleSelectRecent = async (dir: string) => { setOpenDirDropdown(false); await selectRecentDirectory(activeSessionId, dir); };
  const handleExport = async () => { setShowMoreMenu(false); await exportConversation(activeSessionId); };
  const handleOpenLogs = async () => { setShowMoreMenu(false); await openLogsDir(); };

  const bypassActive = session?.bypassMode || false;
  const workingDir = session?.workingDir;
  const displayDir = workingDir ? workingDir.split(/[/\\]/).pop() || workingDir : 'Default';

  return (
    <div className="border-t px-4 py-2 bg-[#0d1117] border-[#21262d]">
      <div className="flex items-center justify-center gap-4 flex-wrap">
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input type="checkbox" checked={bypassActive} onChange={handleToggleBypass}
            className="w-4 h-4 rounded border-[#30363d] bg-[#161b22] text-blue-500 focus:ring-blue-500 focus:ring-offset-0 cursor-pointer" />
          <span className="text-sm text-[#8b949e]">Dangerously Bypass Approvals</span>
        </label>

        {supportsTeamMode && (
          <div className="flex items-center gap-1">
            <label className="flex items-center gap-2 cursor-pointer select-none" title={
              !teamModeSupervisor ? 'Check to enable team mode for this session'
                : isTeamModeSupervisor ? 'Uncheck to disable team mode'
                  : `Check to add as team member under ${CLI_CONFIGS[teamModeSupervisor]?.name ?? teamModeSupervisor}`
            }>
              <input type="checkbox" checked={isTeamChecked} onChange={handleToggleTeamMode}
                className="w-4 h-4 rounded border-[#30363d] bg-[#161b22] text-green-500 focus:ring-green-500 focus:ring-offset-0 cursor-pointer" />
              <span className="text-sm text-[#8b949e]">
                Team Mode
                {isTeamModeSupervisor && <span className="text-green-400 ml-1">(Supervisor)</span>}
                {isTeamMember && <span className="text-blue-400 ml-1">(Member)</span>}
              </span>
            </label>
            <button onClick={() => setShowTeamSettings(true)} className="p-1 text-[#484f58] hover:text-[#8b949e] rounded transition-colors" title="Team Mode Settings">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          </div>
        )}

        <div className="h-4 w-px bg-[#30363d]" />

        <div className="relative" ref={dropdownRef}>
          <button onClick={() => setOpenDirDropdown(!openDirDropdown)}
            className="flex items-center gap-2 px-3 py-1 bg-[#161b22] hover:bg-[#1c2128] border border-[#30363d] text-[#e6edf3] rounded transition-colors text-sm"
            title={workingDir || 'Select a project directory'}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
            </svg>
            <span>{displayDir}</span>
            <svg className={`w-3 h-3 transition-transform ${openDirDropdown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {openDirDropdown && (
            <div className="absolute bottom-full left-0 mb-1 w-72 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50">
              <button onClick={handleSelectDirectory} className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
                Browse for directory...
              </button>
              {recentDirectories.length > 0 && (
                <>
                  <div className="h-px bg-[#30363d] my-1" />
                  <div className="px-4 py-1 text-xs text-[#8b949e] uppercase">Recent</div>
                  {recentDirectories.slice(0, 5).map((dir) => (
                    <button key={dir} onClick={() => handleSelectRecent(dir)}
                      className="w-full px-4 py-2 text-left text-sm text-[#8b949e] hover:bg-[#1c2128] hover:text-[#e6edf3] truncate" title={dir}>
                      {dir.split(/[/\\]/).pop() || dir}
                      <span className="block text-xs text-[#484f58] truncate">{dir}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        <SessionDropdown />
        <ModelDropdown cliType={cliType} sessionId={activeSessionId} />

        <button
          onClick={() => window.dispatchEvent(new CustomEvent('open-chat-panel'))}
          className="flex items-center gap-1.5 px-2 py-1 bg-[#161b22] hover:bg-[#1c2128] border border-[#30363d] text-[#8b949e] hover:text-[#e6edf3] rounded transition-colors text-xs"
          title="Open chat panel"
        >
          <svg className="w-3.5 h-3.5 text-[#60a5fa]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
          </svg>
          Chat
        </button>

        <div className="h-4 w-px bg-[#30363d]" />

        <div className="relative" ref={moreMenuRef}>
          <button onClick={() => setShowMoreMenu(!showMoreMenu)}
            className="flex items-center gap-1 px-2 py-1 text-[#8b949e] hover:text-[#e6edf3] rounded transition-colors text-sm" title="More options">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
            </svg>
          </button>
          {showMoreMenu && (
            <div className="absolute bottom-full right-0 mb-1 w-48 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50">
              <button onClick={handleExport} className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Export Conversation
              </button>
              <button onClick={handleOpenLogs} className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Open Logs Folder
              </button>
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-[#30363d]" />
        <ClaudeUsageBar />
      </div>
      <TeamModeSettings isOpen={showTeamSettings} onClose={() => setShowTeamSettings(false)} />
    </div>
  );
}
