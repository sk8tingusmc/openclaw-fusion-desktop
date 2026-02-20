import { useState, useEffect, useRef } from 'react';
import { useSession } from '../contexts/SessionContext';
import { Logo } from './Logo';

const CLAUDE_ACCENT = '#60a5fa';

interface SessionTabProps {
  sessionId: string;
  cliType: string;
  name: string;
  index: number;
  isActive: boolean;
  isConnected: boolean;
  isOnly: boolean;
  onActivate: () => void;
  onClose: () => void;
  onRename: (name: string) => void;
}

function SessionTab({ sessionId: _sessionId, cliType, name, index, isActive, isConnected, isOnly, onActivate, onClose, onRename }: SessionTabProps) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    setEditValue(name);
    setEditing(true);
  };

  const handleBlur = () => {
    setEditing(false);
    if (editValue.trim() && editValue.trim() !== name) {
      onRename(editValue.trim());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleBlur();
    } else if (e.key === 'Escape') {
      setEditing(false);
      setEditValue(name);
    }
  };

  return (
    <button
      onClick={onActivate}
      onDoubleClick={handleDoubleClick}
      className={`
        group relative flex items-center gap-1.5 px-4 py-2 rounded-t-lg transition-all
        ${isActive
          ? 'bg-[#161b22] text-[#e6edf3]'
          : 'text-[#8b949e] hover:text-[#c9d1d9] hover:bg-[#161b22]/50'
        }
        cursor-pointer
      `}
      title={`${name} (Alt+${index + 1})`}
    >
      {/* Active tab top accent */}
      {isActive && (
        <div
          className="absolute top-0 left-2 right-2 h-0.5 rounded-full"
          style={{ backgroundColor: CLAUDE_ACCENT }}
        />
      )}

      <Logo type={cliType} size={16} />

      {editing ? (
        <input
          ref={inputRef}
          type="text"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onClick={(e) => e.stopPropagation()}
          className="text-sm font-medium bg-transparent border-b border-[#60a5fa] outline-none text-[#e6edf3] w-24"
        />
      ) : (
        <span className={`text-sm font-medium ${isActive ? '' : 'hidden sm:inline'}`}>
          {name}
        </span>
      )}

      {/* Connection indicator */}
      <div
        className={`w-1.5 h-1.5 rounded-full ${
          isConnected ? 'bg-green-500' : 'bg-[#30363d]'
        }`}
      />

      {/* Keyboard shortcut */}
      <span className="hidden group-hover:inline text-[9px] text-[#484f58] ml-0.5">
        {index + 1}
      </span>

      {/* Close button (hidden if this is the only session) */}
      {!isOnly && (
        <span
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="hidden group-hover:inline-flex items-center justify-center w-4 h-4 ml-1 text-[#484f58] hover:text-[#e6edf3] hover:bg-[#30363d] rounded transition-colors"
          title="Close session"
        >
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </span>
      )}
    </button>
  );
}

