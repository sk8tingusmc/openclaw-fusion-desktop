import { contextBridge, ipcRenderer } from 'electron';
import { type CLIType } from '../src/types';

export interface SessionSettings {
  bypassMode: boolean;
  workingDir: string | null;
  theme?: string; // Per-CLI theme override
}

export interface CustomTheme {
  background: string;
  foreground: string;
  cursor: string;
}

export type HealthStatus = 'healthy' | 'rate-limited' | 'exhausted' | 'error' | 'starting' | 'unknown';

export interface CLIHealth {
  cliType: string;
  status: HealthStatus;
  lastChecked: number;
  cooldownUntil: number | null;
  errorCount: number;
}

export interface ShellAPI {
  create: (cliType: CLIType, bypassMode?: boolean, workingDir?: string, modelName?: string, chatSessionId?: string, initialCols?: number, initialRows?: number, resumeSessionId?: string) => Promise<string>;
  write: (sessionId: string, data: string) => Promise<void>;
  resize: (sessionId: string, cols: number, rows: number) => Promise<void>;
  kill: (sessionId: string) => Promise<void>;
  getSessions: () => Promise<string[]>;
  isWSLAvailable: () => Promise<boolean>;
  selectDirectory: () => Promise<string | null>;
  exportConversation: (cliType: string, content: string) => Promise<string | null>;
  openLogsDir: () => Promise<void>;
  clearLogs: () => Promise<void>;
  openIDEWindow: () => Promise<void>;
  setTeamModeFile: (workingDir: string, enabled: boolean, cliType?: CLIType) => Promise<{ success: boolean; path?: string; error?: string }>;
  getHealthStatus: () => Promise<Record<string, CLIHealth>>;
  onData: (callback: (sessionId: string, data: string) => void) => () => void;
  onExit: (callback: (sessionId: string, exitCode: number) => void) => () => void;
  onError: (callback: (sessionId: string, error: string) => void) => () => void;
  onSwitchCLI: (callback: (cliType: CLIType) => void) => () => void;
  onAutoSwitch: (callback: (cliType: CLIType) => void) => () => void;
  onInstallProgress: (callback: (cliType: string, status: string, message: string) => void) => () => void;
  onClaudeSessionDetected: (callback: (chatSessionId: string, claudeSessionId: string, jsonlPath?: string) => void) => () => void;
}

// GPU and Ollama types
export interface GPUInfo {
  available: boolean;
  name: string;
  vramMB: number;
  driverVersion: string;
  computeCapability: string;
  capable: boolean;
}

export interface OllamaModel {
  name: string;
  size: string;
  modified: string;
  digest: string;
}

export interface ModelRecommendation {
  name: string;
  displayName: string;
  description: string;
  minVRAM: number;
  size: string;
  installed: boolean;
}

export type ModelRole = 'primary' | 'code-review' | 'reasoning' | 'coding' | 'fallback';

export interface ModelTeamMember {
  modelName: string;
  role: ModelRole;
  contextLimit: number;
  active: boolean;
}

