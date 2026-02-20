import { vi } from 'vitest';

// Mock Electron IPC for renderer tests
const mockShellAPI = {
  create: vi.fn(),
  write: vi.fn(),
  resize: vi.fn(),
  kill: vi.fn(),
  onData: vi.fn(() => () => {}),
  onExit: vi.fn(() => () => {}),
  selectDirectory: vi.fn(),
  openLogsDir: vi.fn(),
  clearLogs: vi.fn(),
  exportConversation: vi.fn(),
  openIDEWindow: vi.fn(),
  setTeamModeFile: vi.fn(),
  removeTeamModeFile: vi.fn(),
};

const mockStoreAPI = {
  getSession: vi.fn(),
  setSession: vi.fn(),
  getRecentDirectories: vi.fn(() => []),
  addRecentDirectory: vi.fn(),
  getCustomThemes: vi.fn(() => ({})),
  saveCustomTheme: vi.fn(),
  deleteCustomTheme: vi.fn(),
  getActiveTheme: vi.fn(() => 'dark'),
  setActiveTheme: vi.fn(),
  getTeamMode: vi.fn(),
  setTeamMode: vi.fn(),
  checkTeamModeFromFile: vi.fn(),
  getCurrentSupervisor: vi.fn(),
  detectTeamModeFromFiles: vi.fn(),
};

const mockIDEAPI = {
  getSessionStatus: vi.fn(),
  readDirectory: vi.fn(),
  readFile: vi.fn(),
  watchDirectory: vi.fn(),
  unwatchDirectory: vi.fn(),
  getFileStats: vi.fn(),
  onFileChanged: vi.fn(() => () => {}),
  onSessionStatusChanged: vi.fn(() => () => {}),
  onWorkingDirChanged: vi.fn(() => () => {}),
  onWatchError: vi.fn(() => () => {}),
};

const mockOllamaAPI = {
  getGPUInfo: vi.fn(),
  refreshGPUInfo: vi.fn(),
  getModels: vi.fn(() => []),
  getRecommendations: vi.fn(() => []),
  pullModel: vi.fn(),
  deleteModel: vi.fn(),
  getSelectedModel: vi.fn(),
  setSelectedModel: vi.fn(),
  installPrereqs: vi.fn(),
  checkInstalled: vi.fn(),
  onPullProgress: vi.fn(() => () => {}),
  getModelTeamConfig: vi.fn(),
  setModelTeamConfig: vi.fn(),
  getSessionContext: vi.fn(),
  requestHandoff: vi.fn(),
  routeTask: vi.fn(),
  getModelStats: vi.fn(),
  invokeSkill: vi.fn(),
  getSkillSettings: vi.fn(),
  setSkillSettings: vi.fn(),
  onSkillDetected: vi.fn(() => () => {}),
};

// Set up global window mocks
Object.defineProperty(globalThis, 'window', {
  value: {
    ...globalThis.window,
    shell: mockShellAPI,
    store: mockStoreAPI,
    ide: mockIDEAPI,
    localLLM: mockOllamaAPI,
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  },
  writable: true,
});

export { mockShellAPI, mockStoreAPI, mockIDEAPI, mockOllamaAPI };
