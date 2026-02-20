# Claw Fusion Desktop

## Project Overview
Electron desktop app that provides a unified terminal interface for multiple AI coding CLIs. Switch between Claude Code, Gemini CLI, Codex CLI, Copilot CLI, Qwen Code, and Local LLM (Ollama) with a single keystroke. Separate, standalone app — not part of ai-cli-switcher.

## Tech Stack
- **Runtime**: Electron 35 (Windows, frameless window with custom titlebar)
- **Frontend**: React 18 + TypeScript + Vite 7
- **Styling**: Tailwind CSS 3.4 (GitHub-dark theme, hex color tokens)
- **Terminal**: xterm.js 5.5 with node-pty (PTY sessions via WSL Ubuntu)
- **Storage**: better-sqlite3 (SQLite, WAL mode) in `~/.claw-fusion-desktop/claw-fusion-desktop.db`
- **Build**: electron-builder targeting Windows portable

## Architecture
- `electron/main.ts` - Main process: window management, PTY spawning, IPC handlers, GPU detection, CLI installation
- `electron/preload.ts` - Bridge APIs: ShellAPI, StoreAPI, IDEAPI, OllamaAPI, ChatAPI, usage APIs
- `electron/chat-server.ts` - Local web server for headless Claude chat sessions
- `electron/ideWindow.ts` - IDE window: file tree, code viewer, directory watcher
- `electron/database/db.ts` - SQLite schema, migrations, WAL mode
- `electron/health-monitor.ts` - CLI health checking and rate-limit detection
- `electron/session-intelligence.ts` - Session context analysis
- `electron/platform.ts` - Platform detection: WSL / Windows / Linux / macOS
- `src/App.tsx` - Root component with keyboard shortcuts and panel orchestration
- `src/contexts/SessionContext.tsx` - Session state management for all CLIs
- `src/components/Header.tsx` - Tab bar with CLI switching, GPU indicator, action buttons
- `src/components/Footer.tsx` - Standard footer with bypass mode, directory selector, team mode
- `src/components/Terminal.tsx` - xterm wrapper with search, context menu, font controls
- `src/components/GPUDashboard.tsx` - GPU stats slide-out panel
- `src/components/ContextTransfer.tsx` - Transfer conversation context between CLIs
- `src/components/ChatPanel.tsx` - Sidebar Claude chat history viewer (reads from JSONL)
- `src/components/LaneOrchestrator.tsx` - Multi-lane terminal layout orchestration
- `src/components/TeamModeSettings.tsx` - Team Mode configuration (supervisor / co-supervisor)
- `src/components/CommandPalette.tsx` - Ctrl+Shift+P command palette
- `src/main.tsx` - React entry point with global ErrorBoundary

## Key Commands
- `npm run dev` - Start in development mode
- `npm run build` - Build for production (includes native rebuild)
- `npm run dist` - Package as Windows portable executable
- `npm run dist:win` - Windows portable (explicit)
- `npm run dist:mac` - macOS dmg + zip
- `npm run dist:linux` - Linux AppImage
- `npm run doctor` - Run health check / preflight diagnostics
- `npm test` - Run Vitest unit tests

## Design System
All colors use explicit hex values (not Tailwind gray-* scale):
- Background: `#0d1117`
- Surface: `#161b22`
- Surface hover: `#1c2128`
- Border primary: `#21262d`
- Border subtle: `#30363d`
- Text primary: `#e6edf3`
- Text secondary: `#8b949e`
- Text muted: `#484f58`

## CLI Brand Colors
- Claude: `#60a5fa` (blue)
- Gemini: `#a855f7` (purple)
- Codex: `#22c55e` (green)
- Copilot: `#f97316` (orange)
- Qwen: `#ec4899` (pink)
- LLM: `#10b981` (emerald)
- OpenClaw: `#06b6d4` (cyan)
- NanoClaw: `#84cc16` (lime)

## Keyboard Shortcuts
- `Alt+1-8` - Switch between CLI sessions
- `Ctrl+Shift+P` - Command Palette
- `Ctrl+Shift+G` - GPU Dashboard
- `Ctrl+Shift+T` - Context Transfer
- `Ctrl+Shift+I` - IDE View
- `Ctrl+F` - Terminal search
- `Ctrl++/-/0` - Font size controls

## Important Notes
- All CLIs run inside WSL Ubuntu via `wsl.exe -d Ubuntu`
- GPU detection uses `nvidia-smi` via WSL
- Local LLM uses Ollama with `llm` CLI wrapper
- Team Mode allows one CLI to be "supervisor" that consults others via instruction file injection
- Chat history stored in Claude's own JSONL files (`~/.claude/projects/`), read directly
- Conversation state cleanup runs every 60 seconds to prevent orphaned map entries
- Single instance lock enforced — second launch focuses existing window