export interface ModelTeamConfig {
  enabled: boolean;
  members: ModelTeamMember[];
  contextHandoffThreshold: number;
  routingStrategy: 'sequential' | 'role-based' | 'manual';
  autoSummarize: boolean;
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

export type SkillName = 'brainstorming' | 'systematic-debugging' | 'test-driven-development' | 'writing-plans' | 'verification-before-completion';

export interface SkillSettings {
  autoRouteSkills: boolean;
  autoConfirmDelay: number;
  enabledSkills: SkillName[];
}

export interface SkillDetectionEvent {
  sessionId: string;
  cliType: CLIType;
  skill: SkillName;
  context: string;
}

export interface OllamaAPI {
  getGPUInfo: () => Promise<GPUInfo>;
  refreshGPUInfo: () => Promise<GPUInfo>;
  getModels: () => Promise<OllamaModel[]>;
  getRecommendations: () => Promise<ModelRecommendation[]>;
  pullModel: (modelName: string) => Promise<{ success: boolean; error?: string }>;
  deleteModel: (modelName: string) => Promise<{ success: boolean; error?: string }>;
  getSelectedModel: () => Promise<string | null>;
  setSelectedModel: (modelName: string) => Promise<void>;
  installPrereqs: () => Promise<{ success: boolean; error?: string }>;
  checkInstalled: () => Promise<{ ollamaExists: boolean; llmExists: boolean }>;
  onPullProgress: (callback: (modelName: string, progress: string) => void) => () => void;
  // Model Team methods
  getModelTeamConfig: () => Promise<ModelTeamConfig>;
  setModelTeamConfig: (config: ModelTeamConfig) => Promise<void>;
  getSessionContext: (sessionId: string) => Promise<SessionContext>;
  requestHandoff: (sessionId: string, targetModel?: string) => Promise<{ success: boolean; nextModel?: string; summary?: string; message?: string; error?: string }>;
  routeTask: (taskDescription: string) => Promise<{ modelName: string; reason: string }>;
  getModelStats: () => Promise<Record<string, ModelStats>>;
  // Skill invocation methods
  invokeSkill: (skillName: SkillName, context: string, sourceCLI: CLIType) => Promise<{ success: boolean; sessionId?: string; workingDir?: string; message?: string; error?: string }>;
  getSkillSettings: () => Promise<SkillSettings>;
  setSkillSettings: (settings: SkillSettings) => Promise<void>;
  onSkillDetected: (callback: (event: SkillDetectionEvent) => void) => () => void;
}

export interface TeamConfig {
  supervisor: CLIType | null;
  customInjection: string;
  enabled: boolean;
  consultCLIs: Record<string, boolean>;
  cliTimeout: number;
  minEffortMinutes: number;
  handoffThreshold: number;
}

export interface CLIRegistration {
  cliType: string;
  displayName: string;
  shellCommand: string;
  bypassCommand: string;
  color: string;
  installCommand?: string;
  iconUrl?: string;
}

export interface CLIInfo extends CLIRegistration {
  position: number;
  enabled: boolean;
  isBuiltin: boolean;
  installed: boolean;
  iconUrl?: string;
}

export interface ChatSessionInfo {
  id: string;
  cliType: string;
  name: string;
  bypassMode: boolean;
  workingDir: string | null;
  theme: string | null;
  createdAt: number;
  position: number;
  role: string;
  resumeSessionId: string | null;
  modelName?: string | null;
}

export interface CreateChatSessionInput {
  cliType?: string;
  name: string;
  bypassMode?: boolean;
  workingDir?: string | null;
  theme?: string | null;
  role?: string;
}

export interface CLIInstallationInfo {
  cliType: string;
  version: string | null;
  installPath: string | null;
  installedAt: number | null;
  lastUpdated: number | null;
}

export interface StoreAPI {
  getSession: (cliType: CLIType) => Promise<SessionSettings>;
  setSession: (cliType: CLIType, data: SessionSettings) => Promise<void>;
  getRecentDirectories: () => Promise<string[]>;
  addRecentDirectory: (dir: string) => Promise<string[]>;
  removeRecentDirectory: (dir: string) => Promise<string[]>;
  getCustomThemes: () => Promise<Record<string, CustomTheme>>;
  setCustomTheme: (name: string, theme: CustomTheme) => Promise<Record<string, CustomTheme>>;
  deleteCustomTheme: (name: string) => Promise<Record<string, CustomTheme>>;
  getActiveTheme: () => Promise<string>;
  setActiveTheme: (theme: string) => Promise<void>;
  // Team Mode - per-CLI with single supervisor
  getTeamMode: (cliType?: CLIType) => Promise<boolean>;
  setTeamMode: (enabled: boolean) => Promise<void>;
  checkTeamModeFromFile: (cliType: CLIType, workingDir: string) => Promise<boolean>;
  getCurrentSupervisor: () => Promise<string | null>;
  detectTeamModeFromFiles: () => Promise<string | null>;
  // Team Config
  getTeamConfig: () => Promise<TeamConfig>;
  setTeamConfig: (config: TeamConfig) => Promise<void>;
  // CLI Registry
  getCLIOrder: () => Promise<string[]>;
  setCLIOrder: (order: string[]) => Promise<void>;
  getCLIEnabled: (cliType: string) => Promise<boolean>;
  setCLIEnabled: (cliType: string, enabled: boolean) => Promise<void>;
  getAllCLIs: () => Promise<CLIInfo[]>;
  registerCLI: (cli: CLIRegistration) => Promise<void>;
  unregisterCLI: (cliType: string) => Promise<void>;
  uninstallCLI: (cliType: string) => Promise<void>;
  getAvailableCLIs: () => Promise<Array<{ cliType: string; displayName: string; color: string; isBuiltin: boolean }>>;
  detectAndInstall: (cliType: string) => Promise<{ found: boolean; error?: string }>;
  // Chat Sessions (multi-session)
  getChatSessions: () => Promise<ChatSessionInfo[]>;
  getChatSession: (id: string) => Promise<ChatSessionInfo | null>;
  createChatSession: (input: CreateChatSessionInput) => Promise<ChatSessionInfo>;
  updateChatSession: (id: string, updates: Partial<ChatSessionInfo>) => Promise<void>;
  deleteChatSession: (id: string) => Promise<void>;
  reorderChatSessions: (ids: string[]) => Promise<void>;
  // CLI Installations
  getCLIInstallations: () => Promise<CLIInstallationInfo[]>;
}

// IDE Window API types
export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size?: number;
  modified?: number;
}

