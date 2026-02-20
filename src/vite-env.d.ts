/// <reference types="vite/client" />
/// <reference types="vite-plugin-electron/electron-env" />
/// <reference types="vite-plugin-electron-renderer/client" />
/// <reference path="./global.d.ts" />


interface SessionSettings {
  bypassMode: boolean;
  workingDir: string | null;
  theme?: string;
}

interface CustomTheme {
  background: string;
  foreground: string;
  cursor: string;
}

type HealthStatus = 'healthy' | 'rate-limited' | 'exhausted' | 'error' | 'starting' | 'unknown';

interface CLIHealth {
  cliType: string;
  status: HealthStatus;
  lastChecked: number;
  cooldownUntil: number | null;
  errorCount: number;
}

// GPU and Ollama types
interface GPUInfo {
  available: boolean;
  name: string;
  vramMB: number;
  driverVersion: string;
  computeCapability: string;
  capable: boolean;
}

interface OllamaModel {
  name: string;
  size: string;
  modified: string;
  digest: string;
}

interface ModelRecommendation {
  name: string;
  displayName: string;
  description: string;
  minVRAM: number;
  size: string;
  installed: boolean;
}

interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size?: number;
  modified?: number;
}

interface FileContent {
  content: string | null;
  error: string | null;
  size: number;
  language: string;
  lineCount: number;
  modified: number;
}

interface FileChange {
  type: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  path: string;
}

interface ModelSessionStatus {
  active: boolean;
  workingDir: string | null;
}

interface TeamConfig {
  supervisor: CLIType | null;
  customInjection: string;
  enabled: boolean;
  consultCLIs: Record<string, boolean>;
  cliTimeout: number;
  minEffortMinutes: number;
}

interface CLIRegistration {
  cliType: string;
  displayName: string;
  shellCommand: string;
  bypassCommand: string;
  color: string;
}

interface CLIInfo extends CLIRegistration {
  position: number;
  enabled: boolean;
  isBuiltin: boolean;
}

// Window API types are defined in global.d.ts (imports from electron/preload.ts)
// Do NOT duplicate Window interface here — global.d.ts is the single source of truth
