import { useState, useEffect, useRef, useCallback } from 'react';
import { useSession } from '../contexts/SessionContext';

interface Command {
  id: string;
  label: string;
  shortcut?: string;
  category: string;
  action: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CommandPalette({ isOpen, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    activeSessionId,
    setActiveSession,
    selectProjectDirectory,
    exportConversation,
    openLogsDir,
    resetSession,
    createSession,
    state,
  } = useSession();

  // Build command list
  const commands: Command[] = [
    // Session switching
    ...state.sessionOrder.map((id, index) => {
      const session = state.sessions[id];
      return {
        id: `switch-${id}`,
        label: `Switch to ${session?.name || `Session ${index + 1}`}`,
        shortcut: `Alt+${index + 1}`,
        category: 'Navigation',
        action: () => setActiveSession(id),
      };
    }),
    // New Session
    {
      id: 'new-session',
      label: 'New Session',
      category: 'Navigation',
      action: () => createSession(),
    },
    // Actions
    {
      id: 'select-directory',
      label: 'Select Project Directory',
      category: 'Actions',
      action: () => selectProjectDirectory(activeSessionId),
    },
    {
      id: 'export-conversation',
      label: 'Export Current Conversation',
      category: 'Actions',
      action: () => exportConversation(activeSessionId),
    },
    {
      id: 'open-logs',
      label: 'Open Session Logs Folder',
      category: 'Actions',
      action: () => openLogsDir(),
    },
    {
      id: 'clear-logs',
      label: 'Clear All Session Logs',
      category: 'Actions',
      action: async () => {
        if (window.shell?.clearLogs) {
          await window.shell.clearLogs();
        }
      },
    },
    {
      id: 'restart-session',
      label: 'Restart Current Session',
      category: 'Actions',
      action: () => resetSession(activeSessionId),
    },
    // View
    {
      id: 'toggle-search',
      label: 'Toggle Terminal Search',
      shortcut: 'Ctrl+F',
      category: 'View',
      action: () => {
        window.dispatchEvent(new CustomEvent('toggle-search'));
      },
    },
    {
      id: 'increase-font',
      label: 'Increase Font Size',
      shortcut: 'Ctrl++',
      category: 'View',
      action: () => {
        window.dispatchEvent(new CustomEvent('change-font-size', { detail: 2 }));
      },
    },
    {
      id: 'decrease-font',
      label: 'Decrease Font Size',
      shortcut: 'Ctrl+-',
      category: 'View',
      action: () => {
        window.dispatchEvent(new CustomEvent('change-font-size', { detail: -2 }));
      },
    },
    {
      id: 'reset-font',
      label: 'Reset Font Size',
      shortcut: 'Ctrl+0',
      category: 'View',
      action: () => {
        window.dispatchEvent(new CustomEvent('reset-font-size'));
      },
    },
    // Settings
    {
      id: 'theme-settings',
      label: 'Customize Terminal Theme',
      category: 'Settings',
      action: () => {
        window.dispatchEvent(new CustomEvent('open-theme-settings'));
      },
    },
    {
      id: 'local-llm-settings',
      label: 'Configure Local LLMs (Ollama)',
      category: 'Settings',
      action: () => {
        window.dispatchEvent(new CustomEvent('open-local-llm-settings'));
      },
    },
    {
      id: 'team-mode-settings',
      label: 'Team Mode Settings',
      category: 'Settings',
      action: () => {
        window.dispatchEvent(new CustomEvent('open-team-mode-settings'));
      },
    },
    {
      id: 'lane-orchestrator',
      label: 'Lane Orchestrator',
      category: 'Settings',
      action: () => {
        window.dispatchEvent(new CustomEvent('open-lane-orchestrator'));
      },
    },
    // Power Engine
    {
      id: 'gpu-dashboard',
      label: 'GPU Dashboard',
      shortcut: 'Ctrl+Shift+G',
      category: 'Power Engine',
      action: () => {
        window.dispatchEvent(new CustomEvent('open-gpu-dashboard'));
      },
    },
    {
      id: 'context-transfer',
      label: 'Transfer Context Between Sessions',
      shortcut: 'Ctrl+Shift+T',
      category: 'Power Engine',
      action: () => {
        window.dispatchEvent(new CustomEvent('open-context-transfer'));
      },
    },
    {
      id: 'open-ide',
      label: 'Open IDE View',
      shortcut: 'Ctrl+Shift+I',
      category: 'Power Engine',
      action: () => {
        window.shell.openIDEWindow();
      },
    },
  ];

  // Filter commands based on query
  const filteredCommands = query
    ? commands.filter(
        (cmd) =>
          cmd.label.toLowerCase().includes(query.toLowerCase()) ||
          cmd.category.toLowerCase().includes(query.toLowerCase())
      )
    : commands;

  // Group by category
  const groupedCommands = filteredCommands.reduce((acc, cmd) => {
    if (!acc[cmd.category]) acc[cmd.category] = [];
    acc[cmd.category].push(cmd);
    return acc;
  }, {} as Record<string, Command[]>);

  // Flatten for keyboard navigation
  const flatCommands = Object.values(groupedCommands).flat();

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Reset selection when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const executeCommand = useCallback(
    (cmd: Command) => {
      onClose();
      cmd.action();
    },
    [onClose]
  );

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, flatCommands.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (flatCommands[selectedIndex]) {
            executeCommand(flatCommands[selectedIndex]);
          }
          break;
        case 'Escape':
          e.preventDefault();
          onClose();
          break;
      }
    },
    [flatCommands, selectedIndex, executeCommand, onClose]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      {/* Palette */}
      <div className="relative w-full max-w-xl bg-[#0d1117] border border-[#30363d] rounded-xl shadow-2xl overflow-hidden">
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#30363d]">
          <svg className="w-5 h-5 text-[#8b949e]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a command..."
            className="flex-1 bg-transparent text-white text-lg placeholder-[#484f58] focus:outline-none"
          />
          <kbd className="px-2 py-1 text-xs text-[#8b949e] bg-[#161b22] rounded">Esc</kbd>
        </div>

        {/* Commands list */}
        <div className="max-h-80 overflow-y-auto py-2">
          {Object.entries(groupedCommands).map(([category, cmds]) => (
            <div key={category}>
              <div className="px-4 py-1 text-xs text-[#484f58] uppercase tracking-wider">
                {category}
              </div>
              {cmds.map((cmd) => {
                const idx = flatCommands.indexOf(cmd);
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={cmd.id}
                    onClick={() => executeCommand(cmd)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`w-full px-4 py-2 flex items-center justify-between text-left transition-colors ${
                      isSelected ? 'bg-blue-600/30 text-white' : 'text-[#c9d1d9] hover:bg-[#161b22]'
                    }`}
                  >
                    <span>{cmd.label}</span>
                    {cmd.shortcut && (
                      <kbd className="px-2 py-0.5 text-xs text-[#8b949e] bg-[#161b22] rounded">
                        {cmd.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {flatCommands.length === 0 && (
            <div className="px-4 py-8 text-center text-[#484f58]">
              No commands found
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