export interface FileContent {
  content: string | null;
  error: string | null;
  size: number;
  language: string;
  lineCount: number;
  modified: number;
}

export interface FileChange {
  type: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  path: string;
}

export interface ModelSessionStatus {
  active: boolean;
  workingDir: string | null;
}

export interface IDEAPI {
  getSessionStatus: () => Promise<Record<CLIType, ModelSessionStatus>>;
  readDirectory: (dirPath: string, rootPath: string) => Promise<FileEntry[]>;
  readFile: (filePath: string, rootPath: string) => Promise<FileContent>;
  watchDirectory: (rootPath: string) => Promise<{ success: boolean; error?: string }>;
  unwatchDirectory: () => Promise<{ success: boolean }>;
  getFileStats: (filePath: string, rootPath: string) => Promise<{
    size: number;
    modified: number;
    created: number;
    isDirectory: boolean;
    isSymlink: boolean;
  }>;
  onFileChanged: (callback: (changes: FileChange[]) => void) => () => void;
  onSessionStatusChanged: (callback: (status: Record<CLIType, ModelSessionStatus>) => void) => () => void;
  onWorkingDirChanged: (callback: (data: { cliType: CLIType; workingDir: string | null }) => void) => () => void;
  onWatchError: (callback: (error: string) => void) => () => void;
}

