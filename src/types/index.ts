import type { Terminal } from '@xterm/xterm';

export type CLIType = string;

export const BUILTIN_CLI_ORDER: CLIType[] = [
  'claude',
  'gemini',
  'codex',
  'copilot',
  'qwen',
  'llm',
  'openclaw',
  'nanoclaw',
];

export type UpdateStatus = 'idle' | 'updating' | 'done' | 'error';

export interface UpdateStatusEvent {
  cli: CLIType;
  status: UpdateStatus;
  message?: string;
}

export interface CLIConfig {
  id: CLIType;
  name: string;
  description: string;
  defaultTheme: string; // Default theme for this CLI
  logo: string;
  instructionFile: string | null; // Project-level instruction file (e.g., CLAUDE.md, GEMINI.md)
}

export interface Session {
  id: string;
  cliType: CLIType;
  name: string;
  sessionId: string | null; // PTY session ID
  terminal: Terminal | null;
  isActive: boolean;
  isConnected: boolean;
  bypassMode: boolean; // Auto-approve / YOLO mode
  workingDir: string | null; // Custom working directory
  theme: string | null; // Per-CLI theme override (null = use default)
  createdAt: number;
  role: string;
  resumeSessionId: string | null; // Claude --resume session ID, if any
  modelName: string | null; // Selected Claude model (null = default)
}

export interface SessionState {
  sessions: Record<string, Session>;
  activeSessionId: string;
  sessionOrder: string[];
  updateStatus: Record<string, UpdateStatus>;
}

export const CLI_CONFIGS: Record<string, CLIConfig> = {
  claude: {
    id: 'claude',
    name: 'Claude Code',
    description: 'Anthropic Claude AI',
    defaultTheme: 'claude',
    logo: 'claude',
    instructionFile: 'CLAUDE.md',
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini CLI',
    description: 'Google Gemini AI',
    defaultTheme: 'gemini',
    logo: 'gemini',
    instructionFile: 'GEMINI.md',
  },
  codex: {
    id: 'codex',
    name: 'Codex CLI',
    description: 'OpenAI Codex (WSL)',
    defaultTheme: 'codex',
    logo: 'codex',
    instructionFile: 'AGENTS.md',
  },
  copilot: {
    id: 'copilot',
    name: 'Copilot CLI',
    description: 'GitHub Copilot AI',
    defaultTheme: 'copilot',
    logo: 'copilot',
    instructionFile: '.github/copilot-instructions.md',
  },
  qwen: {
    id: 'qwen',
    name: 'Qwen Code',
    description: 'Alibaba Qwen AI',
    defaultTheme: 'qwen',
    logo: 'qwen',
    instructionFile: 'QWEN.md',
  },
  llm: {
    id: 'llm',
    name: 'Local LLM',
    description: 'Ollama Local Models',
    defaultTheme: 'llm',
    logo: 'llm',
    instructionFile: null, // Local LLM doesn't support Team Mode
  },
  openclaw: {
    id: 'openclaw',
    name: 'OpenClaw',
    description: 'OpenClaw CLI',
    defaultTheme: 'openclaw',
    logo: 'openclaw',
    instructionFile: 'AGENTS.md',
  },
  nanoclaw: {
    id: 'nanoclaw',
    name: 'NanoClaw',
    description: 'NanoClaw CLI',
    defaultTheme: 'nanoclaw',
    logo: 'nanoclaw',
    instructionFile: 'AGENTS.md',
  },
};

// Terminal themes with brand-colored backgrounds for each CLI
// Model Team Configuration types
export type ModelRole = 'primary' | 'code-review' | 'reasoning' | 'coding' | 'fallback';

export interface ModelTeamMember {
  modelName: string;
  role: ModelRole;
  contextLimit: number; // Token limit for this model
  active: boolean; // Whether this model is enabled in the team
}

export interface ModelTeamConfig {
  enabled: boolean;
  members: ModelTeamMember[];
  contextHandoffThreshold: number; // Percentage (0-100) at which to trigger handoff
  routingStrategy: 'sequential' | 'role-based' | 'manual';
  autoSummarize: boolean; // Auto-generate context summary on handoff
}

export interface ModelStats {
  modelName: string;
  totalSessions: number;
  totalTokensUsed: number;
  avgSessionLength: number;
  lastUsed: number | null;
}

