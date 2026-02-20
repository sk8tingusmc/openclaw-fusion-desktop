import { useState, useEffect, useRef, useCallback } from 'react';
import { useSession } from '../contexts/SessionContext';

interface ChatMessage {
  role: string;
  content: string;
  timestamp: number;
}

interface DbSession {
  id: string;
  name: string;
  cliType: string;
  resumeSessionId?: string | null;
}

interface ChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  chatSessionId: string | null;
  ptySessionId: string | null;
  sessionName: string;
}

export function ChatPanel({ isOpen, onClose, chatSessionId: _chatSessionId, ptySessionId, sessionName }: ChatPanelProps) {
  const { state, activeSessionId, openSession, createSession } = useSession();
  const activeSession = state.sessions[activeSessionId];

  const [selectedClaudeSessionId, setSelectedClaudeSessionId] = useState<string | null>(null);
  const [dbSessions, setDbSessions] = useState<DbSession[]>([]);
  const [sessionPickerOpen, setSessionPickerOpen] = useState(false);
  const sessionPickerRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  // Which claude session we're viewing
  const effectiveClaudeSessionId = selectedClaudeSessionId
    ?? (activeSession?.resumeSessionId || null);

  // Can send if the active PTY matches the viewed session
  const canSend = !!ptySessionId
    && !!effectiveClaudeSessionId
    && effectiveClaudeSessionId === (activeSession?.resumeSessionId || null);

  // Load DB sessions
  const refreshSessions = useCallback(async () => {
    const allDb = await window.store.getChatSessions().catch(() => []);
    setDbSessions(allDb.filter((s: DbSession) => s.cliType === 'claude' && s.resumeSessionId));
  }, []);

  // Load on panel open — also auto-select first session if active tab has no resumeSessionId
  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      await refreshSessions();
      // If no session is selected (active tab is temp/new), auto-select the first DB session
      if (!effectiveClaudeSessionId) {
        const allDb = await window.store.getChatSessions().catch(() => []);
        const first = allDb.find((s: DbSession) => s.cliType === 'claude' && s.resumeSessionId);
        if (first?.resumeSessionId) setSelectedClaudeSessionId(first.resumeSessionId);
      }
    })();
  }, [isOpen, refreshSessions, effectiveClaudeSessionId]);

  // Close picker on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (sessionPickerRef.current && !sessionPickerRef.current.contains(e.target as Node))
        setSessionPickerOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Load history from JSONL
  const loadHistory = useCallback(async (claudeSessionId: string | null) => {
    if (!claudeSessionId || !window.chat) { setMessages([]); return; }
    setLoading(true);
    try {
      const history = await window.chat.getClaudeSessionHistory(claudeSessionId);
      if (isMountedRef.current) setMessages(history);
    } catch {
      if (isMountedRef.current) setMessages([]);
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  // Load history when session changes
  useEffect(() => {
    if (!isOpen) return;
    loadHistory(effectiveClaudeSessionId);
  }, [isOpen, effectiveClaudeSessionId, loadHistory]);

  // Poll every 2s if viewing the active session
  useEffect(() => {
    if (!isOpen || !effectiveClaudeSessionId || !canSend) {
      if (pollIntervalRef.current) { clearInterval(pollIntervalRef.current); pollIntervalRef.current = null; }
      return;
    }
    pollIntervalRef.current = setInterval(() => loadHistory(effectiveClaudeSessionId), 2000);
    return () => { if (pollIntervalRef.current) { clearInterval(pollIntervalRef.current); pollIntervalRef.current = null; } };
  }, [isOpen, effectiveClaudeSessionId, canSend, loadHistory]);

  // Reset on close
  useEffect(() => {
    if (!isOpen) { setSelectedClaudeSessionId(null); setSending(false); }
  }, [isOpen]);

  // Scroll to bottom
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // Focus textarea
  useEffect(() => { if (isOpen) setTimeout(() => textareaRef.current?.focus(), 100); }, [isOpen]);

  // Stop sending when AI responds
  useEffect(() => {
    if (sending && messages.length > 0 && messages[messages.length - 1].role === 'ai') setSending(false);
  }, [messages, sending]);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || !ptySessionId || !window.shell) return;
    setDraft('');
    setSending(true);
    setMessages((prev) => [...prev, { role: 'user', content: text, timestamp: Math.floor(Date.now() / 1000) }]);
    await window.shell.write(ptySessionId, text);
    await new Promise<void>((r) => setTimeout(r, 30));
    await window.shell.write(ptySessionId, '\r');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
    if (e.key === 'Escape') onClose();
  };

  const handleSelectSession = async (s: DbSession) => {
    setSessionPickerOpen(false);
    if (s.resumeSessionId) setSelectedClaudeSessionId(s.resumeSessionId);
    // If not tabbed, open as a tab
    if (!state.sessionOrder.includes(s.id)) {
      await openSession(s.id);
    }
  };

  const formatTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const currentDbSession = dbSessions.find((s) => s.resumeSessionId === effectiveClaudeSessionId);
  const displayName = currentDbSession?.name || sessionName || 'No session';

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40" onClick={onClose} />

      <div className="fixed top-0 right-0 bottom-0 z-50 flex flex-col border-l border-[#21262d] bg-[#0d1117]" style={{ width: '420px' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#161b22] border-b border-[#21262d] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <svg className="w-4 h-4 text-[#60a5fa] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
            <span className="text-sm font-medium text-[#e6edf3] shrink-0">Chat</span>
          </div>
          <button onClick={onClose} className="p-1 text-[#484f58] hover:text-[#e6edf3] rounded transition-colors shrink-0" title="Close">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Session Picker + Refresh */}
        <div className="px-3 py-2 border-b border-[#21262d] bg-[#0d1117] shrink-0 flex items-center gap-2" ref={sessionPickerRef}>
          <button
            onClick={() => setSessionPickerOpen(!sessionPickerOpen)}
            className="flex-1 flex items-center gap-2 px-3 py-1.5 bg-[#161b22] hover:bg-[#1c2128] border border-[#30363d] rounded text-xs text-left transition-colors min-w-0"
          >
            <svg className="w-3.5 h-3.5 text-[#484f58] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" />
            </svg>
            <span className="flex-1 min-w-0 truncate text-[#8b949e]">{displayName}</span>
            {!canSend && effectiveClaudeSessionId && (
              <span className="text-[10px] text-[#484f58] shrink-0">read-only</span>
            )}
            <svg className={`w-3 h-3 shrink-0 text-[#484f58] transition-transform ${sessionPickerOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {/* Refresh button */}
          <button
            onClick={refreshSessions}
            className="p-1.5 text-[#484f58] hover:text-[#e6edf3] rounded transition-colors shrink-0"
            title="Refresh sessions from DB"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>

          {sessionPickerOpen && (
            <div className="absolute left-3 right-3 top-full mt-1 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 z-50 max-h-64 overflow-y-auto">
              <div className="px-3 py-1 text-[10px] text-[#484f58] uppercase tracking-wider">Sessions ({dbSessions.length})</div>
              {dbSessions.length === 0 && (
                <div className="px-3 py-2 text-xs text-[#484f58]">No sessions found. Start chatting to create one.</div>
              )}
              {dbSessions.map((s) => {
                const isActive = s.resumeSessionId === effectiveClaudeSessionId;
                const isTabbed = state.sessionOrder.includes(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => handleSelectSession(s)}
                    className={`w-full px-3 py-2 text-left text-xs hover:bg-[#1c2128] transition-colors ${isActive ? 'bg-[#1c2128]' : ''}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-[#60a5fa]' : isTabbed ? 'bg-[#8b949e]' : 'bg-[#484f58]'}`} />
                      <span className={`truncate flex-1 ${isActive ? 'text-[#e6edf3]' : 'text-[#8b949e]'}`}>{s.name}</span>
                      {isTabbed && <span className="text-[10px] text-[#60a5fa] shrink-0">tab</span>}
                    </div>
                  </button>
                );
              })}
              <div className="h-px bg-[#30363d] my-1" />
              <button
                onClick={() => { setSessionPickerOpen(false); createSession(); }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#8b949e] hover:bg-[#1c2128] hover:text-[#e6edf3] flex items-center gap-2"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                New session
              </button>
            </div>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
          {loading && (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-[#484f58]">Loading history...</p>
            </div>
          )}
          {!loading && !effectiveClaudeSessionId && (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-[#484f58] text-center">Select a session above<br />or start a new one.</p>
            </div>
          )}
          {!loading && effectiveClaudeSessionId && messages.length === 0 && !sending && (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-[#484f58] text-center">No messages yet.<br />{canSend ? 'Send a message below.' : 'This session has no history.'}</p>
            </div>
          )}

          {messages.map((msg, i) => <MessageBubble key={i} msg={msg} formatTime={formatTime} />)}

          {sending && (
            <div className="flex justify-start">
              <div className="max-w-[85%] px-3 py-2 rounded-lg bg-[#0d1117] border border-[#21262d]">
                <ThinkingDots />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="shrink-0 p-3 border-t border-[#21262d] bg-[#0d1117]">
          {canSend ? (
            <div className="bg-[#161b22] border border-[#21262d] rounded-lg overflow-hidden focus-within:border-[#30363d] transition-colors">
              <textarea
                ref={textareaRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type a message... (Enter to send)"
                rows={3}
                className="w-full px-3 py-2 bg-transparent text-sm text-[#e6edf3] placeholder-[#484f58] resize-none outline-none"
              />
              <div className="flex items-center justify-end gap-2 px-3 py-2 border-t border-[#21262d]">
                <button onClick={handleSend} disabled={!draft.trim() || sending}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-[#60a5fa] text-[#0d1117] hover:bg-[#93c5fd] disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                  </svg>
                  Send
                </button>
              </div>
            </div>
          ) : (
            <div className="text-center py-2">
              {effectiveClaudeSessionId ? (
                <p className="text-xs text-[#484f58]">
                  Read-only — session not active.{' '}
                  <button
                    onClick={() => {
                      const s = dbSessions.find((x) => x.resumeSessionId === effectiveClaudeSessionId);
                      if (s) handleSelectSession(s);
                    }}
                    className="text-[#60a5fa] hover:underline"
                  >
                    Open as tab
                  </button>
                </p>
              ) : (
                <p className="text-xs text-[#484f58]">Select a session to view history</p>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function MessageBubble({ msg, formatTime }: { msg: ChatMessage; formatTime: (t: number) => string }) {
  const isUser = msg.role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] px-3 py-2 rounded-lg text-sm ${isUser ? 'bg-[#161b22] text-[#e6edf3]' : 'bg-[#0d1117] border border-[#21262d] text-[#c9d1d9]'}`}>
        <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
        <p className={`text-[10px] mt-1 ${isUser ? 'text-[#484f58] text-right' : 'text-[#484f58]'}`}>{formatTime(msg.timestamp)}</p>
      </div>
    </div>
  );
}

function ThinkingDots() {
  return (
    <div className="flex items-center gap-1 py-1">
      {[0, 1, 2].map((i) => (
        <span key={i} className="w-1.5 h-1.5 rounded-full bg-[#8b949e]"
          style={{ animation: 'thinking-pulse 1.2s infinite', animationDelay: `${i * 0.2}s` }} />
      ))}
      <style>{`@keyframes thinking-pulse { 0%,80%,100%{opacity:.3;transform:scale(.8)} 40%{opacity:1;transform:scale(1)} }`}</style>
    </div>
  );
}