const shellAPI: ShellAPI = {
  create: (cliType: CLIType, bypassMode?: boolean, workingDir?: string, modelName?: string, chatSessionId?: string, initialCols?: number, initialRows?: number, resumeSessionId?: string) => {
    return ipcRenderer.invoke('shell:create', cliType, bypassMode ?? false, workingDir, modelName, chatSessionId, initialCols, initialRows, resumeSessionId);
  },
  write: (sessionId: string, data: string) => {
    return ipcRenderer.invoke('shell:write', sessionId, data);
  },
  resize: (sessionId: string, cols: number, rows: number) => {
    return ipcRenderer.invoke('shell:resize', sessionId, cols, rows);
  },
  kill: (sessionId: string) => {
    return ipcRenderer.invoke('shell:kill', sessionId);
  },
  getSessions: () => {
    return ipcRenderer.invoke('shell:getSessions');
  },
  isWSLAvailable: () => {
    return ipcRenderer.invoke('shell:isWSLAvailable');
  },
  selectDirectory: () => {
    return ipcRenderer.invoke('shell:selectDirectory');
  },
  exportConversation: (cliType: string, content: string) => {
    return ipcRenderer.invoke('shell:exportConversation', cliType, content);
  },
  openLogsDir: () => {
    return ipcRenderer.invoke('shell:openLogsDir');
  },
  clearLogs: () => {
    return ipcRenderer.invoke('shell:clearLogs');
  },
  openIDEWindow: () => {
    return ipcRenderer.invoke('shell:openIDEWindow');
  },
  setTeamModeFile: (workingDir: string, enabled: boolean, cliType?: CLIType) => {
    return ipcRenderer.invoke('shell:setTeamModeFile', workingDir, enabled, cliType || 'claude');
  },
  getHealthStatus: () => {
    return ipcRenderer.invoke('health:getAll');
  },
  onData: (callback: (sessionId: string, data: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, sessionId: string, data: string) => {
      callback(sessionId, data);
    };
    ipcRenderer.on('shell:data', handler);
    return () => {
      ipcRenderer.removeListener('shell:data', handler);
    };
  },
  onExit: (callback: (sessionId: string, exitCode: number) => void) => {
    const handler = (_: Electron.IpcRendererEvent, sessionId: string, exitCode: number) => {
      callback(sessionId, exitCode);
    };
    ipcRenderer.on('shell:exit', handler);
    return () => {
      ipcRenderer.removeListener('shell:exit', handler);
    };
  },
  onError: (callback: (sessionId: string, error: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, sessionId: string, error: string) => {
      callback(sessionId, error);
    };
    ipcRenderer.on('shell:error', handler);
    return () => {
      ipcRenderer.removeListener('shell:error', handler);
    };
  },
  onSwitchCLI: (callback: (cliType: CLIType) => void) => {
    const handler = (_: Electron.IpcRendererEvent, cliType: CLIType) => {
      callback(cliType);
    };
    ipcRenderer.on('switch-cli', handler);
    return () => {
      ipcRenderer.removeListener('switch-cli', handler);
    };
  },
  onAutoSwitch: (callback: (cliType: CLIType) => void) => {
    const handler = (_: Electron.IpcRendererEvent, cliType: CLIType) => {
      callback(cliType);
    };
    ipcRenderer.on('team:auto-switch', handler);
    return () => {
      ipcRenderer.removeListener('team:auto-switch', handler);
    };
  },
  onInstallProgress: (callback: (cliType: string, status: string, message: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, cliType: string, status: string, message: string) => {
      callback(cliType, status, message);
    };
    ipcRenderer.on('cli:install-progress', handler);
    return () => {
      ipcRenderer.removeListener('cli:install-progress', handler);
    };
  },
  onClaudeSessionDetected: (callback: (chatSessionId: string, claudeSessionId: string, jsonlPath?: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, chatSessionId: string, claudeSessionId: string, jsonlPath?: string) => {
      callback(chatSessionId, claudeSessionId, jsonlPath);
    };
    ipcRenderer.on('claude:sessionDetected', handler);
    return () => {
      ipcRenderer.removeListener('claude:sessionDetected', handler);
    };
  },
};

