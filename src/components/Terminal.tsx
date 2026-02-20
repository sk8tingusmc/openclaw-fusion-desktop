import React, { useEffect, useRef, useCallback, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { useSession } from '../contexts/SessionContext';
import { CLI_CONFIGS, TERMINAL_THEMES } from '../types';

// Default and min/max font sizes
const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 32;

interface TerminalProps {
  sessionId: string;
  isVisible: boolean;
}

export function Terminal({ sessionId, isVisible }: TerminalProps) {
  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const [terminalReady, setTerminalReady] = useState(false);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { state, updateSession, initializeSession, resetSession } = useSession();
  const session = state.sessions[sessionId];
  const ptySessionId = session?.sessionId;
  const isConnected = session?.isConnected || false;

  // Resolve CLI config from session's cliType (always 'claude' for now)
  const cliType = session?.cliType || 'claude';
  const config = CLI_CONFIGS[cliType] || { name: 'Claude Code', description: '', defaultTheme: 'claude' };
  const themeName = session?.theme || config.defaultTheme || 'claude';
  const theme = TERMINAL_THEMES[themeName as keyof typeof TERMINAL_THEMES] || TERMINAL_THEMES.claude;

  // Create terminal ONCE on mount
  useEffect(() => {
    if (!terminalRef.current || xtermRef.current) return;

    const terminal = new XTerm({
      theme,
      fontFamily: '"Terminal Font", "Cascadia Mono", "Cascadia Code", Consolas, monospace',
      fontSize,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 10000,
      allowProposedApi: true,
    });

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon();
    const searchAddon = new SearchAddon();

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(webLinksAddon);
    terminal.loadAddon(searchAddon);

    terminal.open(terminalRef.current);

    xtermRef.current = terminal;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          fitAddon.fit();
        } catch (err) {
        }
        setTerminalReady(true);
        updateSession(sessionId, { terminal });
      });
    });

    return () => {
      terminal.dispose();
      xtermRef.current = null;
      fitAddonRef.current = null;
      searchAddonRef.current = null;
      setTerminalReady(false);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Forward keyboard input to PTY
  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;

    const disposable = term.onData((data) => {
      if (ptySessionId) {
        window.shell.write(ptySessionId, data);
      }
    });

    return () => disposable.dispose();
  }, [ptySessionId]);

  // Handle keyboard shortcuts in terminal
  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;

    term.attachCustomKeyEventHandler((event) => {
      // Alt+1-9: Switch sessions
      if (event.altKey && event.key >= '1' && event.key <= '9' && event.type === 'keydown') {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('switch-cli-shortcut', { detail: event.key }));
        return false;
      }
      // Ctrl+F: Toggle search bar
      if (event.ctrlKey && event.key === 'f' && event.type === 'keydown') {
        event.preventDefault();
        setShowSearch((prev) => !prev);
        return false;
      }
      // Ctrl+Plus or Ctrl+=: Increase font size
      if (event.ctrlKey && (event.key === '+' || event.key === '=') && event.type === 'keydown') {
        event.preventDefault();
        setFontSize((prev) => Math.min(MAX_FONT_SIZE, prev + 2));
        return false;
      }
      // Ctrl+Minus: Decrease font size
      if (event.ctrlKey && event.key === '-' && event.type === 'keydown') {
        event.preventDefault();
        setFontSize((prev) => Math.max(MIN_FONT_SIZE, prev - 2));
        return false;
      }
      // Ctrl+0: Reset font size
      if (event.ctrlKey && event.key === '0' && event.type === 'keydown') {
        event.preventDefault();
        setFontSize(DEFAULT_FONT_SIZE);
        return false;
      }
      // Ctrl+V: Paste from clipboard
      if (event.ctrlKey && event.key === 'v' && event.type === 'keydown') {
        event.preventDefault();
        event.stopPropagation();
        const currentPtyId = session?.sessionId;
        if (currentPtyId) {
          navigator.clipboard.readText().then((text) => {
            if (text) {
              window.shell.write(currentPtyId, text);
            }
          }).catch(console.error);
        }
        return false;
      }
      // Ctrl+C: Copy selection if exists, otherwise send interrupt
      if (event.ctrlKey && event.key === 'c' && event.type === 'keydown') {
        const selection = term.getSelection();
        if (selection) {
          event.preventDefault();
          navigator.clipboard.writeText(selection).catch(console.error);
          return false;
        }
      }
      return true;
    });
  }, [terminalReady, session]);

  // Keep PTY size synced
  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;

    const disposable = term.onResize(({ cols, rows }) => {
      if (ptySessionId) {
        window.shell.resize(ptySessionId, cols, rows);
      }
    });

    return () => disposable.dispose();
  }, [ptySessionId]);

  // Initialize session when visible and terminal is ready
  useEffect(() => {
    const term = xtermRef.current;
    const fitAddon = fitAddonRef.current;
    if (!term || !fitAddon || !terminalReady) return;
    if (!isVisible) return;

    // Wait until fitAddon reports stable, reasonable dimensions before initializing.
    // On app startup (tab 1), the DOM may not be fully laid out yet, causing
    // fitAddon.fit() to return small cols. This makes Claude render a compact banner.
    let attempts = 0;
    const maxAttempts = 10;
    const tryInit = () => {
      try {
        fitAddon.fit();
      } catch {}

      console.log(`[Terminal] ${sessionId} fit attempt ${attempts}: cols=${term.cols} rows=${term.rows}`);

      // Require at least 100 cols before spawning the PTY so the CLI banner renders properly
      if (term.cols < 100 && attempts < maxAttempts) {
        attempts++;
        setTimeout(tryInit, 50);
        return;
      }

      if (!ptySessionId && !isConnected) {
        console.log(`[Terminal] ${sessionId} initializing at cols=${term.cols} rows=${term.rows}`);
        initializeSession(sessionId, term).catch((err) => {
          console.error('Failed to initialize session:', err);
          term.writeln(`\x1b[31mFailed to start ${config.name}: ${err?.message || err}\x1b[0m`);
        });
      } else if (ptySessionId) {
        window.shell.resize(ptySessionId, term.cols, term.rows);
      }

      term.focus();
    };

    setTimeout(tryInit, 50);
  }, [isVisible, terminalReady, sessionId, ptySessionId, isConnected, initializeSession, config.name]);

  // Handle resize when visibility changes
  useEffect(() => {
    if (isVisible && fitAddonRef.current && terminalReady) {
      setTimeout(() => {
        try {
          fitAddonRef.current?.fit();
        } catch (err) {
          console.error('Error fitting on visibility change:', err);
        }
      }, 50);
    }
  }, [isVisible, terminalReady]);

  // Handle window resize
  useEffect(() => {
    const handleResize = () => {
      if (isVisible && fitAddonRef.current && terminalReady) {
        try {
          fitAddonRef.current.fit();
        } catch (err) {
          console.error('Error fitting on window resize:', err);
        }
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isVisible, terminalReady]);

  // Handle container resize
  useEffect(() => {
    if (!terminalRef.current || !terminalReady) return;

    const resizeObserver = new ResizeObserver(() => {
      if (isVisible && fitAddonRef.current) {
        setTimeout(() => {
          try {
            fitAddonRef.current?.fit();
          } catch (err) {}
        }, 50);
      }
    });

    resizeObserver.observe(terminalRef.current);
    return () => resizeObserver.disconnect();
  }, [isVisible, terminalReady]);

  // Focus terminal when it becomes visible
  useEffect(() => {
    if (isVisible && xtermRef.current) {
      xtermRef.current.focus();
    }
  }, [isVisible]);

  // Update font size when it changes
  useEffect(() => {
    if (xtermRef.current && terminalReady) {
      xtermRef.current.options.fontSize = fontSize;
      fitAddonRef.current?.fit();
    }
  }, [fontSize, terminalReady]);

  // Listen for per-session theme changes
  useEffect(() => {
    const handleThemeChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ cli: string; theme: string | null }>;
      const { cli, theme: newThemeId } = customEvent.detail;
      if (cli !== sessionId) return;

      const effectiveTheme = newThemeId || config.defaultTheme;
      const newTheme = TERMINAL_THEMES[effectiveTheme as keyof typeof TERMINAL_THEMES];
      if (newTheme && xtermRef.current) {
        xtermRef.current.options.theme = newTheme;
      }
    };

    window.addEventListener('cli-theme-change', handleThemeChange);
    return () => window.removeEventListener('cli-theme-change', handleThemeChange);
  }, [sessionId, config.defaultTheme]);

  // Focus search input when search bar is shown
  useEffect(() => {
    if (showSearch && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [showSearch]);

  // Escape key to close search bar
  useEffect(() => {
    if (!isVisible || !showSearch) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSearch(false);
        xtermRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isVisible, showSearch]);

  // Search handlers
  const handleSearch = useCallback((direction: 'next' | 'prev') => {
    if (!searchAddonRef.current || !searchQuery) return;
    if (direction === 'next') {
      searchAddonRef.current.findNext(searchQuery, { caseSensitive: false });
    } else {
      searchAddonRef.current.findPrevious(searchQuery, { caseSensitive: false });
    }
  }, [searchQuery]);

  const handleSearchKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearch(e.shiftKey ? 'prev' : 'next');
    } else if (e.key === 'Escape') {
      setShowSearch(false);
      xtermRef.current?.focus();
    }
  }, [handleSearch]);

  // Context menu handlers
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  }, []);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const handleCopy = useCallback(() => {
    const selection = xtermRef.current?.getSelection();
    if (selection) {
      navigator.clipboard.writeText(selection).catch(console.error);
    }
    closeContextMenu();
  }, [closeContextMenu]);

  const handlePaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && ptySessionId) {
        window.shell.write(ptySessionId, text);
      }
    } catch (err) {
      console.error('Paste failed:', err);
    }
    closeContextMenu();
  }, [ptySessionId, closeContextMenu]);

  const handleSelectAll = useCallback(() => {
    xtermRef.current?.selectAll();
    closeContextMenu();
  }, [closeContextMenu]);

  const handleRestart = useCallback(() => {
    resetSession(sessionId);
    closeContextMenu();
  }, [sessionId, resetSession, closeContextMenu]);

  const handleClick = useCallback(() => {
    if (xtermRef.current) {
      xtermRef.current.focus();
    }
    closeContextMenu();
  }, [closeContextMenu]);

  return (
    <div className="relative w-full h-full">
      {/* Search bar */}
      {showSearch && isVisible && (
        <div className="absolute top-0 right-0 z-10 flex items-center gap-2 p-2 bg-[#161b22] border-b border-[#30363d] rounded-bl-lg shadow-lg">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search..."
            className="px-2 py-1 text-sm bg-[#21262d] border border-[#30363d] rounded text-white placeholder-[#8b949e] focus:outline-none focus:border-blue-500 w-48"
          />
          <button
            onClick={() => handleSearch('prev')}
            className="px-2 py-1 text-xs bg-[#21262d] hover:bg-[#30363d] text-white rounded"
            title="Previous (Shift+Enter)"
          >
            &uarr;
          </button>
          <button
            onClick={() => handleSearch('next')}
            className="px-2 py-1 text-xs bg-[#21262d] hover:bg-[#30363d] text-white rounded"
            title="Next (Enter)"
          >
            &darr;
          </button>
          <button
            onClick={() => setShowSearch(false)}
            className="px-2 py-1 text-xs bg-[#21262d] hover:bg-[#30363d] text-white rounded"
            title="Close (Esc)"
          >
            &#x2715;
          </button>
        </div>
      )}

      {/* Terminal container */}
      <div
        ref={terminalRef}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className="w-full h-full"
        style={{
          backgroundColor: theme.background,
          visibility: isVisible ? 'visible' : 'hidden',
          position: isVisible ? 'relative' : 'absolute',
          pointerEvents: isVisible ? 'auto' : 'none',
        }}
      />

      {/* Context menu */}
      {contextMenu && isVisible && (
        <div
          className="fixed z-50 bg-[#161b22] border border-[#30363d] rounded-lg shadow-xl py-1 min-w-[160px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={handleCopy}
            className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"></path>
              <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"></path>
            </svg>
            Copy
            <span className="ml-auto text-[#8b949e] text-xs">Ctrl+C</span>
          </button>
          <button
            onClick={handlePaste}
            className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M1.75 2h12.5c.966 0 1.75.784 1.75 1.75v8.5A1.75 1.75 0 0 1 14.25 14H1.75A1.75 1.75 0 0 1 0 12.25v-8.5C0 2.784.784 2 1.75 2ZM1.5 12.251c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25V5.809L8.38 9.397a.75.75 0 0 1-.76 0L1.5 5.809v6.442Zm13-8.181v-.32a.25.25 0 0 0-.25-.25H1.75a.25.25 0 0 0-.25.25v.32L8 7.88Z"></path>
            </svg>
            Paste
            <span className="ml-auto text-[#8b949e] text-xs">Ctrl+V</span>
          </button>
          <div className="h-px bg-[#30363d] my-1" />
          <button
            onClick={handleSelectAll}
            className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M0 2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75v10.5A1.75 1.75 0 0 1 14.25 15H1.75A1.75 1.75 0 0 1 0 13.25Zm1.75-.25a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25Z"></path>
              <path d="M13.03 7.22a.75.75 0 0 1 0 1.06l-4.5 4.5a.75.75 0 0 1-1.06 0l-2.5-2.5a.75.75 0 1 1 1.06-1.06L7.5 10.69l3.97-3.97a.75.75 0 0 1 1.06 0Z"></path>
            </svg>
            Select All
          </button>
          <div className="h-px bg-[#30363d] my-1" />
          <button
            onClick={handleRestart}
            className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#1c2128] flex items-center gap-2"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.38-1.38A7.002 7.002 0 0 1 1.05 8.84a.75.75 0 0 1 .656-.834ZM8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.002 7.002 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.5 5.5 0 0 0 8 2.5Z"></path>
            </svg>
            Restart CLI
          </button>
        </div>
      )}

      {/* Click overlay to close context menu */}
      {contextMenu && isVisible && (
        <div className="fixed inset-0 z-40" onClick={closeContextMenu} />
      )}
    </div>
  );
}

// Terminal container
interface TerminalContainerProps {
  sessionId: string;
  isVisible: boolean;
}

export function TerminalContainer({
  sessionId,
  isVisible,
}: TerminalContainerProps) {
  return (
    <div className="w-full h-full">
      <Terminal sessionId={sessionId} isVisible={isVisible} />
    </div>
  );
}
