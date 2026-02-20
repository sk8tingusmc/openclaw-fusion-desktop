# Claw Fusion Desktop

**v1.0.0** | Desktop control plane for multi-CLI coding teams

An Electron desktop app that provides a unified terminal interface for multiple AI coding CLIs. Switch between Claude Code, Gemini CLI, Codex CLI, Copilot CLI, Qwen Code, and Local LLM (Ollama) with a single keystroke.

Built with Electron 28, React 18, TypeScript, Tailwind CSS, and xterm.js. All CLIs run inside WSL Ubuntu.

### Platform Branches

This branch (`main`) is the **Windows** build, targeting WSL Ubuntu. For other platforms, use the dedicated branch:

| Platform | Branch | Build Target |
|----------|--------|--------------|
| Windows (WSL) | [`main`](https://github.com/sk8tingusmc/ai-cli-switcher/tree/main) | Portable `.exe` |
| Linux (native) | [`ubuntu-build`](https://github.com/sk8tingusmc/ai-cli-switcher/tree/ubuntu-build) | AppImage |
| macOS | [`mac-build`](https://github.com/sk8tingusmc/ai-cli-switcher/tree/mac-build) | `.dmg` / `.zip` |

### Downloads

| Platform | File |
|----------|------|
| Windows (portable) | `Claw Fusion Desktop 1.0.0.exe` |
| Windows (installer) | `Claw Fusion Desktop Setup 1.0.0.exe` |

---

## Features

### Multi-CLI Terminal

Run up to 6 AI coding CLIs in independent terminal sessions, all from one window:

| CLI | Provider | Brand Color |
|-----|----------|-------------|
| Claude Code | Anthropic | Blue |
| Gemini CLI | Google | Purple |
| Codex CLI | OpenAI | Green |
| Copilot CLI | GitHub | Orange |
| Qwen Code | Alibaba | Pink |
| Local LLM | Ollama | Emerald |

- Each CLI gets its own persistent PTY session via WSL Ubuntu
- Connection status indicator (green dot = active, gray = inactive)
- Auto-install and auto-update of all CLIs on startup via a splash screen
- Add/remove/enable/disable CLIs dynamically

### Tab Bar with Drag-and-Drop

- Tabs for each enabled CLI with brand-colored accents
- Drag and drop to reorder tabs
- Right-click context menu to enable/disable or remove CLIs
- "+" button to add new CLIs

### Bypass Approvals Mode (YOLO)

Per-CLI toggle that restarts the session with the CLI's dangerous/auto-approve flag:

| CLI | Bypass Flag |
|-----|-------------|
| Claude | `--dangerously-skip-permissions` |
| Gemini | `--yolo` |
| Codex | `--dangerously-bypass-approvals-and-sandbox` |
| Copilot | `--allow-all-tools` |
| Qwen | `--yolo` |

Toggle from the footer checkbox or the Command Palette.

### Project Directory Selector

- Per-CLI working directory selection via native folder picker
- Recent directories dropdown (last 5) for quick switching
- Changing directory restarts the CLI session in the new location

### Terminal Features

Full xterm.js terminal with:

- **Search** (`Ctrl+F`) - find text in terminal output
- **Font size controls** - `Ctrl++`, `Ctrl+-`, `Ctrl+0` to zoom/reset
- **Context menu** - right-click for Copy, Paste, Select All, Restart CLI
- **Copy/paste** - standard `Ctrl+C` / `Ctrl+V`
- **Session persistence** - bypass mode and directory remembered across restarts
- **Auto-reconnect** - automatically restarts CLI if the session drops

### Command Palette

Press `Ctrl+Shift+P` to open. Searchable list of all available actions grouped by category:

- **Navigation** - switch to any CLI
- **Actions** - toggle bypass, select directory, export conversation, restart CLI, toggle team mode
- **View** - terminal search, font size controls
- **Settings** - theme customization, Local LLM config, Team Mode settings, add custom CLI
- **CLI Management** - enable/disable individual CLIs
- **Power Engine** - GPU Dashboard, Context Transfer, IDE View

### Custom Themes

Customize terminal colors per-CLI:

- **Preset themes**: Claude Blue, Gemini Purple, Codex Green, Copilot Orange, Qwen Pink, Dracula, Monokai, Solarized Dark, Nord, Gruvbox, One Dark
- **Custom themes**: create and save your own color schemes
- **Per-CLI assignment**: different theme for each CLI
- Open via Command Palette > "Customize Terminal Theme"

### GPU Dashboard

Slide-out panel showing NVIDIA GPU stats (via `nvidia-smi` through WSL):

- GPU name, driver version, compute capability
- VRAM total and estimated usage with color-coded bar
- Real-time polling every 3 seconds
- Open with `Ctrl+Shift+G` or click the GPU indicator in the header

### Context Transfer

Transfer conversation context between any two connected CLIs:

- Select source and target CLI
- Configure how many messages to transfer
- Option to transfer code blocks only
- Option to ask target CLI to summarize before continuing
- Visual progress indicator during transfer
- Open with `Ctrl+Shift+T` or from the header

### Team Mode (CLI Collaboration)

Designate one CLI as the "supervisor" that can consult other CLIs:

- One supervisor at a time across all CLIs
- Configurable which CLIs participate as team members
- Custom injection template for team instructions
- Toggle per-CLI from the footer or Command Palette
- Settings accessible via Command Palette > "Team Mode Settings"

### Local LLM (Ollama) Integration

Run local models via Ollama with specialized features:

#### Model Management
- Pull, start, stop, and remove Ollama models
- View installed models and their sizes
- GPU info display for local inference

#### Model Team Mode
- Configure multiple Ollama models with specific roles (primary, coding, reasoning, code-review, fallback)
- Three routing strategies: Sequential, Role-Based, or Manual
- Automatic context handoff when token usage hits a threshold (configurable, default 80%)
- Real-time token usage meter in the footer
- Context summarization on handoff to preserve continuity
- Per-model usage statistics tracking

#### Skill Auto-Routing
When Team Mode is active, the app monitors non-Claude CLI output for skill invocation patterns and can automatically route to Claude Code:

- **Supported skills**: brainstorming, systematic-debugging, test-driven-development, writing-plans, verification-before-completion
- **Auto-detection**: triggers on natural language ("I should use brainstorming"), slash commands ("/debug"), or keywords ("let me plan")
- **Confirmation modal**: shows detected skill with auto-confirm countdown (configurable 0-10 seconds)
- **Granular control**: enable/disable individual skills, set auto-confirm delay
- Configure in Local LLM Settings > Skills tab

### IDE View

Separate window for passive code monitoring (designed for a second monitor):

- **File tree** - VS Code-style explorer with folder collapse, file icons, modified indicators
- **Code viewer** - syntax-highlighted, read-only, with line numbers
- **Model dropdown** - switch view between CLIs' working directories, green/gray dots show session status
- **File watcher** - auto-refreshes when files change on disk
- **Read-only** - no write operations, safe for viewing
- Open with `Ctrl+Shift+I` or the IDE button in the header

### Session Logging

- Automatic session logging with ANSI code stripping
- Export conversation to file (from footer "More" menu or Command Palette)
- Open logs folder directly
- Clear all logs from Command Palette

### System Tray

Minimize to system tray with quick CLI switching from the tray menu.

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Alt+1` through `Alt+6` | Switch to CLI by position |
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+Shift+G` | GPU Dashboard |
| `Ctrl+Shift+T` | Context Transfer |
| `Ctrl+Shift+I` | IDE View |
| `Ctrl+F` | Terminal search |
| `Ctrl++` / `Ctrl+=` | Increase font size |
| `Ctrl+-` | Decrease font size |
| `Ctrl+0` | Reset font size |
| `Escape` | Close search bar / modal |

---

## Getting Started

### Prerequisites

- **Windows**, **macOS**, or **Linux**
- **Node.js 20+**
- AI CLI tools (the app auto-installs them on first launch)
- **Ollama** (optional, for Local LLM)
- **NVIDIA GPU** (optional, for GPU dashboard and local inference)

### Install and Run

```bash
# Install dependencies
npm install

# Start in development mode
npm run dev

# Build for production
npm run build

# Package for current platform
npm run dist

# Package macOS artifacts (.dmg + .zip) on a macOS machine/runner
npm run dist:mac

# Package Linux artifact (AppImage) on a Linux machine/runner
npm run dist:linux

# Package Windows portable executable
npm run dist:win
```

On first launch, a splash screen checks for and installs any missing CLIs in WSL Ubuntu.

### RHEL 8 Setup

RHEL 8 requires additional packages to build native Node.js modules (better-sqlite3, node-pty).

```bash
# Install build dependencies (GCC 12 + Python 3.9)
sudo dnf install gcc gcc-c++ make gcc-toolset-12-gcc gcc-toolset-12-gcc-c++ python39 -y --nogpgcheck

# Enable GCC 12 and set Python before npm install
source /opt/rh/gcc-toolset-12/enable
export npm_config_python=/usr/bin/python3.9
npm install

# Rebuild better-sqlite3 for Electron
npx --yes @electron/rebuild -f -w better-sqlite3

# Run the app
npm run dev
```

Add to `~/.bashrc` to persist:
```bash
echo 'source /opt/rh/gcc-toolset-12/enable' >> ~/.bashrc
echo 'export npm_config_python=/usr/bin/python3.9' >> ~/.bashrc
```

---

## Project Structure

```
ai-cli-switcher/
├── electron/
│   ├── main.ts              # Main process: windows, PTY, IPC, GPU, CLI install
│   ├── preload.ts           # Bridge APIs: ShellAPI, StoreAPI, IDEAPI, OllamaAPI
│   ├── ideWindow.ts         # IDE window creation
│   ├── database/            # SQLite storage
│   ├── platform.ts          # Platform detection utilities
│   └── utils/               # Shared utilities
├── src/
│   ├── App.tsx              # Root component, keyboard shortcuts, panel orchestration
│   ├── contexts/
│   │   └── SessionContext.tsx    # Session state for all CLIs
│   ├── components/
│   │   ├── Header.tsx           # Tab bar, drag-and-drop, GPU indicator, action buttons
│   │   ├── Footer.tsx           # Bypass toggle, directory selector, team mode
│   │   ├── Terminal.tsx         # xterm.js wrapper with search, context menu, fonts
│   │   ├── CommandPalette.tsx   # Ctrl+Shift+P command palette
│   │   ├── ThemeSettings.tsx    # Terminal theme customization
│   │   ├── GPUDashboard.tsx     # GPU stats slide-out panel
│   │   ├── ContextTransfer.tsx  # Cross-CLI context transfer
│   │   ├── TeamModeSettings.tsx # Team mode configuration
│   │   ├── LocalLLMSettings.tsx # Ollama model management + team + skills
│   │   ├── ModelTeamSettings.tsx# Model team role/routing config
│   │   ├── LLMFooter.tsx       # Specialized footer for Local LLM
│   │   ├── AddCLIModal.tsx     # Add/install/uninstall CLIs
│   │   ├── SkillInvocationModal.tsx # Skill detection confirmation
│   │   └── Logo.tsx            # CLI logos/icons
│   ├── windows/
│   │   └── IDEWindow.tsx       # IDE view window
│   ├── types/
│   │   └── index.ts            # TypeScript types, CLI configs, terminal themes
│   └── styles/
│       ├── globals.css         # Tailwind + custom styles
│       └── ide.css             # IDE window styles
├── index.html
├── ide.html                    # IDE window entry point
├── package.json
├── vite.config.ts
├── tailwind.config.js
└── tsconfig.json
```

---

## Known Limitations

- GPU detection requires NVIDIA GPU with compatible drivers
- Session logging may have edge cases with complex ANSI sequences
- Context transfer sends a prompt to the target CLI (does not directly copy terminal history)