const storeAPI: StoreAPI = {
  getSession: (cliType: CLIType) => {
    return ipcRenderer.invoke('store:getSession', cliType);
  },
  setSession: (cliType: CLIType, data: SessionSettings) => {
    return ipcRenderer.invoke('store:setSession', cliType, data);
  },
  getRecentDirectories: () => {
    return ipcRenderer.invoke('store:getRecentDirectories');
  },
  addRecentDirectory: (dir: string) => {
    return ipcRenderer.invoke('store:addRecentDirectory', dir);
  },
  removeRecentDirectory: (dir: string) => {
    return ipcRenderer.invoke('store:removeRecentDirectory', dir);
  },
  getCustomThemes: () => {
    return ipcRenderer.invoke('store:getCustomThemes');
  },
  setCustomTheme: (name: string, theme: CustomTheme) => {
    return ipcRenderer.invoke('store:setCustomTheme', name, theme);
  },
  deleteCustomTheme: (name: string) => {
    return ipcRenderer.invoke('store:deleteCustomTheme', name);
  },
  getActiveTheme: () => {
    return ipcRenderer.invoke('store:getActiveTheme');
  },
  setActiveTheme: (theme: string) => {
    return ipcRenderer.invoke('store:setActiveTheme', theme);
  },
  getTeamMode: (cliType?: CLIType) => {
    return ipcRenderer.invoke('store:getTeamMode', cliType);
  },
  setTeamMode: (enabled: boolean) => {
    return ipcRenderer.invoke('store:setTeamMode', enabled);
  },
  checkTeamModeFromFile: (cliType: CLIType, workingDir: string) => {
    return ipcRenderer.invoke('store:checkTeamModeFromFile', cliType, workingDir);
  },
  getCurrentSupervisor: () => {
    return ipcRenderer.invoke('store:getCurrentSupervisor');
  },
  detectTeamModeFromFiles: () => {
    return ipcRenderer.invoke('store:detectTeamModeFromFiles');
  },
  getTeamConfig: () => {
    return ipcRenderer.invoke('team:getConfig');
  },
  setTeamConfig: (config: TeamConfig) => {
    return ipcRenderer.invoke('team:setConfig', config);
  },
  getCLIOrder: () => {
    return ipcRenderer.invoke('cli:getOrder');
  },
  setCLIOrder: (order: string[]) => {
    return ipcRenderer.invoke('cli:setOrder', order);
  },
  getCLIEnabled: (cliType: string) => {
    return ipcRenderer.invoke('cli:getEnabled', cliType);
  },
  setCLIEnabled: (cliType: string, enabled: boolean) => {
    return ipcRenderer.invoke('cli:setEnabled', cliType, enabled);
  },
  getAllCLIs: () => {
    return ipcRenderer.invoke('cli:getAll');
  },
  registerCLI: (cli: CLIRegistration) => {
    return ipcRenderer.invoke('cli:register', cli);
  },
  unregisterCLI: (cliType: string) => {
    return ipcRenderer.invoke('cli:unregister', cliType);
  },
  uninstallCLI: (cliType: string) => {
    return ipcRenderer.invoke('cli:uninstall', cliType);
  },
  getAvailableCLIs: () => {
    return ipcRenderer.invoke('cli:getAvailable');
  },
  detectAndInstall: (cliType: string) => {
    return ipcRenderer.invoke('cli:detectAndInstall', cliType);
  },
  // Chat Sessions
  getChatSessions: () => {
    return ipcRenderer.invoke('store:getChatSessions');
  },
  getChatSession: (id: string) => {
    return ipcRenderer.invoke('store:getChatSession', id);
  },
  createChatSession: (input: CreateChatSessionInput) => {
    return ipcRenderer.invoke('store:createChatSession', input);
  },
  updateChatSession: (id: string, updates: Partial<ChatSessionInfo>) => {
    return ipcRenderer.invoke('store:updateChatSession', id, updates);
  },
  deleteChatSession: (id: string) => {
    return ipcRenderer.invoke('store:deleteChatSession', id);
  },
  reorderChatSessions: (ids: string[]) => {
    return ipcRenderer.invoke('store:reorderChatSessions', ids);
  },
  // CLI Installations
  getCLIInstallations: () => {
    return ipcRenderer.invoke('store:getCLIInstallations');
  },
};