export interface SessionContext {
  sessionId: string;
  modelName: string;
  estimatedTokens: number;
  contextLimit: number;
  percentUsed: number;
  conversationHistory: string[];
}

export const TERMINAL_THEMES = {
  // Claude - Blue tinted dark background
  claude: {
    background: '#0a0d14',
    foreground: '#e8eaf0',
    cursor: '#60a5fa',
    cursorAccent: '#0a0d14',
    selectionBackground: 'rgba(96, 165, 250, 0.3)',
    black: '#0a0d14',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#60a5fa',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#4a5568',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#ffffa5',
    brightBlue: '#93c5fd',
    brightMagenta: '#ff92df',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  // Gemini - Purple tinted dark background
  gemini: {
    background: '#0f0a14',
    foreground: '#ede8f0',
    cursor: '#a855f7',
    cursorAccent: '#0f0a14',
    selectionBackground: 'rgba(168, 85, 247, 0.3)',
    black: '#0f0a14',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#a855f7',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#5a4868',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#ffffa5',
    brightBlue: '#d6acff',
    brightMagenta: '#c084fc',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  // Codex - Green tinted dark background
  codex: {
    background: '#0a140d',
    foreground: '#e8f0ea',
    cursor: '#22c55e',
    cursorAccent: '#0a140d',
    selectionBackground: 'rgba(34, 197, 94, 0.3)',
    black: '#0a140d',
    red: '#ff5555',
    green: '#22c55e',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#4a6850',
    brightRed: '#ff6e6e',
    brightGreen: '#4ade80',
    brightYellow: '#ffffa5',
    brightBlue: '#d6acff',
    brightMagenta: '#ff92df',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  // Copilot - Orange tinted dark background
  copilot: {
    background: '#14100a',
    foreground: '#f0ebe8',
    cursor: '#f97316',
    cursorAccent: '#14100a',
    selectionBackground: 'rgba(249, 115, 22, 0.3)',
    black: '#14100a',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f97316',
    blue: '#bd93f9',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#685a4a',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#fb923c',
    brightBlue: '#d6acff',
    brightMagenta: '#ff92df',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  // Qwen - Pink tinted dark background
  qwen: {
    background: '#140a10',
    foreground: '#f0e8ec',
    cursor: '#ec4899',
    cursorAccent: '#140a10',
    selectionBackground: 'rgba(236, 72, 153, 0.3)',
    black: '#140a10',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#ec4899',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#68485a',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#ffffa5',
    brightBlue: '#d6acff',
    brightMagenta: '#f472b6',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  // LLM (Ollama) - Emerald green tinted dark background
  llm: {
    background: '#0a1410',
    foreground: '#e8f0ec',
    cursor: '#10b981',
    cursorAccent: '#0a1410',
    selectionBackground: 'rgba(16, 185, 129, 0.3)',
    black: '#0a1410',
    red: '#ff5555',
    green: '#10b981',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#486858',
    brightRed: '#ff6e6e',
    brightGreen: '#34d399',
    brightYellow: '#ffffa5',
    brightBlue: '#d6acff',
    brightMagenta: '#ff92df',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  // OpenClaw - Cyan tinted dark background
  openclaw: {
    background: '#0a1114',
    foreground: '#e6f0f4',
    cursor: '#06b6d4',
    cursorAccent: '#0a1114',
    selectionBackground: 'rgba(6, 182, 212, 0.3)',
    black: '#0a1114',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#38bdf8',
    magenta: '#c084fc',
    cyan: '#06b6d4',
    white: '#f8f8f2',
    brightBlack: '#486068',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#ffffa5',
    brightBlue: '#7dd3fc',
    brightMagenta: '#d8b4fe',
    brightCyan: '#67e8f9',
    brightWhite: '#ffffff',
  },
  // NanoClaw - Lime tinted dark background
  nanoclaw: {
    background: '#11140a',
    foreground: '#eef0e8',
    cursor: '#84cc16',
    cursorAccent: '#11140a',
    selectionBackground: 'rgba(132, 204, 22, 0.3)',
    black: '#11140a',
    red: '#ff5555',
    green: '#84cc16',
    yellow: '#facc15',
    blue: '#93c5fd',
    magenta: '#f472b6',
    cyan: '#5eead4',
    white: '#f8f8f2',
    brightBlack: '#5f6848',
    brightRed: '#ff6e6e',
    brightGreen: '#a3e635',
    brightYellow: '#fde047',
    brightBlue: '#bfdbfe',
    brightMagenta: '#f9a8d4',
    brightCyan: '#99f6e4',
    brightWhite: '#ffffff',
  },
  // Extra themes
  dracula: {
    background: '#282a36',
    foreground: '#f8f8f2',
    cursor: '#f8f8f2',
    cursorAccent: '#282a36',
    selectionBackground: 'rgba(68, 71, 90, 0.5)',
    black: '#21222c',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#6272a4',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#ffffa5',
    brightBlue: '#d6acff',
    brightMagenta: '#ff92df',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff',
  },
  monokai: {
    background: '#272822',
    foreground: '#f8f8f2',
    cursor: '#f8f8f2',
    cursorAccent: '#272822',
    selectionBackground: 'rgba(73, 72, 62, 0.5)',
    black: '#272822',
    red: '#f92672',
    green: '#a6e22e',
    yellow: '#f4bf75',
    blue: '#66d9ef',
    magenta: '#ae81ff',
    cyan: '#a1efe4',
    white: '#f8f8f2',
    brightBlack: '#75715e',
    brightRed: '#f92672',
    brightGreen: '#a6e22e',
    brightYellow: '#f4bf75',
    brightBlue: '#66d9ef',
    brightMagenta: '#ae81ff',
    brightCyan: '#a1efe4',
    brightWhite: '#f9f8f5',
  },
  'solarized-dark': {
    background: '#002b36',
    foreground: '#839496',
    cursor: '#839496',
    cursorAccent: '#002b36',
    selectionBackground: 'rgba(7, 54, 66, 0.5)',
    black: '#073642',
    red: '#dc322f',
    green: '#859900',
    yellow: '#b58900',
    blue: '#268bd2',
    magenta: '#d33682',
    cyan: '#2aa198',
    white: '#eee8d5',
    brightBlack: '#586e75',
    brightRed: '#cb4b16',
    brightGreen: '#586e75',
    brightYellow: '#657b83',
    brightBlue: '#839496',
    brightMagenta: '#6c71c4',
    brightCyan: '#93a1a1',
    brightWhite: '#fdf6e3',
  },
  nord: {
    background: '#2e3440',
    foreground: '#d8dee9',
    cursor: '#d8dee9',
    cursorAccent: '#2e3440',
    selectionBackground: 'rgba(67, 76, 94, 0.5)',
    black: '#3b4252',
    red: '#bf616a',
    green: '#a3be8c',
    yellow: '#ebcb8b',
    blue: '#81a1c1',
    magenta: '#b48ead',
    cyan: '#88c0d0',
    white: '#e5e9f0',
    brightBlack: '#4c566a',
    brightRed: '#bf616a',
    brightGreen: '#a3be8c',
    brightYellow: '#ebcb8b',
    brightBlue: '#81a1c1',
    brightMagenta: '#b48ead',
    brightCyan: '#8fbcbb',
    brightWhite: '#eceff4',
  },
  gruvbox: {
    background: '#282828',
    foreground: '#ebdbb2',
    cursor: '#ebdbb2',
    cursorAccent: '#282828',
    selectionBackground: 'rgba(60, 56, 54, 0.5)',
    black: '#282828',
    red: '#cc241d',
    green: '#98971a',
    yellow: '#d79921',
    blue: '#458588',
    magenta: '#b16286',
    cyan: '#689d6a',
    white: '#a89984',
    brightBlack: '#928374',
    brightRed: '#fb4934',
    brightGreen: '#b8bb26',
    brightYellow: '#fabd2f',
    brightBlue: '#83a598',
    brightMagenta: '#d3869b',
    brightCyan: '#8ec07c',
    brightWhite: '#ebdbb2',
  },
  'one-dark': {
    background: '#282c34',
    foreground: '#abb2bf',
    cursor: '#528bff',
    cursorAccent: '#282c34',
    selectionBackground: 'rgba(62, 68, 81, 0.5)',
    black: '#282c34',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#e5c07b',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
    brightBlack: '#5c6370',
    brightRed: '#e06c75',
    brightGreen: '#98c379',
    brightYellow: '#e5c07b',
    brightBlue: '#61afef',
    brightMagenta: '#c678dd',
    brightCyan: '#56b6c2',
    brightWhite: '#ffffff',
  },
};