export function Header() {
  const {
    activeSessionId,
    setActiveSession,
    resetSession,
    getSession,
    state,
    createSession,
    closeSession,
    renameSession,
  } = useSession();
  const [gpuName, setGpuName] = useState<string | null>(null);

  // Fetch GPU info for status display
  useEffect(() => {
    if (window.localLLM?.getGPUInfo) {
      window.localLLM.getGPUInfo().then((info) => {
        if (info.available) {
          setGpuName(info.name.replace('NVIDIA ', '').replace('GeForce ', ''));
        }
      }).catch(() => {});
    }
  }, []);

  const handleReset = async () => {
    await resetSession(activeSessionId);
  };

  const handleCreateSession = async () => {
    await createSession();
  };

  const activeSession = getSession(activeSessionId);
  const sessionName = activeSession?.name || 'Claude';

  return (
    <header className="flex flex-col bg-[#0d1117] border-b border-[#21262d] title-bar-drag">
      {/* Top bar - Title + Controls */}
      <div className="flex items-center justify-between px-4 h-10">
        {/* Title */}
        <div className="flex items-center gap-2.5 title-bar-no-drag shrink-0">
          <h1 className="text-sm font-semibold text-[#e6edf3] tracking-wide">Claw Fusion Desktop</h1>
          <span className="text-[10px] font-medium text-[#8b949e] bg-[#21262d] px-1.5 py-0.5 rounded">v2.0</span>
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2 title-bar-no-drag pr-32">
          {/* GPU indicator - clickable to open dashboard */}
          {gpuName && (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('open-gpu-dashboard'))}
              className="flex items-center gap-1.5 px-2 py-1 rounded text-[11px] hover:bg-[#21262d] transition-colors"
              title={`GPU: ${gpuName} (Click for dashboard)`}
            >
              <svg className="w-3.5 h-3.5 text-green-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <rect x="4" y="4" width="16" height="16" rx="2" />
                <path d="M9 9h6v6H9z" />
              </svg>
              <span className="text-[#8b949e]">{gpuName}</span>
            </button>
          )}

          {/* Chat Web UI Button */}
          <button
            onClick={() => {
              const session = state.sessions[activeSessionId];
              if (session && window.chat) {
                window.chat.openWebUI(session.id, session.sessionId || '');
              }
            }}
            className="flex items-center gap-1.5 px-2 py-1 bg-[#1c2d4a] hover:bg-[#243858] border border-[#1f4080] rounded transition-colors"
            title="Open Chat in Browser"
          >
            <svg className="w-3.5 h-3.5 text-[#60a5fa]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
            <span className="text-[11px] text-[#60a5fa] font-medium">Chat</span>
          </button>

          {/* Context Transfer Button — hidden until ready */}
          {/* <button
            onClick={() => window.dispatchEvent(new CustomEvent('open-context-transfer'))}
            className="flex items-center gap-1.5 px-2 py-1 hover:bg-[#21262d] rounded transition-colors"
            title="Transfer Context (Ctrl+Shift+T)"
          >
            <svg className="w-3.5 h-3.5 text-[#8b949e]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
            </svg>
          </button> */}

          {/* IDE Window Button */}
          <button
            onClick={() => window.shell.openIDEWindow()}
            className="flex items-center gap-1.5 px-2 py-1 bg-[#1c2d4a] hover:bg-[#243858] border border-[#1f4080] rounded transition-colors"
            title="Open IDE View (Ctrl+Shift+I)"
          >
            <svg className="w-3.5 h-3.5 text-[#60a5fa]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
            </svg>
            <span className="text-[11px] text-[#60a5fa] font-medium">IDE</span>
          </button>

          {/* Command Palette */}
          <button
            onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true }))}
            className="flex items-center gap-1.5 px-2 py-1 bg-[#1c2d4a] hover:bg-[#243858] border border-[#1f4080] rounded transition-colors"
            title="Command Palette (Ctrl+Shift+P)"
          >
            <svg className="w-3.5 h-3.5 text-[#60a5fa]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </button>

          {/* Reset Button */}
          <button
            onClick={handleReset}
            className="p-1 bg-[#1c2d4a] hover:bg-[#243858] border border-[#1f4080] text-[#60a5fa] rounded transition-colors"
            title={`Restart ${sessionName}`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex items-end px-2 gap-0.5 title-bar-no-drag">
        {state.sessionOrder.map((id, index) => {
          const session = state.sessions[id];
          if (!session) return null;

          return (
            <SessionTab
              key={id}
              sessionId={id}
              cliType={session.cliType || 'claude'}
              name={session.name}
              index={index}
              isActive={id === activeSessionId}
              isConnected={session.isConnected}
              isOnly={state.sessionOrder.length === 1}
              onActivate={() => setActiveSession(id)}
              onClose={() => closeSession(id)}
              onRename={(name) => renameSession(id, name)}
            />
          );
        })}

        {/* New session button */}
        <button
          onClick={handleCreateSession}
          className="flex items-center gap-1 px-3 py-2 text-[#484f58] hover:text-[#8b949e] hover:bg-[#161b22]/50 rounded-t-lg transition-all"
          title="New Session"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </button>
      </div>
    </header>
  );
}