// IDE Window API implementation
const ideAPI: IDEAPI = {
  getSessionStatus: () => {
    return ipcRenderer.invoke('ide:getSessionStatus');
  },
  readDirectory: (dirPath: string, rootPath: string) => {
    return ipcRenderer.invoke('ide:readDirectory', dirPath, rootPath);
  },
  readFile: (filePath: string, rootPath: string) => {
    return ipcRenderer.invoke('ide:readFile', filePath, rootPath);
  },
  watchDirectory: (rootPath: string) => {
    return ipcRenderer.invoke('ide:watchDirectory', rootPath);
  },
  unwatchDirectory: () => {
    return ipcRenderer.invoke('ide:unwatchDirectory');
  },
  getFileStats: (filePath: string, rootPath: string) => {
    return ipcRenderer.invoke('ide:getFileStats', filePath, rootPath);
  },
  onFileChanged: (callback: (changes: FileChange[]) => void) => {
    const handler = (_: Electron.IpcRendererEvent, changes: FileChange[]) => {
      callback(changes);
    };
    ipcRenderer.on('ide:fileChanged', handler);
    return () => {
      ipcRenderer.removeListener('ide:fileChanged', handler);
    };
  },
  onSessionStatusChanged: (callback: (status: Record<CLIType, ModelSessionStatus>) => void) => {
    const handler = (_: Electron.IpcRendererEvent, status: Record<CLIType, ModelSessionStatus>) => {
      callback(status);
    };
    ipcRenderer.on('ide:sessionStatusChanged', handler);
    return () => {
      ipcRenderer.removeListener('ide:sessionStatusChanged', handler);
    };
  },
  onWorkingDirChanged: (callback: (data: { cliType: CLIType; workingDir: string | null }) => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: { cliType: CLIType; workingDir: string | null }) => {
      callback(data);
    };
    ipcRenderer.on('ide:workingDirChanged', handler);
    return () => {
      ipcRenderer.removeListener('ide:workingDirChanged', handler);
    };
  },
  onWatchError: (callback: (error: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, error: string) => {
      callback(error);
    };
    ipcRenderer.on('ide:watchError', handler);
    return () => {
      ipcRenderer.removeListener('ide:watchError', handler);
    };
  },
};

// Ollama API implementation
const ollamaAPI: OllamaAPI = {
  getGPUInfo: () => ipcRenderer.invoke('ollama:getGPUInfo'),
  refreshGPUInfo: () => ipcRenderer.invoke('ollama:refreshGPUInfo'),
  getModels: () => ipcRenderer.invoke('ollama:getModels'),
  getRecommendations: () => ipcRenderer.invoke('ollama:getRecommendations'),
  pullModel: (modelName: string) => ipcRenderer.invoke('ollama:pullModel', modelName),
  deleteModel: (modelName: string) => ipcRenderer.invoke('ollama:deleteModel', modelName),
  getSelectedModel: () => ipcRenderer.invoke('ollama:getSelectedModel'),
  setSelectedModel: (modelName: string) => ipcRenderer.invoke('ollama:setSelectedModel', modelName),
  installPrereqs: () => ipcRenderer.invoke('ollama:installPrereqs'),
  checkInstalled: () => ipcRenderer.invoke('ollama:checkInstalled'),
  onPullProgress: (callback: (modelName: string, progress: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, modelName: string, progress: string) => {
      callback(modelName, progress);
    };
    ipcRenderer.on('ollama:pullProgress', handler);
    return () => {
      ipcRenderer.removeListener('ollama:pullProgress', handler);
    };
  },
  // Model Team API
  getModelTeamConfig: () => ipcRenderer.invoke('llm:getModelTeamConfig'),
  setModelTeamConfig: (config: ModelTeamConfig) => ipcRenderer.invoke('llm:setModelTeamConfig', config),
  getSessionContext: (sessionId: string) => ipcRenderer.invoke('llm:getSessionContext', sessionId),
  requestHandoff: (sessionId: string, targetModel?: string) => ipcRenderer.invoke('llm:requestHandoff', sessionId, targetModel),
  routeTask: (taskDescription: string) => ipcRenderer.invoke('llm:routeTask', taskDescription),
  getModelStats: () => ipcRenderer.invoke('llm:getModelStats'),
  // Skill invocation API
  invokeSkill: (skillName: SkillName, context: string, sourceCLI: CLIType) => ipcRenderer.invoke('llm:invokeSkill', skillName, context, sourceCLI),
  getSkillSettings: () => ipcRenderer.invoke('llm:getSkillSettings'),
  setSkillSettings: (settings: SkillSettings) => ipcRenderer.invoke('llm:setSkillSettings', settings),
  onSkillDetected: (callback: (event: SkillDetectionEvent) => void) => {
    const handler = (_: Electron.IpcRendererEvent, event: SkillDetectionEvent) => {
      callback(event);
    };
    ipcRenderer.on('llm:skillDetected', handler);
    return () => {
      ipcRenderer.removeListener('llm:skillDetected', handler);
    };
  },
};



// App API implementation
export interface AppAPI {
  getHostShell: () => Promise<string>;
  getActiveCLI: () => Promise<string | null>;
  setActiveCLI: (cliType: string) => Promise<void>;
  getPlatform: () => Promise<string>;
  selectIcon: () => Promise<string | null>;
  onActiveCliChanged: (callback: (cliType: string) => void) => () => void;
}

const appAPI: AppAPI = {
  getHostShell: () => ipcRenderer.invoke('app:getHostShell'),
  getActiveCLI: () => ipcRenderer.invoke('app:getActiveCLI'),
  setActiveCLI: (cliType: string) => ipcRenderer.invoke('app:setActiveCLI', cliType),
  getPlatform: () => ipcRenderer.invoke('app:getPlatform'),
  selectIcon: () => ipcRenderer.invoke('app:selectIcon'),
  onActiveCliChanged: (callback: (cliType: string) => void) => {
    const handler = (_: Electron.IpcRendererEvent, cliType: string) => {
      callback(cliType);
    };
    ipcRenderer.on('ide:activeCliChanged', handler);
    return () => {
      ipcRenderer.removeListener('ide:activeCliChanged', handler);
    };
  },
};

// Claude Usage API
export interface ClaudeUsageData {
  sessionPct: number;
  weeklyPct: number;
  resetTime: string;
  weeklyResetTime: string;
  plan: string;
  error?: string;
}

export interface ClaudeUsageAPI {
  getUsage: () => Promise<ClaudeUsageData | null>;
  startPolling: () => Promise<void>;
  stopPolling: () => Promise<void>;
  onUsageUpdate: (callback: (data: ClaudeUsageData) => void) => () => void;
}

const claudeUsageAPI: ClaudeUsageAPI = {
  getUsage: () => ipcRenderer.invoke('claude:getUsage'),
  startPolling: () => ipcRenderer.invoke('claude:startPolling'),
  stopPolling: () => ipcRenderer.invoke('claude:stopPolling'),
  onUsageUpdate: (callback: (data: ClaudeUsageData) => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: ClaudeUsageData) => callback(data);
    ipcRenderer.on('claude:usage-update', handler);
    return () => {
      ipcRenderer.removeListener('claude:usage-update', handler);
    };
  },
};

// Codex Usage API
export interface CodexUsageData {
  sessionPct: number;
  weeklyPct: number;
  resetTime: string;
  weeklyResetTime: string;
  plan: string;
  error?: string;
}

export interface CodexUsageAPI {
  getUsage: () => Promise<CodexUsageData | null>;
  startPolling: () => Promise<void>;
  stopPolling: () => Promise<void>;
  onUsageUpdate: (callback: (data: CodexUsageData) => void) => () => void;
}

const codexUsageAPI: CodexUsageAPI = {
  getUsage: () => ipcRenderer.invoke('codex:getUsage'),
  startPolling: () => ipcRenderer.invoke('codex:startPolling'),
  stopPolling: () => ipcRenderer.invoke('codex:stopPolling'),
  onUsageUpdate: (callback: (data: CodexUsageData) => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: CodexUsageData) => callback(data);
    ipcRenderer.on('codex:usage-update', handler);
    return () => {
      ipcRenderer.removeListener('codex:usage-update', handler);
    };
  },
};

// Gemini Usage API
export interface GeminiModelUsage {
  modelId: string;
  usedPct: number;
  resetTime: string;
}

export interface GeminiUsageData {
  sessionPct: number;
  resetTime: string;
  plan: string;
  models: GeminiModelUsage[];
  error?: string;
}

export interface GeminiUsageAPI {
  getUsage: () => Promise<GeminiUsageData | null>;
  startPolling: () => Promise<void>;
  stopPolling: () => Promise<void>;
  onUsageUpdate: (callback: (data: GeminiUsageData) => void) => () => void;
}

const geminiUsageAPI: GeminiUsageAPI = {
  getUsage: () => ipcRenderer.invoke('gemini:getUsage'),
  startPolling: () => ipcRenderer.invoke('gemini:startPolling'),
  stopPolling: () => ipcRenderer.invoke('gemini:stopPolling'),
  onUsageUpdate: (callback: (data: GeminiUsageData) => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: GeminiUsageData) => callback(data);
    ipcRenderer.on('gemini:usage-update', handler);
    return () => {
      ipcRenderer.removeListener('gemini:usage-update', handler);
    };
  },
};

// Chat API
export interface ClaudeSessionSummary {
  sessionId: string;
  filePath: string;
  cwd: string;
  projectDir: string;
  firstMessage: string;
  lastTimestamp: string;
  hasAiResponse: boolean;
}

export interface ChatAPI {
  getHistory: (chatSessionId: string, limit?: number) => Promise<{ role: string; content: string; timestamp: number }[]>;
  hasHistory: (chatSessionId: string) => Promise<boolean>;
  openWebUI: (chatSessionId: string, ptySessionId: string) => Promise<void>;
  listClaudeSessions: () => Promise<ClaudeSessionSummary[]>;
  getClaudeSessionHistory: (sessionId: string) => Promise<{ role: string; content: string; timestamp: number }[]>;
  getFirstMessage: (claudeSessionId: string) => Promise<string | null>;
}

const chatAPI: ChatAPI = {
  getHistory: (chatSessionId, limit) => ipcRenderer.invoke('chat:getHistory', chatSessionId, limit),
  hasHistory: (chatSessionId) => ipcRenderer.invoke('chat:hasHistory', chatSessionId),
  openWebUI: (chatSessionId, ptySessionId) => ipcRenderer.invoke('chat:openWebUI', chatSessionId, ptySessionId),
  listClaudeSessions: () => ipcRenderer.invoke('chat:listClaudeSessions'),
  getClaudeSessionHistory: (sessionId) => ipcRenderer.invoke('chat:getClaudeSessionHistory', sessionId),
  getFirstMessage: (claudeSessionId) => ipcRenderer.invoke('chat:getFirstMessage', claudeSessionId),
};

contextBridge.exposeInMainWorld('shell', shellAPI);
contextBridge.exposeInMainWorld('store', storeAPI);
contextBridge.exposeInMainWorld('ide', ideAPI);
contextBridge.exposeInMainWorld('localLLM', ollamaAPI);
contextBridge.exposeInMainWorld('app', appAPI);
contextBridge.exposeInMainWorld('claudeUsage', claudeUsageAPI);
contextBridge.exposeInMainWorld('codexUsage', codexUsageAPI);
contextBridge.exposeInMainWorld('geminiUsage', geminiUsageAPI);
contextBridge.exposeInMainWorld('chat', chatAPI);

// Window interface is declared in src/global.d.ts (single source of truth)

// Re-export types for renderer use
export type { ChatSessionInfo as ChatSessionInfoType, CreateChatSessionInput as CreateChatSessionInputType, CLIInstallationInfo as CLIInstallationInfoType };
