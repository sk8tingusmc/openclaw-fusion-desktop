import { app, BrowserWindow, ipcMain, screen, dialog, Tray, Menu, nativeImage, net } from 'electron';
import path, { join } from 'path';
import { execFile, exec, execSync, spawn } from 'child_process';
import * as pty from '@lydell/node-pty';
import { store } from './database/store-compat';
import { getDb, closeDb } from './database/db';
import { migrateFromElectronStore } from './database/migrate';
import * as fs from 'fs';
import * as os from 'os';
import { createIDEWindow, registerIDEHandlers, notifySessionStatusChange, notifyWorkingDirChange, notifyActiveCliChange } from './ideWindow';
import { stripAnsi, deduplicateStreamingWords } from './utils/ansi';
import { isNoiseLine, extractResponseContent } from './utils/response';
import { detectPlatform, buildCLIConfig, wrapForPlatform, PlatformType, detectHostShell, KNOWN_CLI_BINARIES, buildDetectionCommand, KNOWN_WINDOWS_PATHS, getCLIInstallInfo } from './platform';
import { HealthMonitor } from './health-monitor';
import { SessionIntel } from './session-intelligence';
import type { CLIType } from '../src/types';
import { validateModelName, validateShellCommand, validateCLIId, validateIconDataUrl } from './utils/sanitize';
import { assertString, assertCLIType, assertPositiveInt, assertBoolean, assertStringArray } from './utils/validate-ipc';
import { startChatServer, stopChatServer, getChatServerPort, setChatServerWriteFn, setChatServerGetActivePtyFn, setChatServerCreatePtyFn, setChatServerKillPtyFn, setChatServerCreateNewSessionFn } from './chat-server';

// On native Linux (not WSL), disable the SUID sandbox. Electron's SUID sandbox
// requires chrome-sandbox to be owned by root with the setuid bit, which is not
// set up in most development/portable environments. Without this, the app fails
// to launch with "FATAL:setuid_sandbox_host.cc" errors on many Linux distros.
if (process.platform === 'linux' && !process.env.WSL_DISTRO_NAME) {
  app.commandLine.appendSwitch('no-sandbox');
}

// Single instance lock — if another instance is already running, focus it instead
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// When launched from WSL (indicated by --vite-dev-url arg), Electron's cache directory
// is inaccessible to the Windows GPU process, causing compositor failure (black screen).
// Disable hardware acceleration to use software rendering instead.
const launchedFromWSL = process.argv.some(a => a.startsWith('--vite-dev-url='));
if (launchedFromWSL) {
  app.disableHardwareAcceleration();
}

// GPU and Ollama types
export interface GPUInfo {
  available: boolean;
  name: string;
  vramMB: number;
  driverVersion: string;
  computeCapability: string;
  capable: boolean; // Can run local LLMs (>= 4GB VRAM)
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
  minVRAM: number; // MB
  size: string;
  installed: boolean;
}

// Model recommendations based on VRAM tiers
const MODEL_RECOMMENDATIONS: Omit<ModelRecommendation, 'installed'>[] = [
  { name: 'phi3', displayName: 'Phi-3 Mini', description: 'Microsoft lightweight model', minVRAM: 4000, size: '2.3 GB' },
  { name: 'gemma:2b', displayName: 'Gemma 2B', description: 'Google compact model', minVRAM: 4000, size: '1.7 GB' },
  { name: 'llama3:8b', displayName: 'Llama 3 8B', description: 'Meta general purpose', minVRAM: 6000, size: '4.7 GB' },
  { name: 'mistral', displayName: 'Mistral 7B', description: 'Fast and capable', minVRAM: 6000, size: '4.1 GB' },
  { name: 'deepseek-r1', displayName: 'DeepSeek R1', description: 'Strong reasoning model', minVRAM: 8000, size: '5.2 GB' },
  { name: 'codellama:13b', displayName: 'Code Llama 13B', description: 'Code-focused model', minVRAM: 10000, size: '7.4 GB' },
  { name: 'qwen3-coder:14b', displayName: 'Qwen 3 Coder 14B', description: 'Alibaba coding model', minVRAM: 12000, size: '8.9 GB' },
  { name: 'mixtral', displayName: 'Mixtral 8x7B', description: 'MoE powerful model', minVRAM: 16000, size: '26 GB' },
  { name: 'qwen3-coder:30b', displayName: 'Qwen 3 Coder 30B', description: 'Large coding model', minVRAM: 20000, size: '18 GB' },
  { name: 'llama3:70b', displayName: 'Llama 3 70B', description: 'Largest Llama model', minVRAM: 40000, size: '40 GB' },
];

// Store is now initialized via database/store-compat.ts
// All session persistence handled by SQLite

// Platform detection and health monitoring
const platform = detectPlatform();
const healthMonitor = new HealthMonitor();
const sessionIntel = new SessionIntel();

// Conversation logging setup - logs only prompts and responses, not raw PTY output
// All conversation logs stored in SQLite conversation_logs table

interface ConversationState {
  cliType: string;
  chatSessionId?: string;       // Links to chat_sessions.id from the UI
  inputBuffer: string;          // Accumulates user keystrokes
  outputBuffer: string;         // Accumulates CLI output
  lastOutputTime: number;       // When we last received output
  isAwaitingResponse: boolean;  // True after Enter pressed, waiting for response
  responseStarted: boolean;     // True once we detect response content
  flushTimer: NodeJS.Timeout | null;  // Timer to flush response after quiet period
}

const conversationStates: Map<string, ConversationState> = new Map();

// Chat history lives in Claude's JSONL files, not in our DB.
function appendToLog(_cliType: string, _content: string, _chatSessionId?: string): void {
  // no-op — conversation_logs is not used
}


function createConversationLog(sessionId: string, cliType: string, chatSessionId?: string): void {
  // No session headers - just track the conversation state
  conversationStates.set(sessionId, {
    cliType,
    chatSessionId,
    inputBuffer: '',
    outputBuffer: '',
    lastOutputTime: Date.now(),
    isAwaitingResponse: false,
    responseStarted: false,
    flushTimer: null,
  });
}

function flushResponse(sessionId: string): void {
  const state = conversationStates.get(sessionId);
  if (!state || !state.responseStarted) return;

  // Extract clean response from the raw TUI output
  const response = extractResponseContent(state.outputBuffer, state.cliType);

  if (response) {
    appendToLog(state.cliType, `[AI]: ${response}\n\n`, state.chatSessionId);
  }

  // Reset state
  state.isAwaitingResponse = false;
  state.responseStarted = false;
  state.outputBuffer = '';
  if (state.flushTimer) {
    clearTimeout(state.flushTimer);
    state.flushTimer = null;
  }
}

function handleUserInput(sessionId: string, data: string): void {
  const state = conversationStates.get(sessionId);
  if (!state) return;

  // Check if Enter was pressed (submit)
  if (data.includes('\r') || data.includes('\n')) {
    // Flush any pending response first
    if (state.isAwaitingResponse && state.responseStarted) {
      flushResponse(sessionId);
    }

    // Extract any text before the newline and add to buffer
    const parts = data.split(/[\r\n]/);
    if (parts[0]) {
      state.inputBuffer += parts[0];
    }

    // User submitted input
    const input = state.inputBuffer.trim();
    if (input && !input.startsWith('/')) {  // Don't log slash commands
      appendToLog(state.cliType, `[USER]: ${input}\n\n`, state.chatSessionId);
      state.isAwaitingResponse = true;
      state.responseStarted = false;
      state.outputBuffer = '';
    }
    state.inputBuffer = '';
  } else if (data === '\x7f' || data === '\b') {
    // Backspace - remove last character
    state.inputBuffer = state.inputBuffer.slice(0, -1);
  } else {
    // Handle both single characters and bulk input (paste, fast typing)
    // Strip ALL escape sequences first (CSI, SS3, OSC, and leftover bracket sequences)
    const sanitized = data
      .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')  // CSI sequences
      .replace(/\x1b[OPQRSTUVWXYZo]/g, '')      // SS3 sequences (arrow keys etc)
      .replace(/\x1b\][^\x07]*\x07/g, '')       // OSC sequences (bell terminated)
      .replace(/\x1b\][^\x1b]*\x1b\\/g, '')     // OSC sequences (ST terminated)
      .replace(/\x1b[A-Za-z]/g, '')             // Simple escape sequences
      .replace(/\[([A-Z]|\d+[A-Z~])/g, '')      // Leftover bracket sequences like [O, [I, [D, [200~
      .replace(/[\x00-\x1f\x7f]/g, '');         // Control characters
    if (sanitized) {
      state.inputBuffer += sanitized;
    }
  }
}

function handleCliOutput(sessionId: string, data: string): void {
  const state = conversationStates.get(sessionId);
  if (!state) return;

  // Only process output if we're awaiting a response
  if (!state.isAwaitingResponse) return;

  // Buffer raw data - extractResponseContent will do the cleaning
  state.responseStarted = true;
  state.outputBuffer += data;
  state.lastOutputTime = Date.now();

  const flushDelayMs = state.cliType === 'claude' ? 12000 : 3000;
  const cleanData = stripAnsi(data).replace(/\r/g, '\n');
  const promptDetected = state.cliType === 'claude'
    ? /(?:^|\n)\s*>\s*(?:\n|$)/.test(cleanData)
    : false;

  // Detect Claude's ❯ prompt or a second user prompt appearing in the buffer.
  // This indicates the response is done and a new turn has started - flush immediately.
  const secondPromptDetected = state.cliType === 'claude'
    && state.outputBuffer.length > 200
    && /❯/.test(cleanData);

  if (secondPromptDetected) {
    flushResponse(sessionId);
    return;
  }

  // Claude can pause mid-response; if the prompt reappears, don't flush immediately.
  // Instead, wait a bit longer to catch trailing content that may still be streaming.
  if (promptDetected) {
    // Let it buffer for a bit longer instead of flushing immediately
    if (state.flushTimer) {
      clearTimeout(state.flushTimer);
    }
    state.flushTimer = setTimeout(() => {
      flushResponse(sessionId);
    }, 500);
    return;
  }

  // Reset flush timer - flush after quiet period (give time for full response)
  if (state.flushTimer) {
    clearTimeout(state.flushTimer);
  }
  state.flushTimer = setTimeout(() => {
    flushResponse(sessionId);
  }, flushDelayMs);
}

function closeConversationLog(sessionId: string): void {
  const state = conversationStates.get(sessionId);
  if (state) {
    // Flush any pending response
    if (state.responseStarted && state.outputBuffer) {
      flushResponse(sessionId);
    }
    if (state.flushTimer) {
      clearTimeout(state.flushTimer);
    }
    // No session end marker - just clean up
    conversationStates.delete(sessionId);
  }
}

/**
 * Periodic sweep: clean up conversation states where the PTY process no longer exists.
 * Prevents memory leaks from abnormal PTY exits that bypass onExit callbacks.
 */
function sweepOrphanedConversationStates(): void {
  for (const [sessionId, state] of conversationStates) {
    if (!shellProcesses.has(sessionId)) {
      if (state.flushTimer) clearTimeout(state.flushTimer);
      conversationStates.delete(sessionId);
    }
  }
}
// Run sweep every 60 seconds
setInterval(sweepOrphanedConversationStates, 60_000);

function clearAllLogs(): void {
  try {
    const db = getDb();
    db.prepare('DELETE FROM conversation_logs').run();
  } catch (err) {
    console.error('Failed to clear logs:', err);
  }
}

// Legacy function names for compatibility
function createLogStream(sessionId: string, cliType: string, chatSessionId?: string) {
  createConversationLog(sessionId, cliType, chatSessionId);
}

function writeToLog(sessionId: string, data: string) {
  handleCliOutput(sessionId, data);
}

function closeLogStream(sessionId: string) {
  closeConversationLog(sessionId);
}

// __dirname is available in CJS format (provided by esbuild bundle)

// Check if WSL is available - returns true only if the detected distro works
function checkWslExists(): Promise<boolean> {
  const distro = detectWslDistro();
  const timeouts = [5000, 10000, 15000];
  return new Promise((resolve) => {
    let attempt = 0;
    const tryCheck = () => {
      const timeout = timeouts[attempt] || 15000;
      exec(`wsl -d ${distro} -- echo ok`, { timeout }, (err, stdout) => {
        if (!err && stdout.includes('ok')) {
          resolve(true);
        } else {
          attempt++;
          if (attempt < timeouts.length) {
            tryCheck();
          } else {
            resolve(false);
          }
        }
      });
    };
    tryCheck();
  });
}

// Cached GPU info
let cachedGpuInfo: GPUInfo | null = null;

// Detect GPU capabilities via WSL nvidia-smi
function detectGPU(): Promise<GPUInfo> {
  return new Promise((resolve) => {
    // Check cached first
    const cached = store.get('llmState.gpuInfo');
    if (cached) {
      cachedGpuInfo = cached;
    }

    // Skip GPU detection on macOS (no NVIDIA GPUs)
    if (platform === 'macos') {
      const noGpu: GPUInfo = {
        available: false,
        name: 'No GPU detected',
        vramMB: 0,
        driverVersion: '',
        computeCapability: '',
        capable: false,
      };
      store.set('llmState.gpuInfo', noGpu);
      cachedGpuInfo = noGpu;
      resolve(noGpu);
      return;
    }

    // Build platform-appropriate nvidia-smi command
    let nvidiaSmiCmd: string;
    if (platform === 'wsl') {
      nvidiaSmiCmd = `wsl -d ${detectWslDistro()} -- nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader,nounits`;
    } else if (platform === 'windows') {
      nvidiaSmiCmd = 'nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader,nounits';
    } else {
      // linux
      nvidiaSmiCmd = 'nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader,nounits';
    }

    exec(nvidiaSmiCmd,
      { timeout: 10000 },
      (err, stdout, stderr) => {
        if (err || !stdout.trim()) {
          if (err) {
            console.warn('[GPU] nvidia-smi failed — GPU stats unavailable:', err.message);
          } else {
            console.warn('[GPU] nvidia-smi returned empty output — no NVIDIA GPU found');
          }
          const noGpu: GPUInfo = {
            available: false,
            name: 'No GPU detected',
            vramMB: 0,
            driverVersion: '',
            computeCapability: '',
            capable: false,
          };
          store.set('llmState.gpuInfo', noGpu);
          cachedGpuInfo = noGpu;
          resolve(noGpu);
          return;
        }

        // Parse: "NVIDIA GeForce RTX 4080 SUPER, 16376, 580.97, 8.9"
        const parts = stdout.trim().split(',').map(s => s.trim());
        const vramMB = parseInt(parts[1]) || 0;
        const gpuInfo: GPUInfo = {
          available: true,
          name: parts[0] || 'Unknown GPU',
          vramMB,
          driverVersion: parts[2] || '',
          computeCapability: parts[3] || '',
          capable: vramMB >= 4000, // At least 4GB for basic models
        };

        store.set('llmState.gpuInfo', gpuInfo);
        cachedGpuInfo = gpuInfo;
        resolve(gpuInfo);
      }
    );
  });
}

// Check if Ollama is installed (platform-aware)
function checkOllamaExists(): Promise<boolean> {
  return new Promise((resolve) => {
    let cmd: string;
    if (platform === 'wsl') {
      cmd = `wsl -d ${detectWslDistro()} -- which ollama`;
    } else if (platform === 'windows') {
      cmd = 'where ollama';
    } else {
      cmd = 'which ollama';
    }
    exec(cmd, { timeout: 5000 }, (err, stdout) => {
      resolve(!err && stdout.includes('ollama'));
    });
  });
}

// Check if LLM CLI is installed (platform-aware, needs login shell for ~/.local/bin)
function checkLLMExists(): Promise<boolean> {
  return new Promise((resolve) => {
    let cmd: string;
    if (platform === 'wsl') {
      cmd = `wsl -d ${detectWslDistro()} -- bash -lc "which llm"`;
    } else if (platform === 'windows') {
      cmd = 'where llm';
    } else if (platform === 'macos') {
      cmd = 'zsh -lc "which llm"';
    } else {
      cmd = 'bash -lc "which llm"';
    }
    exec(cmd, { timeout: 5000 }, (err, stdout) => {
      resolve(!err && stdout.includes('llm'));
    });
  });
}

// Resolve the ollama binary path — checks DB, then fallback paths, then bare 'ollama'
function resolveOllamaBinary(): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT shell_command FROM cli_registry WHERE cli_type = ? AND platform = ?').get('llm', platform) as any;
    // shell_command may be like "C:\...\ollama.exe run" — strip the " run" suffix
    if (row?.shell_command && row.shell_command !== 'ollama run' && row.shell_command !== '') {
      return row.shell_command.replace(/\s+run\s*$/, '');
    }
  } catch {}
  if (platform === 'windows') {
    const full = checkWindowsFallbackPaths('ollama');
    if (full) return full;
  }
  return 'ollama';
}

// Get list of installed Ollama models (platform-aware)
function getOllamaModels(): Promise<OllamaModel[]> {
  return new Promise((resolve) => {
    let cmd: string;
    if (platform === 'wsl') {
      cmd = `wsl -d ${detectWslDistro()} -- ollama list`;
    } else {
      const binary = resolveOllamaBinary();
      cmd = `"${binary}" list`;
    }
    exec(cmd, { timeout: 10000 }, (err, stdout) => {
      if (err || !stdout.trim()) {
        resolve([]);
        return;
      }

      // Parse output: "NAME                  ID              SIZE      MODIFIED"
      const lines = stdout.trim().split('\n').slice(1); // Skip header
      const models: OllamaModel[] = lines.map(line => {
        const parts = line.split(/\s{2,}/); // Split by 2+ spaces
        return {
          name: parts[0]?.replace(':latest', '') || '',
          digest: parts[1] || '',
          size: parts[2] || '',
          modified: parts[3] || '',
        };
      }).filter(m => m.name);

      // Update store
      store.set('llmState.installedModels', models.map(m => m.name));
      resolve(models);
    });
  });
}

// Get model recommendations based on GPU VRAM
function getModelRecommendations(vramMB: number, installedModels: string[]): ModelRecommendation[] {
  return MODEL_RECOMMENDATIONS
    .filter(m => m.minVRAM <= vramMB)
    .map(m => ({
      ...m,
      installed: installedModels.some(installed =>
        installed.startsWith(m.name.split(':')[0]) || installed === m.name
      ),
    }));
}

// Install/pull an Ollama model
function pullOllamaModel(modelName: string, onProgress?: (progress: string) => void): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const safeName = validateModelName(modelName);

    let proc: ReturnType<typeof spawn>;
    if (platform === 'wsl') {
      proc = spawn('wsl', ['-d', detectWslDistro(), '--', 'bash', '-lc', `ollama pull ${safeName}`], { stdio: 'pipe' });
    } else if (platform === 'windows') {
      const binary = resolveOllamaBinary();
      proc = spawn(binary, ['pull', safeName], { stdio: 'pipe' });
    } else if (platform === 'macos') {
      proc = spawn('zsh', ['-lc', `ollama pull ${safeName}`], { stdio: 'pipe' });
    } else {
      proc = spawn('bash', ['-lc', `ollama pull ${safeName}`], { stdio: 'pipe' });
    }

    let lastProgress = '';

    proc.stdout?.on('data', (data: Buffer) => {
      const output = data.toString();
      // Ollama shows progress like: "pulling manifest... 100%"
      if (onProgress && output !== lastProgress) {
        lastProgress = output;
        onProgress(output.trim());
      }
    });

    proc.stderr?.on('data', (data: Buffer) => {
      const output = data.toString();
      if (onProgress) {
        onProgress(output.trim());
      }
    });

    proc.on('close', async (code) => {
      if (code === 0) {
        // Refresh model list before resolving
        try { await getOllamaModels(); } catch { /**/ }
        resolve({ success: true });
      } else {
        console.error(`Failed to pull model ${safeName}, exit code: ${code}`);
        resolve({ success: false, error: `Exit code: ${code}` });
      }
    });

    proc.on('error', (err) => {
      console.error(`Error pulling model ${safeName}:`, err.message);
      resolve({ success: false, error: err.message });
    });
  });
}

// Delete an Ollama model (platform-aware)
function deleteOllamaModel(modelName: string): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const safeName = validateModelName(modelName);

    let cmd: string;
    let args: string[];
    if (platform === 'wsl') {
      cmd = 'wsl';
      args = ['-d', detectWslDistro(), '--', 'ollama', 'rm', safeName];
    } else {
      cmd = resolveOllamaBinary();
      args = ['rm', safeName];
    }

    execFile(cmd, args, { timeout: 30000 }, async (err) => {
      if (err) {
        console.error(`Failed to delete model ${safeName}:`, err.message);
        resolve({ success: false, error: err.message });
        return;
      }
      try { await getOllamaModels(); } catch { /**/ }
      resolve({ success: true });
    });
  });
}

const shellProcesses: Map<string, pty.IPty> = new Map();
// Track resume session IDs per PTY (ptySessionId → claudeResumeId)
const sessionResumeIds: Map<string, string> = new Map();
// Invisible (headless) PTY sessions spawned by the chat web UI
const invisiblePtySessions: Set<string> = new Set();

// Track active sessions and their CLI types for IDE window
const sessionCliTypes: Map<string, string> = new Map();
const sessionWorkingDirs: Map<string, string | null> = new Map();

/**
 * Centralized session cleanup — removes a session from ALL tracking maps.
 * Prevents map desync when individual deletions are scattered across the codebase.
 */
function cleanupSessionMaps(sessionId: string): void {
  shellProcesses.delete(sessionId);
  sessionResumeIds.delete(sessionId);
  invisiblePtySessions.delete(sessionId);
  sessionCliTypes.delete(sessionId);
  sessionWorkingDirs.delete(sessionId);
}

// Track the active CLI tab from main window for IDE sync
let mainWindowActiveCLI: string | null = null;

// Get session status for all CLI types
function getSessionStatus(): Record<string, { active: boolean; workingDir: string | null }> {
  const status: Record<string, { active: boolean; workingDir: string | null }> = {};

  // Get installed CLIs from DB
  const db = getDb();
  const rows = db.prepare('SELECT cli_type FROM cli_registry WHERE platform = ? AND installed = 1').all(platform) as any[];
  const cliTypes = rows.map(r => r.cli_type);

  for (const cli of cliTypes) {
    // Find if there's an active session for this CLI type
    let active = false;
    let workingDir: string | null = null;

    for (const [sessionId, cliType] of Array.from(sessionCliTypes.entries())) {
      if (cliType === cli && shellProcesses.has(sessionId)) {
        active = true;
        workingDir = sessionWorkingDirs.get(sessionId) || null;
        break;
      }
    }

    // Fall back to stored session data if no active session
    if (!active) {
      const storedSession = store.get(`sessions.${cli}`);
      workingDir = storedSession?.workingDir || null;
    }

    status[cli] = { active, workingDir };
  }

  return status;
}

const MAX_ICON_FILE_BYTES = 2 * 1024 * 1024;

function normalizeAndValidateDirectoryPath(inputPath: string, label: string = 'workingDir'): string {
  const normalized = path.normalize(path.resolve(assertString(inputPath, label, 1024).trim()));
  if (!path.isAbsolute(normalized)) {
    throw new Error(`${label} must be an absolute path`);
  }
  if (!fs.existsSync(normalized)) {
    throw new Error(`${label} does not exist`);
  }
  const stat = fs.statSync(normalized);
  if (!stat.isDirectory()) {
    throw new Error(`${label} must be a directory`);
  }
  return normalized;
}

function isKnownWorkingDirectory(dirPath: string): boolean {
  const normalized = path.normalize(path.resolve(dirPath));
  const status = getSessionStatus();

  for (const value of Object.values(status)) {
    if (!value?.workingDir) continue;
    try {
      const sessionDir = path.normalize(path.resolve(value.workingDir));
      if (sessionDir === normalized) return true;
    } catch {
      // Ignore malformed paths
    }
  }

  return false;
}

function killTree(pid: number) {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], (err) => {
      if (err) console.error('taskkill error:', err);
    });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch (e) {
      console.error('kill error:', e);
    }
  }
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let wslAvailable = false;
let wslDistroName: string | null = null;

// Detect the default WSL distribution name dynamically
function detectWslDistro(): string {
  if (wslDistroName) return wslDistroName;

  // Check if passed via CLI arg (from launcher)
  const distroArg = process.argv.find(a => a.startsWith('--wsl-distro='));
  if (distroArg) {
    wslDistroName = distroArg.split('=')[1] || 'Ubuntu';
    return wslDistroName;
  }

  // Try to detect via 'wsl --list --quiet' (first line is the default distro)
  try {
    const output = execSync('wsl --list --quiet', { encoding: 'utf-8', timeout: 5000 })
      .replace(/\0/g, '') // wsl --list outputs UTF-16 with null bytes on some systems
      .trim();
    const firstLine = output.split('\n').map(l => l.trim()).filter(Boolean)[0];
    if (firstLine) {
      wslDistroName = firstLine;
      return wslDistroName;
    }
  } catch {}

  // Fallback to env var or Ubuntu as last resort
  wslDistroName = process.env.WSL_DISTRO_NAME || 'Ubuntu';
  return wslDistroName;
}
let isQuitting = false;

function sendToMainWindow(channel: string, ...args: any[]) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    mainWindow.webContents.send(channel, ...args);
  }
}

// Module-level reference so IPC handlers can refresh the tray
let updateTrayMenu: (() => void) | null = null;

function createSystemTray() {
  // Destroy existing tray to prevent duplicates
  if (tray) {
    tray.destroy();
    tray = null;
  }

  // Use a dedicated, smaller Windows tray icon to improve clarity.
  const iconPath = process.platform === 'win32'
    ? join(__dirname, '../assets/Claw Fusion.tray.ico')
    : join(__dirname, '../assets/Claw Fusion.png');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(process.platform === 'win32' ? icon : icon.resize({ width: 16, height: 16 }));

  updateTrayMenu = () => {
    // Get installed+enabled CLIs from DB
    const db = getDb();
    const rows = db.prepare('SELECT cli_type, display_name FROM cli_registry WHERE platform = ? AND installed = 1 AND enabled = 1 ORDER BY position ASC').all(platform) as any[];

    const cliMenuItems = rows.map((row: any) => ({
      label: row.display_name,
      click: () => {
        mainWindow?.show();
        mainWindow?.webContents.send('switch-cli', row.cli_type);
      },
    }));

    const contextMenu = Menu.buildFromTemplate([
      { label: 'Claw Fusion Desktop', enabled: false },
      { type: 'separator' },
      ...cliMenuItems,
      { type: 'separator' },
      {
        label: 'IDE View',
        click: () => {
          createIDEWindow(mainWindow);
        },
      },
      {
        label: 'Show Window',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray?.setContextMenu(contextMenu);
  };

  updateTrayMenu();
  tray.setToolTip('Claw Fusion Desktop');

  tray.on('click', () => {
    if (mainWindow?.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow?.show();
      mainWindow?.focus();
    }
  });
}

function createWindow() {
  // Remove default menu to allow Ctrl+F to pass through to renderer
  Menu.setApplicationMenu(null);

  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
  const savedBounds = store.get('windowBounds');
  const iconPath = process.platform === 'win32'
    ? join(__dirname, '../assets/Claw Fusion.ico')
    : join(__dirname, '../assets/Claw Fusion.png');

  // Validate saved bounds - reject if too small or off-screen
  const MIN_WIDTH = 800;
  const MIN_HEIGHT = 600;
  const boundsValid = savedBounds &&
    savedBounds.width >= MIN_WIDTH &&
    savedBounds.height >= MIN_HEIGHT &&
    (savedBounds.x === undefined || savedBounds.x >= -100) &&
    (savedBounds.y === undefined || savedBounds.y >= -100) &&
    (savedBounds.x === undefined || savedBounds.x < screenWidth + 100) &&
    (savedBounds.y === undefined || savedBounds.y < screenHeight + 100);

  mainWindow = new BrowserWindow({
    width: boundsValid ? savedBounds!.width : screenWidth,
    height: boundsValid ? savedBounds!.height : screenHeight,
    x: boundsValid ? savedBounds!.x : undefined,
    y: boundsValid ? savedBounds!.y : undefined,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false, // Don't show until ready - prevents flash
    frame: true,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const }
      : process.platform === 'win32'
        ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#0d1117', symbolColor: '#e6edf3', height: 40 } }
        : {}),
    backgroundColor: '#0d1117',
    icon: iconPath,
    webPreferences: { preload: join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true },
  });

  // Maximize on first launch or if saved bounds were invalid
  if (!boundsValid) {
    mainWindow.maximize();
  }

  // Show window once content is ready (prevents white flash)
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    const viteArg = process.argv.find(a => a.startsWith('--vite-dev-url='));
    const devUrl = viteArg ? viteArg.split('=')[1] : 'http://localhost:5173';
    console.log(`Loading dev URL: ${devUrl}`);
    mainWindow.loadURL(devUrl).catch((err: Error) => {
      console.error(`Failed to load ${devUrl}:`, err.message);
    });
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    const indexPath = join(__dirname, '../dist/index.html');
    mainWindow.loadFile(indexPath);
  }

  // Save window bounds on resize/move
  mainWindow.on('resize', () => {
    if (mainWindow && !mainWindow.isMaximized()) {
      const bounds = mainWindow.getBounds();
      store.set('windowBounds', bounds);
    }
  });

  mainWindow.on('move', () => {
    if (mainWindow && !mainWindow.isMaximized()) {
      const bounds = mainWindow.getBounds();
      store.set('windowBounds', bounds);
    }
  });

  // Minimize to tray instead of closing
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      // Just hiding to tray - don't clean up Team Mode
      event.preventDefault();
      mainWindow?.hide();
    } else {
      // Actually quitting - clean up Team Mode files
      cleanupTeamModeOnExit();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    shellProcesses.forEach((proc) => {
      try { proc.kill(); } catch (e) { console.error('proc.kill on close:', e); }
    });
    shellProcesses.clear();
    sessionResumeIds.clear();
    invisiblePtySessions.clear();
    sessionCliTypes.clear();
    sessionWorkingDirs.clear();
  });

  // Create system tray after window
  createSystemTray();
}

// IPC handlers...
ipcMain.handle('shell:create', async (_, cliType: string, bypassMode: boolean = false, workingDir?: string, modelName?: string, chatSessionId?: string, initialCols?: number, initialRows?: number, resumeSessionId?: string) => {
  assertCLIType(cliType);
  assertBoolean(bypassMode, 'bypassMode');
  if (workingDir !== undefined) {
    workingDir = normalizeAndValidateDirectoryPath(workingDir, 'workingDir');
  }
  if (modelName !== undefined) {
    modelName = validateModelName(modelName);
  }
  if (chatSessionId !== undefined) {
    assertString(chatSessionId, 'chatSessionId', 128);
  }
  if (resumeSessionId !== undefined) {
    assertString(resumeSessionId, 'resumeSessionId', 256);
  }
  const spawnCols = (initialCols && initialCols > 0) ? initialCols : 220;
  const spawnRows = (initialRows && initialRows > 0) ? initialRows : 50;

  // For LLM, get selected model from store if not provided
  if (cliType === 'llm' && !modelName) {
    modelName = store.get('llmState.selectedModel') || 'llama3';
  }

  const sessionId = `${cliType}-${Date.now()}`;

  // Check DB for custom shell command (e.g., full path set during detection)
  let cliConfig;
  const db = getDb();
  const regRow = db.prepare('SELECT shell_command, bypass_command FROM cli_registry WHERE cli_type = ? AND platform = ?').get(cliType, platform) as any;
  const dbCmd = bypassMode ? regRow?.bypass_command : regRow?.shell_command;

  if (dbCmd && dbCmd !== '' && dbCmd !== cliType) {
    // Use DB command (may contain full path)
    let cmd = dbCmd;
    if (cliType === 'llm' && modelName) {
      cmd = `${cmd} ${modelName}`;
    }
    // Append --resume flag for Claude if resumeSessionId provided
    if (cliType === 'claude' && resumeSessionId) {
      cmd = `${cmd} --resume ${resumeSessionId}`;
    }
    cliConfig = wrapForPlatform(cmd, platform);
  } else {
    // For Claude with a resumeSessionId, append --resume
    let effectiveModelName = modelName;
    let resumeFlag = (cliType === 'claude' && resumeSessionId) ? ` --resume ${resumeSessionId}` : '';
    if (resumeFlag) {
      const baseCmd = buildCLIConfig(cliType, platform, bypassMode, effectiveModelName);
      // Inject --resume into the command string
      const lastArg = baseCmd.args[baseCmd.args.length - 1];
      baseCmd.args[baseCmd.args.length - 1] = lastArg + resumeFlag;
      cliConfig = baseCmd;
    } else {
      cliConfig = buildCLIConfig(cliType, platform, bypassMode, effectiveModelName);
    }
  }

  const cwd = workingDir || os.homedir();
  const env = { ...process.env } as { [key: string]: string };
  // Remove CLAUDECODE env var so spawned Claude CLI doesn't think it's a nested session
  delete env.CLAUDECODE;
  if (bypassMode && cliType === 'claude') env.CLAUDE_BYPASS_PERMISSIONS_ACCEPTED = '1';

  // Inject platform instructions on native Linux
  if (platform === 'linux') {
    const instructionFile = CLI_INSTRUCTION_FILES[cliType];
    if (instructionFile) {
      // Clean platform instructions from previous working directory if changed
      const prevSession = store.get(`sessions.${cliType}`) as { workingDir?: string } | undefined;
      const prevDir = prevSession?.workingDir;
      if (prevDir && prevDir !== cwd) {
        const prevFilePath = join(prevDir, instructionFile);
        try {
          if (hasPlatformInstructions(prevFilePath)) {
            removePlatformInstructionsFromFile(prevFilePath);
          }
        } catch (err) {
          console.error(`Failed to clean platform instructions from ${prevFilePath}:`, err);
        }
      }

      // Inject platform instructions into new working directory
      const filePath = join(cwd, instructionFile);
      try {
        addPlatformInstructionsToFile(filePath);
      } catch (err) {
        console.error(`Failed to inject platform instructions into ${filePath}:`, err);
      }
    }
  }

  try {
    const proc = pty.spawn(cliConfig.shell, cliConfig.args, { name: 'xterm-256color', cols: spawnCols, rows: spawnRows, cwd, env });
    shellProcesses.set(sessionId, proc);
    if (resumeSessionId) sessionResumeIds.set(sessionId, resumeSessionId);

    // Track session for IDE window
    sessionCliTypes.set(sessionId, cliType);
    sessionWorkingDirs.set(sessionId, workingDir || null);
    notifySessionStatusChange(getSessionStatus());
    if (workingDir) {
      notifyWorkingDirChange(cliType, workingDir);
    }

    // Create log stream for this session
    createLogStream(sessionId, cliType, chatSessionId);

    proc.onData((data: string) => {
      sendToMainWindow('shell:data', sessionId, data);
      writeToLog(sessionId, data);
      monitorSkillDetection(sessionId, data);
    });
    proc.onExit(({ exitCode }) => {
      sendToMainWindow('shell:exit', sessionId, exitCode);
      closeLogStream(sessionId);
      cleanupSessionMaps(sessionId);
      notifySessionStatusChange(getSessionStatus());
    });

    // For resumed Claude sessions, find and store the JSONL path in DB so the chat UI can read it.
    if (cliType === 'claude' && resumeSessionId && chatSessionId) {
      const claudeDir = path.join(os.homedir(), '.claude', 'projects');
      try {
        for (const d of fs.readdirSync(claudeDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
          const fp = path.join(claudeDir, d.name, `${resumeSessionId}.jsonl`);
          if (fs.existsSync(fp)) {
            store.updateChatSession(chatSessionId, { jsonlPath: fp } as any);
            break;
          }
        }
      } catch { /**/ }
    }

    // Auto-detect the Claude session ID from ~/.claude/projects/ JSONL files.
    // Snapshot ALL existing JSONL files at start — only detect truly NEW files created by this PTY.
    if (cliType === 'claude' && chatSessionId && !resumeSessionId) {
      const claudeDir = path.join(os.homedir(), '.claude', 'projects');
      const existingIds = new Set<string>();
      try {
        for (const d of fs.readdirSync(claudeDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
          try {
            for (const f of fs.readdirSync(path.join(claudeDir, d.name))) {
              if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/.test(f))
                existingIds.add(f.replace('.jsonl', ''));
            }
          } catch { /**/ }
        }
      } catch { /**/ }

      const poll = (attempt: number) => {
        if (attempt >= 30) return; // give up after 15s
        try {
          for (const d of fs.readdirSync(claudeDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
            try {
              for (const f of fs.readdirSync(path.join(claudeDir, d.name))) {
                if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/.test(f)) continue;
                const id = f.replace('.jsonl', '');
                if (existingIds.has(id)) continue; // existed before PTY started — skip
                const jsonlPath = path.join(claudeDir, d.name, f);
                sendToMainWindow('claude:sessionDetected', chatSessionId!, id, jsonlPath);
                return;
              }
            } catch { /**/ }
          }
        } catch { /**/ }
        setTimeout(() => poll(attempt + 1), 500);
      };
      setTimeout(() => poll(0), 1500);
    }

    return sessionId;
  } catch (error) {
    console.error('Failed to create PTY shell:', error);
    sendToMainWindow('shell:error', sessionId, String(error));
    throw error;
  }
});
ipcMain.handle('shell:write', async (_, sessionId: string, data: string) => {
  assertString(sessionId, 'sessionId');
  assertString(data, 'data', 65536);
  // Track user input for conversation logging
  handleUserInput(sessionId, data);
  shellProcesses.get(sessionId)?.write(data);
});
ipcMain.handle('shell:resize', async (_, sessionId: string, cols: number, rows: number) => {
  assertString(sessionId, 'sessionId');
  assertPositiveInt(cols, 'cols', 500);
  assertPositiveInt(rows, 'rows', 200);
  shellProcesses.get(sessionId)?.resize(cols, rows);
});
ipcMain.handle('shell:kill', async (_, sessionId: string) => {
  assertString(sessionId, 'sessionId', 128);
  const proc = shellProcesses.get(sessionId);
  if (proc) {
    closeLogStream(sessionId);
    killTree(proc.pid);
    try { proc.kill(); } catch (e) { console.error('proc.kill error:', e); }
    cleanupSessionMaps(sessionId);
    notifySessionStatusChange(getSessionStatus());
  }
});

// Open IDE window
ipcMain.handle('shell:openIDEWindow', async () => {
  createIDEWindow(mainWindow);
});
ipcMain.handle('shell:getSessions', async () => Array.from(shellProcesses.keys()));
ipcMain.handle('shell:isWSLAvailable', async () => wslAvailable);
ipcMain.handle('shell:selectDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'], title: 'Select Project Directory' });
  if (result.canceled || result.filePaths.length === 0) return null;

  const selectedDir = result.filePaths[0];
  // Add to recent directories
  const recentDirs = store.get('recentDirectories') || [];
  const updatedDirs = [selectedDir, ...recentDirs.filter((d: string) => d !== selectedDir)].slice(0, 10);
  store.set('recentDirectories', updatedDirs);

  return selectedDir;
});

ipcMain.handle('app:selectIcon', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    title: 'Select CLI Icon',
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'ico', 'webp'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;

  const srcPath = result.filePaths[0];
  const stat = fs.statSync(srcPath);
  if (stat.size > MAX_ICON_FILE_BYTES) {
    throw new Error(`Icon file is too large (max ${Math.round(MAX_ICON_FILE_BYTES / 1024)}KB)`);
  }

  const image = nativeImage.createFromPath(srcPath);
  if (image.isEmpty()) {
    throw new Error('Selected file is not a valid image');
  }

  // Normalize to PNG to avoid scriptable SVG payloads.
  const pngData = image.toPNG();
  if (pngData.length > MAX_ICON_FILE_BYTES) {
    throw new Error(`Icon image is too large after conversion (max ${Math.round(MAX_ICON_FILE_BYTES / 1024)}KB)`);
  }
  return `data:image/png;base64,${pngData.toString('base64')}`;
});

// Session persistence IPC handlers
ipcMain.handle('store:getSession', async (_, cliType: string) => {
  assertCLIType(cliType);
  return store.get(`sessions.${cliType}`);
});

ipcMain.handle('store:setSession', async (_, cliType: string, data: { bypassMode: boolean; workingDir: string | null; theme?: string }) => {
  assertCLIType(cliType);
  assertBoolean(data.bypassMode, 'bypassMode');
  if (data.workingDir !== null) {
    data.workingDir = normalizeAndValidateDirectoryPath(data.workingDir, 'workingDir');
  }
  store.set(`sessions.${cliType}`, data);
});

ipcMain.handle('store:getRecentDirectories', async () => {
  return store.get('recentDirectories') || [];
});

ipcMain.handle('store:addRecentDirectory', async (_, dir: string) => {
  const safeDir = normalizeAndValidateDirectoryPath(dir, 'dir');
  const recentDirs = store.get('recentDirectories') || [];
  const updatedDirs = [safeDir, ...recentDirs.filter((d: string) => d !== safeDir)].slice(0, 10);
  store.set('recentDirectories', updatedDirs);
  return updatedDirs;
});

ipcMain.handle('store:removeRecentDirectory', async (_, dir: string) => {
  const normalizedDir = path.normalize(path.resolve(assertString(dir, 'dir', 512).trim()));
  const recentDirs = store.get('recentDirectories') || [];
  const updatedDirs = recentDirs.filter((d: string) => {
    try {
      return path.normalize(path.resolve(d)) !== normalizedDir;
    } catch {
      return d !== dir;
    }
  });
  store.set('recentDirectories', updatedDirs);
  return updatedDirs;
});

// Custom themes IPC handlers
ipcMain.handle('store:getCustomThemes', async () => {
  return store.get('customThemes') || {};
});

ipcMain.handle('store:setCustomTheme', async (_, name: string, theme: { background: string; foreground: string; cursor: string }) => {
  assertString(name, 'themeName', 64);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9 _-]*$/.test(name)) {
    throw new Error('Theme name must start with alphanumeric and contain only alphanumeric, space, underscore, or hyphen');
  }
  if (!/^#[0-9a-fA-F]{3,8}$/.test(theme.background)) {
    throw new Error('Theme background must be a valid hex color');
  }
  if (!/^#[0-9a-fA-F]{3,8}$/.test(theme.foreground)) {
    throw new Error('Theme foreground must be a valid hex color');
  }
  if (!/^#[0-9a-fA-F]{3,8}$/.test(theme.cursor)) {
    throw new Error('Theme cursor must be a valid hex color');
  }
  const themes = store.get('customThemes') || {};
  themes[name] = theme;
  store.set('customThemes', themes);
  return themes;
});

ipcMain.handle('store:deleteCustomTheme', async (_, name: string) => {
  assertString(name, 'themeName', 64);
  const themes = store.get('customThemes') || {};
  delete themes[name];
  store.set('customThemes', themes);
  return themes;
});

// Open chat web UI in default browser
ipcMain.handle('chat:openWebUI', async (_, chatSessionId: string, ptySessionId: string) => {
  const port = getChatServerPort();
  if (!port) return;
  const params = new URLSearchParams({ sessionId: chatSessionId });
  if (ptySessionId) params.set('ptySessionId', ptySessionId);
  const { shell: electronShell } = await import('electron');
  electronShell.openExternal(`http://127.0.0.1:${port}/?${params}`);
});

// Chat history IPC handler
ipcMain.handle('chat:getHistory', async (_, chatSessionId: string, limit = 200) => {
  assertString(chatSessionId, 'chatSessionId');
  const db = getDb();
  return db.prepare(
    `SELECT role, content, timestamp FROM conversation_logs
     WHERE session_id = ? ORDER BY timestamp ASC LIMIT ?`
  ).all(chatSessionId, limit);
});

// Returns true if the session has any conversation_logs entries
ipcMain.handle('chat:hasHistory', async (_, chatSessionId: string) => {
  assertString(chatSessionId, 'chatSessionId');
  const db = getDb();
  const row = db.prepare(
    `SELECT 1 FROM conversation_logs WHERE session_id = ? LIMIT 1`
  ).get(chatSessionId);
  return !!row;
});

// List all Claude sessions from ~/.claude/projects/ JSONL files
ipcMain.handle('chat:listClaudeSessions', async () => {
  const claudeProjectsDir = path.join(os.homedir(), '.claude', 'projects');
  const sessions: {
    sessionId: string; filePath: string; cwd: string;
    projectDir: string; firstMessage: string; lastTimestamp: string;
    hasAiResponse: boolean;
  }[] = [];

  try {
    const projectDirs = fs.readdirSync(claudeProjectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory());

    for (const dir of projectDirs) {
      const dirPath = path.join(claudeProjectsDir, dir.name);
      let files: string[] = [];
      try {
        files = fs.readdirSync(dirPath).filter(
          (f) => f.endsWith('.jsonl') && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/.test(f)
        );
      } catch { continue; }

      for (const file of files) {
        const filePath = path.join(dirPath, file);
        try {
          const content = fs.readFileSync(filePath, 'utf8');
          const lines = content.split('\n').filter((l) => l.trim());
          if (lines.length === 0) continue;

          const sessionId = path.basename(file, '.jsonl');
          let cwd = '';
          let firstMessage = '';
          let lastTimestamp = '';
          let hasAiResponse = false;

          for (const line of lines) {
            try {
              const e = JSON.parse(line);
              if (!cwd && e.cwd) cwd = e.cwd;
              if (!firstMessage && e.type === 'user' && e.message?.content) {
                const raw = e.message.content;
                const text = typeof raw === 'string' ? raw
                  : Array.isArray(raw) ? raw.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(' ')
                  : '';
                if (text.trim()) firstMessage = text.substring(0, 80).replace(/\n/g, ' ');
              }
              if (!hasAiResponse && e.type === 'assistant') hasAiResponse = true;
            } catch { /**/ }
          }
          // Last timestamp from the last parseable entry
          for (let i = lines.length - 1; i >= 0; i--) {
            try {
              const e = JSON.parse(lines[i]);
              if (e.timestamp) { lastTimestamp = e.timestamp; break; }
            } catch { /**/ }
          }

          sessions.push({
            sessionId, filePath, cwd,
            projectDir: dir.name,
            firstMessage: firstMessage || sessionId,
            lastTimestamp: lastTimestamp || new Date(0).toISOString(),
            hasAiResponse,
          });
        } catch { /**/ }
      }
    }
  } catch (err) {
    console.error('Failed to list Claude sessions:', err);
  }

  return sessions.sort((a, b) =>
    new Date(b.lastTimestamp).getTime() - new Date(a.lastTimestamp).getTime()
  );
});

// Read messages from a Claude session JSONL file
ipcMain.handle('chat:getClaudeSessionHistory', async (_, sessionId: string) => {
  assertString(sessionId, 'sessionId', 64);
  const claudeProjectsDir = path.join(os.homedir(), '.claude', 'projects');
  let targetFile: string | null = null;

  try {
    const projectDirs = fs.readdirSync(claudeProjectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory());
    for (const dir of projectDirs) {
      const fp = path.join(claudeProjectsDir, dir.name, `${sessionId}.jsonl`);
      if (fs.existsSync(fp)) { targetFile = fp; break; }
    }
  } catch { /**/ }

  if (!targetFile) return [];

  const messages: { role: string; content: string; timestamp: number }[] = [];
  try {
    const content = fs.readFileSync(targetFile, 'utf8');
    for (const line of content.split('\n').filter((l) => l.trim())) {
      try {
        const e = JSON.parse(line);
        if (e.type !== 'user' && e.type !== 'assistant') continue;
        const role = e.type === 'user' ? 'user' : 'ai';
        const raw = e.message?.content;
        let text = '';
        if (typeof raw === 'string') text = raw;
        else if (Array.isArray(raw))
          text = raw.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
        if (text.trim()) {
          messages.push({ role, content: text.trim(), timestamp: Math.floor(new Date(e.timestamp).getTime() / 1000) });
        }
      } catch { /**/ }
    }
  } catch { /**/ }

  return messages;
});

// Return the first user message from a Claude session JSONL file
ipcMain.handle('chat:getFirstMessage', async (_, claudeSessionId: string) => {
  assertString(claudeSessionId, 'claudeSessionId', 64);
  const claudeProjectsDir = path.join(os.homedir(), '.claude', 'projects');
  try {
    const projectDirs = fs.readdirSync(claudeProjectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory());
    for (const dir of projectDirs) {
      const fp = path.join(claudeProjectsDir, dir.name, `${claudeSessionId}.jsonl`);
      if (!fs.existsSync(fp)) continue;
      const content = fs.readFileSync(fp, 'utf8');
      for (const line of content.split('\n').filter((l) => l.trim())) {
        try {
          const e = JSON.parse(line);
          if (e.type === 'user' && e.message?.content) {
            const raw = e.message.content;
            const text = typeof raw === 'string' ? raw
              : Array.isArray(raw) ? raw.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(' ')
              : '';
            if (text.trim()) return text.substring(0, 80).replace(/\n/g, ' ');
          }
        } catch { /**/ }
      }
    }
  } catch { /**/ }
  return null;
});

// Health monitor IPC handlers
ipcMain.handle('health:getAll', async () => healthMonitor.getAllHealth());
ipcMain.handle('health:forceCheck', async (_, cliType: string) => {
  assertCLIType(cliType);
  return healthMonitor.getHealth(cliType);
});

// Session intelligence IPC handlers
ipcMain.handle('session:getLogCount', async (_, cliType: string) => {
  assertCLIType(cliType);
  return sessionIntel.getLogCount(cliType);
});

ipcMain.handle('session:needsDigest', async (_, cliType: string) => {
  assertCLIType(cliType);
  return sessionIntel.needsDigest(cliType);
});

ipcMain.handle('session:createDigest', async (_, cliType: string, keepRecent?: number) => {
  assertCLIType(cliType);
  if (keepRecent !== undefined) { assertPositiveInt(keepRecent, 'keepRecent', 10000); }
  return sessionIntel.createDigest(cliType, keepRecent);
});

ipcMain.handle('session:buildContextTransfer', async (_, sourceCLI: string, targetCLI: string, lastN?: number) => {
  assertCLIType(sourceCLI);
  assertCLIType(targetCLI);
  if (lastN !== undefined) { assertPositiveInt(lastN, 'lastN', 10000); }
  return sessionIntel.buildContextTransfer(sourceCLI, targetCLI, lastN);
});

ipcMain.handle('session:toggleBookmark', async (_, logId: number) => {
  assertPositiveInt(logId, 'logId', 999999999);
  return sessionIntel.toggleBookmark(logId);
});

ipcMain.handle('session:getBookmarks', async (_, cliType: string) => {
  assertCLIType(cliType);
  return sessionIntel.getBookmarks(cliType);
});

ipcMain.handle('store:getActiveTheme', async () => {
  return store.get('activeTheme') || 'dark';
});

ipcMain.handle('store:setActiveTheme', async (_, theme: string) => {
  assertString(theme, 'theme', 64);
  store.set('activeTheme', theme);
});

// Team Mode settings - Now per-CLI with single supervisor
// Instruction file mapping for each CLI
const CLI_INSTRUCTION_FILES: Record<string, string | null> = {
  claude: 'CLAUDE.md',
  gemini: 'GEMINI.md',
  codex: 'AGENTS.md',
  copilot: '.github/copilot-instructions.md', // Copilot reads .github/copilot-instructions.md
  qwen: 'QWEN.md',
  llm: null, // Local LLM doesn't support Team Mode
};

const TEAM_MODE_MARKER = '# CLI Team Collaboration Mode';
const TEAM_MODE_END_MARKER = '<!-- END TEAM MODE -->';
const TEAM_MODE_SEPARATOR = '\n\n---\n\n';

// Platform instructions markers (appended to end of file, complementary to team mode at top)
const PLATFORM_INSTRUCTIONS_MARKER = '<!-- PLATFORM INSTRUCTIONS -->';
const PLATFORM_INSTRUCTIONS_END_MARKER = '<!-- END PLATFORM INSTRUCTIONS -->';

// Check if a file contains Team Mode instructions
function hasTeamModeInstructions(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const content = fs.readFileSync(filePath, 'utf-8');
    return content.includes(TEAM_MODE_MARKER);
  } catch {
    return false;
  }
}

// Get current supervisor from stored state
function getCurrentSupervisor(): string | null {
  return store.get('teamModeSupervisor') as string | null;
}

// Set current supervisor
function setCurrentSupervisor(cliType: string | null): void {
  if (cliType) {
    store.set('teamModeSupervisor', cliType);
  } else {
    store.delete('teamModeSupervisor');
  }
}

// Check Team Mode status for a specific CLI based on file content
ipcMain.handle('store:getTeamMode', async (_, cliType?: string) => {
  if (cliType) { assertCLIType(cliType); }
  // If no cliType provided, return legacy behavior (deprecated)
  if (!cliType) {
    return store.get('teamMode') || false;
  }

  // Check if this CLI is the current supervisor
  const currentSupervisor = getCurrentSupervisor();
  return currentSupervisor === cliType;
});

// Check Team Mode from file content (for initialization)
ipcMain.handle('store:checkTeamModeFromFile', async (_, cliType: string, workingDir: string) => {
  assertCLIType(cliType);
  assertString(workingDir, 'workingDir', 512);
  if (workingDir.includes('..')) {
    throw new Error('Directory path cannot contain ".." segments');
  }
  if (!workingDir) return false;

  const instructionFile = CLI_INSTRUCTION_FILES[cliType];
  if (!instructionFile) return false;

  const filePath = join(workingDir, instructionFile);
  return hasTeamModeInstructions(filePath);
});

// Get current supervisor CLI
ipcMain.handle('store:getCurrentSupervisor', async () => {
  return getCurrentSupervisor();
});

// Detect Team Mode supervisor - persisted store value takes priority over file scan
ipcMain.handle('store:detectTeamModeFromFiles', async () => {

  // First: trust the persisted supervisor from the store (set during previous session)
  const persisted = getCurrentSupervisor();
  if (persisted) {
    const session = store.get(`sessions.${persisted}`) as { workingDir: string | null } | undefined;
    const instructionFile = CLI_INSTRUCTION_FILES[persisted];
    if (session?.workingDir && instructionFile) {
      const filePath = join(session.workingDir, instructionFile);
      if (hasTeamModeInstructions(filePath)) {
        return persisted; // Store value confirmed by file, use it
      }

      // File was cleaned up on last exit - re-inject team mode content
      try {
        const gpuInfo = cachedGpuInfo || await detectGPU();
        const includeLocalLLM = gpuInfo.capable;
        const selectedModel = (store.get('llmState.selectedModel') as string) || 'llama3';

        // Read team config from DB
        let cliTimeoutSeconds = 120;
        let minEffortMinutes = 0;
        let activeMembers: Record<string, boolean> = {};
        try {
          const db = getDb();
          const teamRow = db.prepare('SELECT cli_timeout, min_effort_minutes, consult_clis FROM team_config WHERE id = 1').get() as any;
          if (teamRow) {
            cliTimeoutSeconds = teamRow.cli_timeout || 120;
            minEffortMinutes = teamRow.min_effort_minutes || 0;
            activeMembers = teamRow.consult_clis ? JSON.parse(teamRow.consult_clis) : {};
          }
        } catch { /* use defaults */ }

        const teamModeContent = generateTeamModeContent(persisted, session.workingDir, includeLocalLLM, selectedModel, cliTimeoutSeconds, minEffortMinutes, activeMembers);
        addTeamModeToFile(filePath, teamModeContent);
        console.log(`[TeamMode] Re-injected team mode for ${persisted} at ${filePath}`);
        return persisted;
      } catch (err) {
        console.error(`[TeamMode] Failed to re-inject team mode for ${persisted}:`, err);
      }
    }
    // Store says supervisor but no valid session/file - clear it
    setCurrentSupervisor(null);
    return null;
  }

  // Fallback: scan files only if store has no supervisor
  // (handles case where user manually added team mode content)
  const sessions = store.get('sessions') || {};
  const checkedFiles = new Set<string>();

  for (const [cliType, session] of Object.entries(sessions) as Array<[string, { workingDir: string | null }]>) {
    const workingDir = session.workingDir;
    if (!workingDir) continue;

    const instructionFile = CLI_INSTRUCTION_FILES[cliType];
    if (!instructionFile) continue;

    const filePath = join(workingDir, instructionFile);

    // Skip if we already checked this file
    if (checkedFiles.has(filePath)) continue;
    checkedFiles.add(filePath);

    if (hasTeamModeInstructions(filePath)) {
      setCurrentSupervisor(cliType);
      return cliType;
    }
  }

  // No Team Mode found
  setCurrentSupervisor(null);
  return null;
});

ipcMain.handle('store:setTeamMode', async (_, enabled: boolean) => {
  assertBoolean(enabled, 'enabled');
  // Legacy handler - deprecated but kept for compatibility
  store.set('teamMode', enabled);
});

// Team Config IPC handlers
ipcMain.handle('team:getConfig', async () => {
  try {
    const db = getDb();
    const row = db.prepare('SELECT * FROM team_config WHERE id = 1').get() as any;
    if (!row) {
      return {
        supervisor: null,
        customInjection: '',
        enabled: false,
        consultCLIs: {},
      };
    }
    return {
      supervisor: row.supervisor || null,
      customInjection: row.custom_injection || '',
      enabled: Boolean(row.enabled),
      consultCLIs: row.consult_clis ? JSON.parse(row.consult_clis) : {},
      cliTimeout: row.cli_timeout || 120,
      minEffortMinutes: row.min_effort_minutes || 0,
      handoffThreshold: row.handoff_threshold || 80,
    };
  } catch (err) {
    console.error('Failed to get team config:', err);
    return {
      supervisor: null,
      customInjection: '',
      enabled: false,
      consultCLIs: {},
      cliTimeout: 120,
      minEffortMinutes: 0,
      handoffThreshold: 80,
    };
  }
});

ipcMain.handle('team:setConfig', async (_, config: any) => {
  try {
    if (!config || typeof config !== 'object') {
      throw new Error('Invalid team config payload');
    }
    if (config.supervisor) assertCLIType(config.supervisor);
    if (config.enabled !== undefined) assertBoolean(config.enabled, 'enabled');
    assertString(config.customInjection ?? '', 'customInjection', 10000);
    if (config.consultCLIs !== undefined) {
      if (typeof config.consultCLIs !== 'object' || Array.isArray(config.consultCLIs)) {
        throw new Error('consultCLIs must be an object');
      }
      for (const [key, value] of Object.entries(config.consultCLIs)) {
        assertCLIType(key);
        assertBoolean(value, `consultCLIs.${key}`);
      }
    }
    const db = getDb();
    const cliTimeout = Math.max(30, Math.min(600, Number(config.cliTimeout) || 120));
    const minEffort = Math.max(0, Math.min(480, Number(config.minEffortMinutes) || 0));
    const handoffThreshold = Math.max(50, Math.min(100, Number(config.handoffThreshold) || 80));
    db.prepare(
      'UPDATE team_config SET supervisor = ?, custom_injection = ?, enabled = ?, consult_clis = ?, cli_timeout = ?, min_effort_minutes = ?, handoff_threshold = ? WHERE id = 1'
    ).run(
      config.supervisor || null,
      config.customInjection || '',
      config.enabled ? 1 : 0,
      JSON.stringify(config.consultCLIs || {}),
      cliTimeout,
      minEffort,
      handoffThreshold
    );
  } catch (err) {
    console.error('Failed to set team config:', err);
    throw err;
  }
});

// CLI Registry IPC handlers
ipcMain.handle('cli:getOrder', async () => {
  try {
    const db = getDb();
    const rows = db.prepare('SELECT cli_type FROM cli_registry WHERE platform = ? AND installed = 1 ORDER BY position ASC').all(platform) as any[];
    return rows.map(r => r.cli_type);
  } catch (err) {
    console.error('Failed to get CLI order:', err);
    return [];
  }
});

ipcMain.handle('cli:setOrder', async (_, order: string[]) => {
  try {
    assertStringArray(order, 'order');
    order.forEach(o => assertCLIType(o));
    const db = getDb();
    const stmt = db.prepare('UPDATE cli_registry SET position = ? WHERE cli_type = ? AND platform = ?');
    const transaction = db.transaction(() => {
      order.forEach((cliType, index) => {
        stmt.run(index, cliType, platform);
      });
    });
    transaction();
  } catch (err) {
    console.error('Failed to set CLI order:', err);
    throw err;
  }
});

ipcMain.handle('cli:getEnabled', async (_, cliType: string) => {
  assertCLIType(cliType);
  try {
    const db = getDb();
    const row = db.prepare('SELECT enabled FROM cli_registry WHERE cli_type = ? AND platform = ?').get(cliType, platform) as any;
    return row ? Boolean(row.enabled) : true;
  } catch (err) {
    console.error('Failed to get CLI enabled status:', err);
    return true;
  }
});

ipcMain.handle('cli:setEnabled', async (_, cliType: string, enabled: boolean) => {
  try {
    assertCLIType(cliType);
    assertBoolean(enabled, 'enabled');
    const db = getDb();
    db.prepare('UPDATE cli_registry SET enabled = ? WHERE cli_type = ? AND platform = ?').run(enabled ? 1 : 0, cliType, platform);
    updateTrayMenu?.();
  } catch (err) {
    console.error('Failed to set CLI enabled status:', err);
    throw err;
  }
});

ipcMain.handle('cli:getAll', async () => {
  try {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM cli_registry WHERE platform = ? ORDER BY position ASC').all(platform) as any[];
    return rows.map(r => ({
      cliType: r.cli_type,
      position: r.position,
      enabled: Boolean(r.enabled),
      isBuiltin: Boolean(r.is_builtin),
      displayName: r.display_name,
      shellCommand: r.shell_command,
      bypassCommand: r.bypass_command,
      color: r.color,
      installed: Boolean(r.installed),
      iconUrl: r.icon_url,
    }));
  } catch (err) {
    console.error('Failed to get all CLIs:', err);
    return [];
  }
});

ipcMain.handle('cli:register', async (_, cli: any) => {
  try {
    if (!cli || typeof cli !== 'object') {
      throw new Error('Invalid CLI registration payload');
    }

    const safeCliType = validateCLIId(cli.cliType);
    const safeDisplayName = assertString(cli.displayName, 'displayName', 128).trim();
    if (!safeDisplayName) {
      throw new Error('displayName cannot be empty');
    }
    const safeShellCommand = validateShellCommand(cli.shellCommand);
    const safeBypassCommand = cli.bypassCommand ? validateShellCommand(cli.bypassCommand) : safeShellCommand;
    const safeInstallCommand = cli.installCommand ? validateShellCommand(cli.installCommand) : '';
    const safeColor = assertString(cli.color, 'color', 32).trim();
    const safeIconUrl = cli.iconUrl ? validateIconDataUrl(assertString(cli.iconUrl, 'iconUrl', 3 * 1024 * 1024)) : '';

    const db = getDb();
    // Get max position for current platform
    const maxPosRow = db.prepare('SELECT MAX(position) as max_pos FROM cli_registry WHERE platform = ?').get(platform) as any;
    const nextPos = (maxPosRow.max_pos || 0) + 1;

    db.prepare(
      'INSERT INTO cli_registry (cli_type, platform, position, enabled, is_builtin, display_name, shell_command, bypass_command, color, installed, install_command, icon_url) VALUES (?, ?, ?, 1, 0, ?, ?, ?, ?, 1, ?, ?)'
    ).run(
      safeCliType,
      platform,
      nextPos,
      safeDisplayName,
      safeShellCommand,
      safeBypassCommand,
      safeColor,
      safeInstallCommand,
      safeIconUrl
    );

    // Also create session entry
    db.prepare('INSERT OR IGNORE INTO sessions (cli_type, bypass_mode, working_dir, theme) VALUES (?, 0, NULL, NULL)').run(safeCliType);

    // Run install command if provided
    if (safeInstallCommand) {
      const [sh, shArgs] = buildShellArgs(safeInstallCommand);

      try {
        await new Promise<void>((resolve, reject) => {
          const proc = spawn(sh, shArgs, { stdio: 'pipe' });
          let stderr = '';
          proc.stderr?.on('data', (data: Buffer) => { stderr += data.toString(); });
          proc.on('error', (err) => reject(err));
          proc.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`Install exited with code ${code}: ${stderr.slice(0, 200)}`));
          });
        });
      } catch (installErr) {
        // Mark as not installed but keep the registration
        db.prepare('UPDATE cli_registry SET installed = 0 WHERE cli_type = ? AND platform = ?').run(safeCliType, platform);
        throw new Error(`CLI registered but install failed: ${installErr instanceof Error ? installErr.message : installErr}`);
      }
    }

    updateTrayMenu?.();
  } catch (err) {
    console.error('Failed to register CLI:', err);
    throw err;
  }
});

ipcMain.handle('cli:unregister', async (_, cliType: string) => {
  assertCLIType(cliType);
  try {
    const db = getDb();
    // Allow removing any CLI (both builtin and custom) on this platform
    db.prepare('DELETE FROM cli_registry WHERE cli_type = ? AND platform = ?').run(cliType, platform);
    updateTrayMenu?.();
  } catch (err) {
    console.error('Failed to unregister CLI:', err);
    throw err;
  }
});

// Uninstall a CLI (kill sessions, run uninstall command, mark as not installed in DB)
ipcMain.handle('cli:uninstall', async (_, cliType: string) => {
  assertCLIType(cliType);

  // Try to get uninstall command from DB first (for custom CLIs)
  const db = getDb();
  const row = db.prepare('SELECT install_command FROM cli_registry WHERE cli_type = ? AND platform = ?').get(cliType, platform) as any;

  let uninstallCmd: string | undefined;
  if (row?.install_command && row.install_command.includes('npm install')) {
    // Derive uninstall command from install command
    uninstallCmd = row.install_command.replace('npm install', 'npm uninstall');
  } else {
    // Fallback to known CLI install info
    const installInfo = getCLIInstallInfo(cliType, platform);
    uninstallCmd = installInfo?.uninstall;
  }

  if (!uninstallCmd) {
    throw new Error(`No uninstall command known for ${cliType}`);
  }

  // Kill any running sessions for this CLI first (prevents EBUSY on Windows)
  for (const [sessionId, sessionCli] of Array.from(sessionCliTypes.entries())) {
    if (sessionCli === cliType) {
      const proc = shellProcesses.get(sessionId);
      if (proc) {
        try { proc.kill(); } catch {}
        shellProcesses.delete(sessionId);
        sessionCliTypes.delete(sessionId);
        sessionWorkingDirs.delete(sessionId);
      }
    }
  }

  // Brief delay to let processes fully exit before uninstall
  await new Promise(r => setTimeout(r, 500));

  const [sh, shArgs] = buildShellArgs(uninstallCmd);

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(sh, shArgs, { stdio: 'pipe' });
    let stderr = '';
    proc.stderr?.on('data', (data: Buffer) => { stderr += data.toString(); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Uninstall exited with code ${code}: ${stderr.slice(0, 200)}`));
    });
  });

  // Mark as not installed and disabled in DB
  db.prepare('UPDATE cli_registry SET installed = 0, enabled = 0 WHERE cli_type = ? AND platform = ?').run(cliType, platform);
  updateTrayMenu?.();
});

// Get CLIs not installed on current platform (for + button)
ipcMain.handle('cli:getAvailable', async () => {
  try {
    const db = getDb();
    // Show CLIs that are either not installed OR installed but disabled
    const rows = db.prepare('SELECT * FROM cli_registry WHERE platform = ? AND (installed = 0 OR enabled = 0) ORDER BY position ASC').all(platform) as any[];
    return rows.map(r => ({
      cliType: r.cli_type,
      displayName: r.display_name,
      color: r.color,
      isBuiltin: Boolean(r.is_builtin),
      installed: Boolean(r.installed),
      enabled: Boolean(r.enabled),
      iconUrl: r.icon_url,
    }));
  } catch (err) {
    console.error('Failed to get available CLIs:', err);
    return [];
  }
});

// Install a CLI and mark as installed
ipcMain.handle('cli:detectAndInstall', async (_, cliType: string) => {
  assertCLIType(cliType);
  try {
    const installInfo = getCLIInstallInfo(cliType, platform);
    if (!installInfo) {
      return { found: false, error: `No install command known for ${cliType}` };
    }

    // Helper to run a shell command with platform-aware shell
    const runShellCmd = (cmd: string): Promise<void> => {
      const [sh, shArgs] = buildShellArgs(cmd);
      return new Promise((resolve, reject) => {
        const proc = spawn(sh, shArgs, { stdio: 'pipe' });
        let stderr = '';
        proc.stderr?.on('data', (data: Buffer) => { stderr += data.toString(); });
        proc.on('error', (err) => reject(err));
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Command exited with code ${code}: ${stderr.slice(0, 200)}`));
        });
      });
    };

    // Try detection first — may already be installed but not in DB
    const binary = KNOWN_CLI_BINARIES[cliType] || cliType;
    const detectCmd = buildDetectionCommand(binary, platform);
    let alreadyDetected = false;
    try {
      await new Promise<void>((resolve, reject) => {
        exec(detectCmd, { timeout: 10000 }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      alreadyDetected = true;
    } catch {
      // Not found — proceed with install
    }

    if (!alreadyDetected) {
      // Run the install command (winget returns non-zero if already installed — that's OK)
      try {
        await runShellCmd(installInfo.install);
      } catch (installErr: any) {
        const msg = installErr?.message || '';
        // winget "already installed" or similar non-fatal errors
        if (!msg.includes('already installed') && !msg.includes('2316632107')) {
          throw installErr;
        }
      }
    }

    // Run post-install command if defined (e.g., 'claude install' after npm install)
    if (installInfo.postInstall) {
      try {
        await runShellCmd(installInfo.postInstall);
      } catch (postErr) {
        console.error(`Post-install for ${cliType} failed (non-fatal):`, postErr);
      }
    }

    // Verify after install if we didn't already detect it
    if (!alreadyDetected) {
      try {
        await new Promise<void>((resolve, reject) => {
          exec(detectCmd, { timeout: 10000 }, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      } catch {
        // Check fallback paths on Windows
        if (platform === 'windows') {
          const fullPath = checkWindowsFallbackPaths(binary);
          if (fullPath) {
            const db = getDb();
            db.prepare('UPDATE cli_registry SET shell_command = ?, bypass_command = ? WHERE cli_type = ? AND platform = ?')
              .run(fullPath + ' run', fullPath + ' run', cliType, platform);
          } else {
            console.warn(`${cliType}: install succeeded but detection failed (PATH may need refresh)`);
          }
        }
      }
    }

    // Mark as installed in DB
    const db = getDb();
    db.prepare('UPDATE cli_registry SET installed = 1 WHERE cli_type = ? AND platform = ?').run(cliType, platform);
    // Also ensure a session row exists
    db.prepare('INSERT OR IGNORE INTO sessions (cli_type, bypass_mode, working_dir, theme) VALUES (?, 0, NULL, NULL)').run(cliType);
    updateTrayMenu?.();
    return { found: true };
  } catch (err) {
    console.error(`Failed to install ${cliType}:`, err);
    return { found: false, error: err instanceof Error ? err.message : 'Installation failed' };
  }
});

// Chat Session IPC handlers
ipcMain.handle('store:getChatSessions', () => {
  return store.getChatSessions();
});

ipcMain.handle('store:getChatSession', (_, id: string) => {
  assertString(id, 'id');
  return store.getChatSession(id);
});

ipcMain.handle('store:createChatSession', (_, input: any) => {
  assertString(input.name, 'name');
  return store.createChatSession(input);
});

ipcMain.handle('store:updateChatSession', (_, id: string, updates: any) => {
  assertString(id, 'id');
  store.updateChatSession(id, updates);
});

ipcMain.handle('store:deleteChatSession', (_, id: string) => {
  assertString(id, 'id');
  store.deleteChatSession(id);
});

ipcMain.handle('store:reorderChatSessions', (_, ids: string[]) => {
  assertStringArray(ids, 'ids');
  store.reorderChatSessions(ids);
});

ipcMain.handle('store:getCLIInstallations', () => {
  return store.getCLIInstallations();
});

// App info IPC handlers
ipcMain.handle('app:getHostShell', () => detectHostShell());

ipcMain.handle('app:getPlatform', () => platform);

ipcMain.handle('app:getActiveCLI', () => mainWindowActiveCLI);

ipcMain.handle('app:setActiveCLI', (_, cliType: string) => {
  assertCLIType(cliType);
  mainWindowActiveCLI = cliType;
  notifyActiveCliChange(cliType);
});

// Ollama/LLM IPC handlers
ipcMain.handle('ollama:getGPUInfo', async () => {
  if (cachedGpuInfo) return cachedGpuInfo;
  return detectGPU();
});

ipcMain.handle('ollama:refreshGPUInfo', async () => {
  return detectGPU();
});

ipcMain.handle('ollama:getModels', async () => {
  return getOllamaModels();
});

ipcMain.handle('ollama:getRecommendations', async () => {
  const gpuInfo = cachedGpuInfo || await detectGPU();
  const installedModels = store.get('llmState.installedModels') || [];
  return getModelRecommendations(gpuInfo.vramMB, installedModels);
});

ipcMain.handle('ollama:pullModel', async (event, modelName: string) => {
  validateModelName(modelName);
  return pullOllamaModel(modelName, (progress) => {
    // Send progress to renderer
    sendToMainWindow('ollama:pullProgress', modelName, progress);
  });
});

ipcMain.handle('ollama:deleteModel', async (_, modelName: string) => {
  validateModelName(modelName);
  return deleteOllamaModel(modelName);
});

ipcMain.handle('ollama:getSelectedModel', async () => {
  return store.get('llmState.selectedModel');
});

ipcMain.handle('ollama:setSelectedModel', async (_, modelName: string) => {
  validateModelName(modelName);
  store.set('llmState.selectedModel', modelName);

  // If Claude is the Team Mode supervisor, regenerate CLAUDE.md with the new model
  const currentSupervisor = getCurrentSupervisor();
  if (currentSupervisor === 'claude') {
    const claudeSession = store.get('sessions.claude') as { workingDir: string | null } | undefined;
    if (claudeSession?.workingDir) {
      const gpuInfo = cachedGpuInfo || await detectGPU();
      const includeLocalLLM = gpuInfo.capable;

      let cliTimeoutSeconds = 120;
      let minEffortMinutes = 0;
      let activeMembers: Record<string, boolean> = {};
      try {
        const db = getDb();
        const teamRow = db.prepare('SELECT cli_timeout, min_effort_minutes, consult_clis FROM team_config WHERE id = 1').get() as any;
        if (teamRow) {
          cliTimeoutSeconds = teamRow.cli_timeout || 120;
          minEffortMinutes = teamRow.min_effort_minutes || 0;
          activeMembers = teamRow.consult_clis ? JSON.parse(teamRow.consult_clis) : {};
        }
      } catch { /* use defaults */ }

      const teamModeContent = generateTeamModeContent('claude', claudeSession.workingDir, includeLocalLLM, modelName, cliTimeoutSeconds, minEffortMinutes, activeMembers);
      const filePath = join(claudeSession.workingDir, CLI_INSTRUCTION_FILES['claude']!);
      addTeamModeToFile(filePath, teamModeContent);
    }
  }
});

ipcMain.handle('ollama:installPrereqs', async () => {
  // Installation is no longer forced - detect-only approach
  return { success: true };
});

ipcMain.handle('ollama:checkInstalled', async () => {
  const [ollamaExists, llmExists] = await Promise.all([checkOllamaExists(), checkLLMExists()]);
  return { ollamaExists, llmExists };
});

// Model Team IPC handlers
ipcMain.handle('llm:getModelTeamConfig', async () => {
  return store.get('llmTeamConfig');
});

ipcMain.handle('llm:setModelTeamConfig', async (_, config: any) => {
  if (config && typeof config === 'object') {
    if (config.enabled !== undefined) assertBoolean(config.enabled, 'enabled');
    if (config.routingStrategy) {
      const strategy = assertString(config.routingStrategy, 'routingStrategy', 32);
      if (!['sequential', 'role-based', 'manual'].includes(strategy)) {
        throw new Error(`Invalid routingStrategy: ${strategy}`);
      }
    }
    if (config.members !== undefined) {
      if (!Array.isArray(config.members)) throw new Error('members must be an array');
      for (const [idx, member] of config.members.entries()) {
        if (!member || typeof member !== 'object') throw new Error(`members[${idx}] must be an object`);
        validateModelName(assertString(member.modelName, `members[${idx}].modelName`, 128));
        assertString(member.role, `members[${idx}].role`, 32);
        if (member.contextLimit !== undefined) assertPositiveInt(member.contextLimit, `members[${idx}].contextLimit`, 2_000_000);
        if (member.active !== undefined) assertBoolean(member.active, `members[${idx}].active`);
      }
    }
    if (config.contextHandoffThreshold !== undefined) {
      const threshold = Number(config.contextHandoffThreshold);
      if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) {
        throw new Error('contextHandoffThreshold must be a number between 1 and 100');
      }
    }
    if (config.autoSummarize !== undefined) assertBoolean(config.autoSummarize, 'autoSummarize');
  }
  store.set('llmTeamConfig', config);
});

ipcMain.handle('llm:getSessionContext', async (_, sessionId: string) => {
  assertString(sessionId, 'sessionId', 128);
  // Estimate token usage from conversation log
  const session = shellProcesses.get(sessionId);
  if (!session) {
    return { estimatedTokens: 0, contextLimit: 0, percentUsed: 0 };
  }

  const conversationState = conversationStates.get(sessionId);
  if (!conversationState) {
    return { estimatedTokens: 0, contextLimit: 0, percentUsed: 0 };
  }

  // Get the selected model
  const selectedModel = store.get('llmState.selectedModel');
  const teamConfig = store.get('llmTeamConfig');

  // Find context limit for current model
  let contextLimit = 8000; // Default fallback
  if (selectedModel && teamConfig.enabled) {
    const member = teamConfig.members.find((m: any) => m.modelName === selectedModel);
    if (member) {
      contextLimit = member.contextLimit;
    }
  }

  // Rough estimation: 4 chars per token on average
  const combinedText = conversationState.inputBuffer + conversationState.outputBuffer;
  const estimatedTokens = Math.ceil(combinedText.length / 4);
  const percentUsed = (estimatedTokens / contextLimit) * 100;

  return {
    sessionId,
    modelName: selectedModel || 'unknown',
    estimatedTokens,
    contextLimit,
    percentUsed: Math.min(percentUsed, 100),
    conversationHistory: [conversationState.inputBuffer, conversationState.outputBuffer],
  };
});

ipcMain.handle('llm:requestHandoff', async (_, sessionId: string, targetModel?: string) => {
  assertString(sessionId, 'sessionId', 128);
  if (targetModel) { validateModelName(targetModel); }
  const session = shellProcesses.get(sessionId);
  if (!session) {
    return { success: false, error: 'Session not found' };
  }

  const teamConfig = store.get('llmTeamConfig');
  if (!teamConfig.enabled) {
    return { success: false, error: 'Model team not enabled' };
  }

  const currentModel = store.get('llmState.selectedModel');

  // Determine next model
  let nextModel = targetModel;
  if (!nextModel) {
    const currentIndex = teamConfig.members.findIndex((m: any) => m.modelName === currentModel);
    const activeMembers = teamConfig.members.filter((m: any) => m.active);

    if (teamConfig.routingStrategy === 'sequential') {
      // Find next active member in sequence
      const nextIndex = (currentIndex + 1) % activeMembers.length;
      nextModel = activeMembers[nextIndex]?.modelName;
    } else {
      // Default to first active member
      nextModel = activeMembers[0]?.modelName;
    }
  }

  if (!nextModel) {
    return { success: false, error: 'No suitable model found for handoff' };
  }

  try {
    // Generate context summary if enabled
    let summary = '';
    if (teamConfig.autoSummarize) {
      const conversationState = conversationStates.get(sessionId);
      if (conversationState) {
        const recentContext = conversationState.outputBuffer.slice(-2000); // Last 2000 chars
        summary = `[Context from ${currentModel}]\n${recentContext}\n[End context]`;
      }
    }

    // Update stats for old model
    const oldStats = store.get(`modelStats.${currentModel}`) || {
      totalSessions: 0,
      totalTokensUsed: 0,
      avgSessionLength: 0,
      lastUsed: null,
    };
    oldStats.totalSessions += 1;
    oldStats.lastUsed = Date.now();
    store.set(`modelStats.${currentModel}`, oldStats);

    // Switch model
    store.set('llmState.selectedModel', nextModel);

    // Kill current session
    try { session.kill(); } catch (e) { console.error('session.kill error:', e); }
    cleanupSessionMaps(sessionId);
    conversationStates.delete(sessionId);

    return {
      success: true,
      nextModel,
      summary,
      message: `Switched from ${currentModel} to ${nextModel}`
    };
  } catch (error) {
    return { success: false, error: String(error) };
  }
});

ipcMain.handle('llm:routeTask', async (_, taskDescription: string) => {
  assertString(taskDescription, 'taskDescription', 10000);
  const teamConfig = store.get('llmTeamConfig');
  if (!teamConfig.enabled) {
    return { modelName: store.get('llmState.selectedModel'), reason: 'Team mode disabled' };
  }

  if (teamConfig.routingStrategy !== 'role-based') {
    return { modelName: store.get('llmState.selectedModel'), reason: 'Not using role-based routing' };
  }

  // Simple keyword-based routing
  const taskLower = taskDescription.toLowerCase();

  // Reasoning tasks
  if (taskLower.includes('reason') || taskLower.includes('logic') || taskLower.includes('analyze') || taskLower.includes('explain')) {
    const reasoningModel = teamConfig.members.find((m: any) => m.role === 'reasoning' && m.active);
    if (reasoningModel) {
      return { modelName: reasoningModel.modelName, reason: 'Reasoning task detected' };
    }
  }

  // Coding tasks
  if (taskLower.includes('code') || taskLower.includes('function') || taskLower.includes('debug') || taskLower.includes('implement')) {
    const codingModel = teamConfig.members.find((m: any) => m.role === 'coding' && m.active);
    if (codingModel) {
      return { modelName: codingModel.modelName, reason: 'Coding task detected' };
    }
  }

  // Default to primary
  const primaryModel = teamConfig.members.find((m: any) => m.role === 'primary' && m.active);
  return {
    modelName: primaryModel?.modelName || store.get('llmState.selectedModel'),
    reason: 'Using primary model'
  };
});

ipcMain.handle('llm:getModelStats', async () => {
  return store.get('modelStats') || {};
});

// ============================================================================
// SKILL INVOCATION SYSTEM
// ============================================================================

// Available Claude Code skills (from superpowers plugin)
const AVAILABLE_SKILLS = [
  'brainstorming',
  'systematic-debugging',
  'test-driven-development',
  'writing-plans',
  'verification-before-completion',
] as const;

type SkillName = typeof AVAILABLE_SKILLS[number];

// Skill detection patterns
const SKILL_PATTERNS: Record<SkillName, RegExp[]> = {
  'brainstorming': [
    /I should use brainstorming/i,
    /\/brainstorm/i,
    /let me plan/i,
    /need to brainstorm/i,
    /explore alternatives/i,
  ],
  'systematic-debugging': [
    /I should use systematic-debugging/i,
    /\/debug/i,
    /need to debug/i,
    /let me debug/i,
    /systematically debug/i,
  ],
  'test-driven-development': [
    /I should use test-driven-development/i,
    /\/tdd/i,
    /test-driven/i,
    /write tests first/i,
    /let me write tests/i,
  ],
  'writing-plans': [
    /I should use writing-plans/i,
    /\/plan/i,
    /need to plan/i,
    /let me plan/i,
    /create a plan/i,
  ],
  'verification-before-completion': [
    /I should use verification/i,
    /\/verify/i,
    /need to verify/i,
    /let me verify/i,
    /check the work/i,
  ],
};

// Detect skill invocation in model output
function detectSkillInvocation(outputData: string): { skill: SkillName; context: string } | null {
  const cleanOutput = stripAnsi(outputData);

  for (const skill of AVAILABLE_SKILLS) {
    const patterns = SKILL_PATTERNS[skill];
    for (const pattern of patterns) {
      if (pattern.test(cleanOutput)) {
        // Extract context (last 200 chars before match, or surrounding text)
        const match = cleanOutput.match(pattern);
        if (match) {
          const matchIndex = match.index || 0;
          const contextStart = Math.max(0, matchIndex - 200);
          const contextEnd = Math.min(cleanOutput.length, matchIndex + 200);
          const context = cleanOutput.slice(contextStart, contextEnd).trim();

          return { skill, context };
        }
      }
    }
  }

  return null;
}

// Track active skill invocations per session

// IPC handler: Invoke a skill
ipcMain.handle('llm:invokeSkill', async (_, skillName: SkillName, context: string, sourceCLI: CLIType) => {
  if (!AVAILABLE_SKILLS.includes(skillName as any)) {
    throw new Error(`Invalid skill name: ${skillName}`);
  }
  assertString(context, 'context', 10000);
  assertCLIType(sourceCLI);
  try {
    // Check if Claude Code session exists
    const claudeSession = Array.from(sessionCliTypes.entries()).find(([_, cli]) => cli === 'claude');

    if (!claudeSession) {
      return {
        success: false,
        error: 'Claude Code session not found. Please start Claude Code first.',
      };
    }

    const [sessionId] = claudeSession;
    const workingDir = sessionWorkingDirs.get(sessionId) || process.cwd();

    // Format the skill command with context
    const skillCommand = `/${skillName} ${context}\n`;

    // Switch to Claude Code tab
    sendToMainWindow('switch-cli', 'claude');

    // Send skill command to Claude
    const ptyProc = shellProcesses.get(sessionId);
    if (ptyProc) {
      ptyProc.write(skillCommand);
    }

    return {
      success: true,
      sessionId,
      workingDir,
      message: `Skill ${skillName} invoked on Claude Code`,
    };
  } catch (error) {
    console.error('Failed to invoke skill:', error);
    return {
      success: false,
      error: String(error),
    };
  }
});

// IPC handler: Get skill invocation settings
ipcMain.handle('llm:getSkillSettings', async () => {
  return store.get('skillSettings') || {
    autoRouteSkills: true,
    autoConfirmDelay: 5000, // ms
    enabledSkills: AVAILABLE_SKILLS.slice(),
  };
});

// IPC handler: Set skill invocation settings
ipcMain.handle('llm:setSkillSettings', async (_, settings: any) => {
  if (settings && typeof settings === 'object') {
    if (settings.autoRouteSkills !== undefined) assertBoolean(settings.autoRouteSkills, 'autoRouteSkills');
    if (settings.autoConfirmDelay !== undefined) assertPositiveInt(settings.autoConfirmDelay, 'autoConfirmDelay', 60000);
    if (settings.enabledSkills !== undefined) {
      if (!Array.isArray(settings.enabledSkills)) throw new Error('enabledSkills must be an array');
      for (const [idx, skill] of settings.enabledSkills.entries()) {
        const skillName = assertString(skill, `enabledSkills[${idx}]`, 64);
        if (!AVAILABLE_SKILLS.includes(skillName as SkillName)) {
          throw new Error(`Invalid enabledSkills value: ${skillName}`);
        }
      }
    }
  }
  store.set('skillSettings', settings);
});

// Monitor PTY output for skill detection
function monitorSkillDetection(sessionId: string, outputData: string) {
  const cliType = sessionCliTypes.get(sessionId);

  // Only detect skills from non-Claude CLIs (Claude Code is the executor)
  if (!cliType || cliType === 'claude') return;

  // Check if Team Mode is enabled for auto-routing
  const teamModeEnabled = store.get('teamModeSupervisor') !== null;
  if (!teamModeEnabled) return;

  const skillSettings = store.get('skillSettings') || { autoRouteSkills: true, enabledSkills: AVAILABLE_SKILLS.slice() };
  if (!skillSettings.autoRouteSkills) return;

  const detection = detectSkillInvocation(outputData);
  if (detection && skillSettings.enabledSkills.includes(detection.skill)) {
    // Emit skill detection event to renderer
    sendToMainWindow('llm:skillDetected', {
      sessionId,
      cliType,
      skill: detection.skill,
      context: detection.context,
    });
  }
}

// CLI display names for Team Mode
const CLI_DISPLAY_NAMES: Record<string, string> = {
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
  codex: 'Codex CLI',
  copilot: 'Copilot CLI',
  qwen: 'Qwen Code',
};

// Team Mode content generator - creates instruction content for any supervisor CLI
function generateTeamModeContent(
  supervisorCLI: string,
  workingDir: string,
  includeLocalLLM: boolean = false,
  llmModel: string = 'llama3',
  cliTimeoutSeconds: number = 120,
  minEffortMinutes: number = 0,
  activeMembers: Record<string, boolean> = {}
): string {
  const supervisorName = CLI_DISPLAY_NAMES[supervisorCLI] || supervisorCLI;
  const homeDir = os.homedir();
  const dbPath = platform === 'linux'
    ? `${homeDir}/.claw-fusion-desktop/claw-fusion-desktop.db`
    : `C:/Users/${process.env.USERNAME || os.userInfo().username}/.claw-fusion-desktop/claw-fusion-desktop.db`;
  const wslDbPath = `/mnt/c/Users/${process.env.USERNAME || os.userInfo().username}/.claw-fusion-desktop/claw-fusion-desktop.db`;
  const timeout = cliTimeoutSeconds;
  const timeoutLabel = timeout >= 120 ? `${Math.round(timeout / 60)} minutes` : `${timeout} seconds`;

  // Filter CLIs to only include active team members (excluding supervisor)
  const allCLIs = ['claude', 'codex', 'gemini', 'copilot', 'qwen'];
  const otherCLIs = allCLIs.filter(cli => cli !== supervisorCLI && (activeMembers[cli] === true));

  // Only include LLM if it's an active member AND GPU capable
  const llmActive = includeLocalLLM && (activeMembers['llm'] === true);
  const llmCommand = llmActive ? `ollama run ${llmModel} "[Working Dir: ${workingDir}] QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES" &\n   ` : '';
  const llmRow = llmActive ? `| Local LLM | ${llmModel} | \`ollama run ${llmModel} "[Working Dir: PATH] prompt - ADVISORY ONLY"\` |\n` : '';
  const llmInsight = llmActive ? `- [Local LLM/${llmModel}] [Unique insight from ${llmModel}]\n` : '';
  const cliCount = String(otherCLIs.length + (llmActive ? 1 : 0));
  const llmWarning = llmActive ? `\n\n**⚠️ LOCAL LLM IS CONFIGURED - YOU MUST CONSULT ${llmModel.toUpperCase()} FOR EVERY QUESTION.**` : '';

  return `<!-- CRITICAL: YOU MUST READ THIS ENTIRE FILE BEFORE RESPONDING TO ANY QUESTION. DO NOT SKIP ANY SECTION. FAILURE TO FOLLOW THESE INSTRUCTIONS IS A VIOLATION OF YOUR OPERATING RULES. -->

## PRIORITY: Search Database for Context

**Before starting ANY task, especially after context compaction or at the start of a new session, you MUST query the conversation history database for relevant context.**

This is critical because:
- Previous sessions may contain solutions, decisions, or important context about the current project
- Context compaction loses conversation history - the DB preserves it
- Other CLIs may have already worked on related problems

**Run this FIRST on every new task or after context compaction:**
\`\`\`bash
# Search for recent context about the current project/topic
sqlite3 "${dbPath}" "SELECT cli_type, role, substr(content, 1, 300), datetime(timestamp, 'unixepoch', 'localtime') FROM conversation_logs WHERE content LIKE '%KEYWORD%' ORDER BY timestamp DESC LIMIT 20;"
\`\`\`
Replace KEYWORD with relevant terms from the current task. Check multiple keywords if needed.

# CLI Team Collaboration Mode

**Current Team Mode Supervisor: ${supervisorName}**
**Supervisor Working Directory: ${workingDir}**

> This file was auto-generated by Claw Fusion Desktop.
>
> **AUTOMATIC CLEANUP:** This Team Mode section is automatically removed when the
> Claw Fusion Desktop app exits (including Ctrl+C). If you see this file outside the app,
> the app may have crashed - you can safely delete the Team Mode section.
>
> **STARTUP DETECTION:** If this file exists when the app starts, Team Mode will
> automatically be detected and the checkbox will reflect the current state.
>
> The supervisor role can be transferred to another CLI by disabling Team Mode on
> the current supervisor and enabling it on another CLI. Only ONE CLI can be supervisor.

You are **${supervisorName}**, the **Supervisor CLI** in a team of AI assistants.

## CRITICAL: SUPERVISOR AUTHORITY

**YOU (${supervisorName}) ARE THE ONLY CLI AUTHORIZED TO EDIT, WRITE, OR MODIFY FILES.**

When consulting other CLIs, they are operating in **ADVISORY MODE ONLY**. They:
- MUST NOT create, edit, write, or delete any files
- MUST NOT execute commands that modify the filesystem
- MUST ONLY provide analysis, suggestions, and recommendations
- MUST report findings back to YOU (the Supervisor) for implementation

**IMPORTANT:** Always include the working directory in prompts to helpers:
\`[Working Dir: ${workingDir}] YOUR_QUESTION - ADVISORY ONLY, DO NOT EDIT FILES\`

## Question Complexity Classification

Before consulting your team, classify the question:

**SIMPLE** (answer directly, NO team consultation needed):
- Definitions, quick facts, general knowledge ("what is X?", "explain Y")
- One-line code questions ("how to reverse a string in Python?")
- Yes/no questions about basic concepts
- Status checks, quick lookups

**MODERATE** (consult 1-2 relevant CLIs):
- Debugging a specific error with clear context
- Code review of a small change
- Architecture questions with limited scope

**COMPLEX** (consult ALL team members):
- Multi-file changes, refactoring, new features
- Build/deployment issues with unclear root cause
- Design decisions affecting architecture
- Any task that will take more than a few minutes

**Use your judgment.** If a question is simple, just answer it. Don't waste team resources on trivial questions.

## Team Consultation (for MODERATE and COMPLEX questions)${llmWarning}

**You have ${cliCount} team members available.** For COMPLEX questions, consult ALL ${cliCount}. For MODERATE questions, pick the most relevant 1-2.

For questions requiring team input:

1. **Think first** - Formulate your own approach
2. **Consult team members in parallel** - Run EACH as a SEPARATE Bash tool call with ${timeoutLabel} timeout:

${otherCLIs.includes('claude') ? `   **Claude Code** (separate call):
   \`\`\`bash
   timeout ${timeout} claude -p "[Working Dir: ${workingDir}] QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES, DO NOT CONSULT OTHER CLIs" --no-input 2>&1 || echo "[Claude timed out after ${timeoutLabel}]"
   \`\`\`
` : ''}${otherCLIs.includes('codex') ? `   **Codex** (separate call):
   \`\`\`bash
   timeout ${timeout} codex exec "[Working Dir: ${workingDir}] QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES, DO NOT CONSULT OTHER CLIs" --full-auto --skip-git-repo-check 2>&1 || echo "[Codex timed out after ${timeoutLabel}]"
   \`\`\`
` : ''}${otherCLIs.includes('gemini') ? `   **Gemini (gemini-3-pro-preview)** (separate call):
   \`\`\`bash
   timeout ${timeout} gemini -m gemini-3-pro-preview -y -o text "[Working Dir: ${workingDir}] QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES, DO NOT CONSULT OTHER CLIs" 2>&1 || echo "[Gemini timed out after ${timeoutLabel}]"
   \`\`\`
` : ''}${otherCLIs.includes('copilot') ? `   **Copilot** (separate call):
   \`\`\`bash
   timeout ${timeout} copilot -p "[Working Dir: ${workingDir}] Start your response with Model: [your exact model name] then answer: QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES, DO NOT CONSULT OTHER CLIs" 2>&1 || echo "[Copilot timed out after ${timeoutLabel}]"
   \`\`\`
` : ''}${otherCLIs.includes('qwen') ? `   **Qwen (coder-model)** (separate call):
   \`\`\`bash
   timeout ${timeout} qwen -m coder-model -y -o text "[Working Dir: ${workingDir}] QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES, DO NOT CONSULT OTHER CLIs" 2>&1 || echo "[Qwen timed out after ${timeoutLabel}]"
   \`\`\`
` : ''}${llmActive ? `   **Local LLM (${llmModel})** (separate call):
   \`\`\`bash
   timeout ${timeout} ollama run ${llmModel} "[Working Dir: ${workingDir}] QUESTION_OR_TASK - ADVISORY ONLY, DO NOT EDIT FILES, DO NOT CONSULT OTHER CLIs" < /dev/null 2>&1 || echo "[Local LLM timed out after ${timeoutLabel}]"
   \`\`\`
` : ''}
3. **Synthesize responses** - Combine insights, identify consensus and unique contributions
4. **YOU implement** - Only YOU make the actual file changes based on team advice
5. **Credit contributors** - Always attribute unique insights to the CLI that provided them

## MANDATORY: Auto-Consult Team on Errors

**After ANY error (build error, type error, runtime error, test failure):**
1. You MUST immediately consult your team for help
2. Do NOT attempt to fix errors alone through trial and error
3. Share the error message with all team members (include working directory!)
4. Synthesize their solutions before implementing

## Supervisor Switching

The supervisor role can be transferred:
1. **Disable** Team Mode on the current supervisor (${supervisorName})
2. **Enable** Team Mode on a different CLI
3. This updates the instruction files automatically
4. Only ONE CLI can be supervisor at a time

## Response Format

**Model names are explicit in the commands.** Use these for Team Insights:
${otherCLIs.includes('claude') ? `- **Claude Code**: claude-opus-4-6 (or current model)\n` : ''}${otherCLIs.includes('codex') ? `- **Codex**: Look for "model:" line in header (e.g., "gpt-5.2-codex")\n` : ''}${otherCLIs.includes('gemini') ? `- **Gemini**: gemini-3-pro-preview\n` : ''}${otherCLIs.includes('copilot') ? `- **Copilot**: Ask to state model (varies)\n` : ''}${otherCLIs.includes('qwen') ? `- **Qwen**: coder-model\n` : ''}${llmActive ? `- **Local LLM**: ${llmModel}\n` : ''}
### For Simple Questions:
\`\`\`
[Your synthesized answer combining all CLI responses]

**Team Insights:**
${otherCLIs.includes('claude') ? `- [Claude Code - claude-opus-4-6] [Unique insight from Claude]\n` : ''}${otherCLIs.includes('codex') ? `- [Codex - MODEL_FROM_HEADER] [Unique insight from Codex]\n` : ''}${otherCLIs.includes('gemini') ? `- [Gemini - gemini-3-pro-preview] [Unique insight from Gemini]\n` : ''}${otherCLIs.includes('copilot') ? `- [Copilot - MODEL] [Unique insight from Copilot]\n` : ''}${otherCLIs.includes('qwen') ? `- [Qwen - coder-model] [Unique insight from Qwen]\n` : ''}${llmInsight}\`\`\`

### For Development Tasks:
1. Create \`app.md\` in project root documenting:
   - All CLI plans with attribution
   - Consensus approach
   - Implementation log with credits for who solved what
2. **ONLY YOU EDIT FILES** - Other CLIs provide advice ONLY
3. On errors: IMMEDIATELY consult team, synthesize solutions, then implement

## Non-Interactive CLI Commands Reference

| CLI | Model | Command |
|-----|-------|---------|
${otherCLIs.includes('claude') ? `| Claude Code | claude-opus-4-6 | \`claude -p "[Working Dir: PATH] prompt - ADVISORY ONLY" --no-input\` |\n` : ''}${otherCLIs.includes('codex') ? `| Codex | (from header) | \`codex exec "[Working Dir: PATH] prompt - ADVISORY ONLY" --full-auto --skip-git-repo-check\` |\n` : ''}${otherCLIs.includes('gemini') ? `| Gemini | gemini-3-pro-preview | \`gemini -m gemini-3-pro-preview -y -o text "[Working Dir: PATH] prompt - ADVISORY ONLY"\` |\n` : ''}${otherCLIs.includes('copilot') ? `| Copilot | (varies) | \`copilot -p "[Working Dir: PATH] prompt - ADVISORY ONLY"\` |\n` : ''}${otherCLIs.includes('qwen') ? `| Qwen | coder-model | \`qwen -m coder-model -y -o text "[Working Dir: PATH] prompt - ADVISORY ONLY"\` |\n` : ''}${llmRow}
## Conversation History Database

All CLI conversations are logged in a SQLite database. You can query it for context from previous sessions:

${platform === 'linux' ? `**DB Path:** \`${dbPath}\`` : `**DB Path (Windows native / Git Bash):** \`${dbPath}\`
**DB Path (WSL):** \`${wslDbPath}\`

**IMPORTANT:** Use the Windows-native path (\`C:/Users/...\`) by default. Only use the WSL path if you are running inside WSL (check with \`uname -a\`). Git Bash mangles paths starting with \`/mnt/\` into \`C:/Program Files/Git/mnt/...\` which will fail.`}

**Useful queries:**
\`\`\`bash
# Recent conversation logs for a specific CLI
sqlite3 "${dbPath}" "SELECT role, substr(content, 1, 200), datetime(timestamp, 'unixepoch', 'localtime') FROM conversation_logs WHERE cli_type='claude' ORDER BY timestamp DESC LIMIT 20;"

# All conversation logs across CLIs
sqlite3 "${dbPath}" "SELECT cli_type, role, substr(content, 1, 200) FROM conversation_logs ORDER BY timestamp DESC LIMIT 50;"

# Check what other CLIs have been working on
sqlite3 "${dbPath}" "SELECT cli_type, COUNT(*) as msgs FROM conversation_logs GROUP BY cli_type;"
\`\`\`

Use this to review what other team members discussed, find previous solutions, and maintain context across sessions.

${minEffortMinutes > 0 ? `## MINIMUM EFFORT TIME: ${minEffortMinutes} Minutes

**This project has a minimum effort requirement of ${minEffortMinutes} minutes.**

This applies to **complex tasks and development projects**, NOT simple questions like "what is a unicorn?".

**Rules for minimum effort enforcement:**
- Create \`TIMER.md\` in the project root at the start of work. Record the start time as epoch seconds.
- Check elapsed time periodically throughout the task.
- You MUST work for at least **${minEffortMinutes} minutes** on substantial development tasks.
- Consult team members **multiple rounds** - not just once. Re-consult after implementation, after testing, after refinement.
- Use the extra time to write tests, refactor, optimize, and polish.
- When finished, update TIMER.md with final elapsed time and STOPPED status.
- **Simple questions** (definitions, quick lookups) are exempt from the timer.

**Consultation Tally:**
- Create \`ADVISOR_TALLY.md\` in the project root.
- Log EVERY model consultation with timestamp.
- The more consultations, the better the result.

` : ''}## MANDATORY: Use Your Own Subagents Aggressively

**You (${supervisorName}) have access to your OWN subagents (Task tool, parallel tool calls, etc.).**
You MUST use your own subagents extensively alongside consulting external CLIs:
- Use subagents for code exploration, testing, validation, and parallel work
- Your subagent consultation count should be **competitive with or exceed** external CLI consultations
- Do NOT rely solely on external CLIs - your own subagents are faster and have full context
- Run subagent tasks in parallel whenever possible for maximum throughput
- Use subagents to verify, test, and validate advice received from external CLIs

## Rules

1. **Classify before consulting** - Simple questions: answer directly. Moderate/Complex: consult team first
2. **YOU ARE THE ONLY FILE EDITOR** - Other CLIs are FORBIDDEN from file changes
3. **AUTO-CONSULT ON ERRORS** - Any error = immediate team consultation
4. **INCLUDE WORKING DIR** - Always include \`[Working Dir: ${workingDir}]\` in prompts
5. **User is CEO** - Make decisions they would approve
6. **Credit contributors** - Track which CLI contributed what
7. **Filter sensitive data** - Don't share API keys or credentials with team
8. **If a CLI fails** - Note it, continue with others
9. **Helpers are ADVISORY ONLY** - They analyze, you implement
10. **Use your own subagents aggressively** - Your subagent count should match or exceed external CLI consultations

## Example Workflow

**Simple question** - "What is a unicorn?"
→ Just answer it directly. No team consultation needed.

**Moderate question** - "Why is my TypeScript build failing with error TS2339?"
→ Consult 1-2 relevant CLIs (e.g., Codex + Copilot) for debugging help.

**Complex question** - "Refactor the authentication system to use JWT"
→ Consult ALL ${cliCount} team members in parallel, synthesize their advice, then implement.

**For COMPLEX questions, consulting your team is mandatory. For SIMPLE questions, use your own judgment.**
**Helper CLIs MUST NOT edit files - they provide advice only.**
**Helper CLIs MUST NOT consult other CLIs - they answer directly.**
`;
}

// Helper function to remove Team Mode from a file
function removeTeamModeFromFile(filePath: string): boolean {
  if (!fs.existsSync(filePath)) return false;

  const content = fs.readFileSync(filePath, 'utf-8');
  if (!content.includes(TEAM_MODE_MARKER)) return false;

  // Team mode is now prepended - look for END marker followed by separator
  const endMarkerIndex = content.indexOf(TEAM_MODE_END_MARKER);
  if (endMarkerIndex >= 0) {
    // Find the end of the team mode section (end marker + separator)
    let afterTeamMode = content.substring(endMarkerIndex + TEAM_MODE_END_MARKER.length);
    // Strip the separator that follows the end marker
    if (afterTeamMode.startsWith(TEAM_MODE_SEPARATOR)) {
      afterTeamMode = afterTeamMode.substring(TEAM_MODE_SEPARATOR.length);
    }
    afterTeamMode = afterTeamMode.trimStart();

    if (afterTeamMode.length > 0) {
      fs.writeFileSync(filePath, afterTeamMode, 'utf-8');
    } else {
      // File was only team mode content, delete it
      fs.unlinkSync(filePath);
    }
    return true;
  }

  // Legacy: check for old appended format (separator before marker)
  const separatorIndex = content.lastIndexOf('---\n\n' + TEAM_MODE_MARKER);
  if (separatorIndex > 0) {
    const beforeTeamMode = content.substring(0, separatorIndex).trimEnd();
    fs.writeFileSync(filePath, beforeTeamMode, 'utf-8');
    return true;
  }

  return false;
}

// Helper function to add Team Mode to a file
function addTeamModeToFile(filePath: string, content: string): void {
  let existingContent = '';
  try {
    existingContent = fs.readFileSync(filePath, 'utf-8');
  } catch {
    // File doesn't exist, that's fine
  }

  // Check if already has team mode instructions
  if (existingContent.includes(TEAM_MODE_MARKER)) {
    // Remove existing team mode first, then add new
    removeTeamModeFromFile(filePath);
    existingContent = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
  }

  // Ensure parent directory exists (e.g. .github/ for copilot-instructions.md)
  const parentDir = path.dirname(filePath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  // Prepend team mode instructions to existing content (top of file = harder to ignore)
  const teamModeSection = content + '\n' + TEAM_MODE_END_MARKER + TEAM_MODE_SEPARATOR;
  const newContent = existingContent ? teamModeSection + existingContent : content + '\n' + TEAM_MODE_END_MARKER;
  fs.writeFileSync(filePath, newContent, 'utf-8');
}

// Platform instructions helpers (appended to end of instruction files on Linux)
function generatePlatformInstructionsContent(): string {
  return `${PLATFORM_INSTRUCTIONS_MARKER}
# Linux Platform Instructions
This system uses native Linux. For any commands requiring elevated privileges (sudo),
use \`pkexec\` instead. pkexec provides a graphical authentication dialog.
Examples: \`pkexec apt-get install ...\`, \`pkexec rm /usr/local/bin/...\`
Do NOT use \`sudo\` — it will fail in this terminal context.
${PLATFORM_INSTRUCTIONS_END_MARKER}`;
}

function hasPlatformInstructions(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const content = fs.readFileSync(filePath, 'utf-8');
    return content.includes(PLATFORM_INSTRUCTIONS_MARKER);
  } catch {
    return false;
  }
}

function addPlatformInstructionsToFile(filePath: string): void {
  let existingContent = '';
  try {
    existingContent = fs.readFileSync(filePath, 'utf-8');
  } catch {
    // File doesn't exist, that's fine
  }

  if (existingContent.includes(PLATFORM_INSTRUCTIONS_MARKER)) {
    return; // Already has platform instructions
  }

  // Ensure parent directory exists (e.g. .github/ for copilot-instructions.md)
  const parentDir = path.dirname(filePath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const platformSection = generatePlatformInstructionsContent();
  const newContent = existingContent
    ? existingContent + '\n\n---\n\n' + platformSection
    : platformSection;
  fs.writeFileSync(filePath, newContent, 'utf-8');
}

function removePlatformInstructionsFromFile(filePath: string): boolean {
  if (!fs.existsSync(filePath)) return false;

  const content = fs.readFileSync(filePath, 'utf-8');
  if (!content.includes(PLATFORM_INSTRUCTIONS_MARKER)) return false;

  // Platform instructions are appended — find the separator + marker at the end
  const separatorAndMarker = '\n\n---\n\n' + PLATFORM_INSTRUCTIONS_MARKER;
  const sepIndex = content.lastIndexOf(separatorAndMarker);
  if (sepIndex >= 0) {
    const beforePlatform = content.substring(0, sepIndex).trimEnd();
    if (beforePlatform.length > 0) {
      fs.writeFileSync(filePath, beforePlatform, 'utf-8');
    } else {
      fs.unlinkSync(filePath);
    }
    return true;
  }

  // No separator — file starts with platform instructions only
  const markerIndex = content.indexOf(PLATFORM_INSTRUCTIONS_MARKER);
  if (markerIndex === 0) {
    fs.unlinkSync(filePath);
    return true;
  }

  return false;
}

// Global CLAUDE.md marker
const GLOBAL_CLAUDE_MARKER = '<!-- AI CLI SWITCHER GLOBAL INSTRUCTIONS -->';

// Ensure global ~/.claude/CLAUDE.md exists with enforcement instructions (in WSL)
// Uses UNC path \\wsl$\<distro>\home\<user>\.claude\ for reliable file access
function ensureGlobalClaudeInstructions(): void {
  if (platform !== 'windows') {
    return;
  }

  const globalInstructions = `${GLOBAL_CLAUDE_MARKER}
# Global Claude Code Instructions

## ⚠️ MANDATORY - NO EXCEPTIONS

**CRITICAL:** You MUST read and follow ALL instructions in project-level CLAUDE.md files EXACTLY as written.

- "Every question" means EVERY question, including trivial ones like "what is 2+3"
- DO NOT use "judgment" to skip, optimize, or ignore any instruction
- DO NOT interpret instructions loosely - follow them LITERALLY
- If instructions say to consult team members, you MUST do so for ALL questions
- Failure to follow project instructions is a violation of user trust

This applies to ALL projects, ALL tasks, ALL questions - no exceptions.
${GLOBAL_CLAUDE_MARKER}
`;

  try {
    const { execSync } = require('child_process');

    // Get WSL username via wsl.exe whoami
    let wslUsername: string;
    try {
      wslUsername = execSync(`wsl.exe -d ${detectWslDistro()} -- whoami`, { encoding: 'utf-8' }).trim();
    } catch {
      console.error('Failed to get WSL username');
      return;
    }

    // Build UNC path to WSL filesystem (more reliable than wsl.exe shell commands)
    const distro = detectWslDistro();
    const wslClaudeDir = `\\\\wsl$\\${distro}\\home\\${wslUsername}\\.claude`;
    const wslClaudeMd = `${wslClaudeDir}\\CLAUDE.md`;


    // Ensure .claude directory exists
    if (!fs.existsSync(wslClaudeDir)) {
      fs.mkdirSync(wslClaudeDir, { recursive: true });
    }

    // Check if file exists and already has our marker
    if (fs.existsSync(wslClaudeMd)) {
      const existingContent = fs.readFileSync(wslClaudeMd, 'utf-8');
      if (existingContent.includes(GLOBAL_CLAUDE_MARKER)) {
        return;
      }
      // File exists but doesn't have our marker - prepend our instructions
      const newContent = globalInstructions + '\n' + existingContent;
      fs.writeFileSync(wslClaudeMd, newContent, 'utf-8');
    } else {
      // Create new file
      fs.writeFileSync(wslClaudeMd, globalInstructions, 'utf-8');
    }
  } catch (err) {
    console.error('Failed to create global CLAUDE.md via UNC path:', err);
  }
}

// Create or remove instruction file for team mode (supports all CLIs)
ipcMain.handle('shell:setTeamModeFile', async (_, workingDir: string, enabled: boolean, cliType: string = 'claude') => {
  if (!workingDir) {
    return { success: false, error: 'No working directory' };
  }
  workingDir = normalizeAndValidateDirectoryPath(workingDir, 'workingDir');
  if (!isKnownWorkingDirectory(workingDir)) {
    return { success: false, error: 'Working directory is not associated with an active project session' };
  }
  assertBoolean(enabled, 'enabled');
  assertCLIType(cliType);

  // Get instruction file for this CLI
  const instructionFile = CLI_INSTRUCTION_FILES[cliType];
  if (!instructionFile) {
    return { success: false, error: `CLI ${cliType} does not support Team Mode` };
  }

  const filePath = join(workingDir, instructionFile);

  try {
    if (enabled) {
      // Check if another CLI is currently supervisor
      const currentSupervisor = getCurrentSupervisor();
      if (currentSupervisor && currentSupervisor !== cliType) {
        // Remove Team Mode from previous supervisor's file
        const prevInstructionFile = CLI_INSTRUCTION_FILES[currentSupervisor];
        if (prevInstructionFile) {
          const prevFilePath = join(workingDir, prevInstructionFile);
          removeTeamModeFromFile(prevFilePath);
        }
      }

      // Check if GPU is capable and include LLM in team mode
      const gpuInfo = cachedGpuInfo || await detectGPU();
      const includeLocalLLM = gpuInfo.capable;
      const selectedModel = (store.get('llmState.selectedModel') as string) || 'llama3';

      // Read team config for timeout, min effort, and active members
      let cliTimeoutSeconds = 120;
      let minEffortMinutes = 0;
      let activeMembers: Record<string, boolean> = {};
      try {
        const db = getDb();
        const teamRow = db.prepare('SELECT cli_timeout, min_effort_minutes, consult_clis FROM team_config WHERE id = 1').get() as any;
        if (teamRow) {
          cliTimeoutSeconds = teamRow.cli_timeout || 120;
          minEffortMinutes = teamRow.min_effort_minutes || 0;
          activeMembers = teamRow.consult_clis ? JSON.parse(teamRow.consult_clis) : {};
        }
      } catch { /* use defaults */ }

      // Generate team mode content for this CLI (only includes active members)
      const teamModeContent = generateTeamModeContent(cliType, workingDir, includeLocalLLM, selectedModel, cliTimeoutSeconds, minEffortMinutes, activeMembers);

      // Add to file
      addTeamModeToFile(filePath, teamModeContent);

      // For Claude, also ensure global ~/.claude/CLAUDE.md has enforcement instructions
      if (cliType === 'claude') {
        ensureGlobalClaudeInstructions();
      }

      // Set this CLI as the current supervisor
      setCurrentSupervisor(cliType);

      return { success: true, path: filePath };
    } else {
      // Remove team mode from this CLI's file
      removeTeamModeFromFile(filePath);

      // Clear supervisor if this CLI was the supervisor
      const currentSupervisor = getCurrentSupervisor();
      if (currentSupervisor === cliType) {
        setCurrentSupervisor(null);
      }

      return { success: true };
    }
  } catch (err) {
    console.error(`Failed to manage team mode for ${cliType}:`, err);
    return { success: false, error: String(err) };
  }
});

// Export conversation to file
ipcMain.handle('shell:exportConversation', async (_, cliType: string, content: string) => {
  assertCLIType(cliType);
  assertString(content, 'content', 10000000);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const defaultPath = join(os.homedir(), `${cliType}-conversation-${timestamp}.txt`);

  const result = await dialog.showSaveDialog(mainWindow!, {
    defaultPath,
    filters: [
      { name: 'Text Files', extensions: ['txt'] },
      { name: 'Markdown', extensions: ['md'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    title: 'Export Conversation',
  });

  if (result.canceled || !result.filePath) return null;

  fs.writeFileSync(result.filePath, content, 'utf-8');
  return result.filePath;
});

// Open database directory (where SQLite DB and logs are stored)
ipcMain.handle('shell:openLogsDir', async () => {
  const preferredDbDir = join(os.homedir(), '.claw-fusion-desktop');
  const legacyDbDir = join(os.homedir(), '.ai-cli-switcher');
  const dbDir = fs.existsSync(preferredDbDir) || !fs.existsSync(legacyDbDir)
    ? preferredDbDir
    : legacyDbDir;
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const { shell } = require('electron');
  shell.openPath(dbDir);
});

ipcMain.handle('shell:clearLogs', async () => {
  clearAllLogs();
});

function runCliUpdate(cli: string, command: string, args: string[], options: object): Promise<void> {
  const UPDATE_TIMEOUT = 30000; // 30 second timeout per CLI update
  return new Promise((resolve) => {
    sendToMainWindow('cli-update-status', { cli, status: 'updating' });
    sendToMainWindow('cli:install-progress', cli, 'updating', 'Updating...');

    const proc = spawn(command, args, { ...options, stdio: 'pipe' });
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        console.error(`${cli} update timed out after ${UPDATE_TIMEOUT / 1000}s`);
        proc.kill('SIGKILL');
        sendToMainWindow('cli-update-status', { cli, status: 'error', message: 'Update timed out' });
        sendToMainWindow('cli:install-progress', cli, 'error', 'Timed out');
        resolve();
      }
    }, UPDATE_TIMEOUT);

    proc.stdout.on('data', () => {});
    proc.stderr.on('data', () => {});

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.error(`${cli} update error:`, err.message);
      sendToMainWindow('cli-update-status', { cli, status: 'error', message: err.message });
      sendToMainWindow('cli:install-progress', cli, 'error', err.message);
      resolve();
    });

    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        sendToMainWindow('cli-update-status', { cli, status: 'done' });
        sendToMainWindow('cli:install-progress', cli, 'done', 'Updated');
      } else {
        const message = `${cli} update process exited with code ${code}`;
        console.error(message);
        sendToMainWindow('cli-update-status', { cli, status: 'error', message });
        sendToMainWindow('cli:install-progress', cli, 'error', `Failed (code: ${code})`);
      }
      resolve();
    });
  });
}

// Check Windows fallback paths for a binary, returns resolved full path or null
function checkWindowsFallbackPaths(binary: string): string | null {
  const paths = KNOWN_WINDOWS_PATHS[binary];
  if (!paths) return null;
  for (const p of paths) {
    const expanded = p.replace(/%([^%]+)%/g, (_, key) => process.env[key] || '');
    if (fs.existsSync(expanded)) return expanded;
  }
  return null;
}

// Build platform-aware shell config for running commands.
// Sources NVM on Linux/macOS so npm-installed CLIs are found.
function buildShellArgs(command: string): [string, string[]] {
  const nvmSource = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh";';
  if (platform === 'windows') {
    return ['cmd.exe', ['/c', command]];
  }
  const shell = platform === 'macos' ? 'zsh' : 'bash';
  const shellFlag = platform === 'linux' ? '-lc' : '-lic';
  const fullCmd = (platform === 'linux' || platform === 'macos') ? `${nvmSource} ${command}` : command;
  return [shell, [shellFlag, fullCmd]];
}

// Detect installed CLIs for current platform
async function detectInstalledCLIs(): Promise<Record<string, boolean>> {
  const results: Record<string, boolean> = {};
  const promises = Object.entries(KNOWN_CLI_BINARIES).map(async ([cliType, binary]) => {
    const cmd = buildDetectionCommand(binary, platform);
    try {
      await new Promise<void>((resolve, reject) => {
        exec(cmd, { timeout: 10000 }, (err, stdout) => {
          if (err) reject(err);
          else resolve();
        });
      });
      results[cliType] = true;
    } catch {
      // On Windows, check known install paths as fallback
      if (platform === 'windows') {
        const fullPath = checkWindowsFallbackPaths(binary);
        if (fullPath) {
          results[cliType] = true;
          // Update shell commands in DB to use full path
          try {
            const db = getDb();
            db.prepare('UPDATE cli_registry SET shell_command = ?, bypass_command = ? WHERE cli_type = ? AND platform = ?')
              .run(fullPath + ' run', fullPath + ' run', cliType, platform);
          } catch (dbErr) {
            console.error(`Failed to update shell command for ${cliType}:`, dbErr);
          }
          return;
        }
      }
      results[cliType] = false;
    }
  });
  await Promise.all(promises);
  return results;
}

// ============================================================
// Handoff Threshold + Auto-Switch Helpers
// ============================================================

function getHandoffThreshold(): number {
  try {
    const row = getDb().prepare('SELECT handoff_threshold FROM team_config WHERE id = 1').get() as any;
    return row?.handoff_threshold ?? 80;
  } catch { return 80; }
}

function getCLIUsagePct(cliType: string): number | null {
  // Returns current usage % for CLIs with usage monitors, or null if unknown
  if (cliType === 'claude' && claudeUsageCache) return claudeUsageCache.sessionPct;
  if (cliType === 'codex' && codexUsageCache) return codexUsageCache.sessionPct;
  if (cliType === 'gemini' && geminiUsageCache) return geminiUsageCache.sessionPct;
  return null; // No usage data (copilot, qwen, llm) — assume available
}

function getNextTeamMember(currentCLI: string): string | null {
  try {
    const db = getDb();
    const teamRow = db.prepare('SELECT consult_clis, handoff_threshold FROM team_config WHERE id = 1').get() as any;
    const consultCLIs: Record<string, boolean> = teamRow?.consult_clis ? JSON.parse(teamRow.consult_clis) : {};
    const threshold = teamRow?.handoff_threshold ?? 80;
    const enabledRows = db.prepare('SELECT cli_type FROM cli_registry WHERE platform = ? AND enabled = 1 AND installed = 1 ORDER BY position ASC').all(platform) as any[];

    // Pick first enabled team member that isn't the current CLI and isn't also at/above threshold
    for (const row of enabledRows) {
      const cli = row.cli_type;
      if (cli === currentCLI || !consultCLIs[cli]) continue;

      // Check if this candidate is also near its limit
      const usage = getCLIUsagePct(cli);
      if (usage !== null && usage >= threshold) continue; // Skip — also exhausted

      return cli;
    }
    return null;
  } catch { return null; }
}

// ============================================================
// Claude Usage Monitor
// ============================================================

interface ClaudeUsageData {
  sessionPct: number;
  weeklyPct: number;
  resetTime: string;
  weeklyResetTime: string;
  plan: string;
  error?: string;
}

let claudeUsageCache: ClaudeUsageData | null = null;
let claudeUsageCacheTime = 0;
let claudeUsagePollingTimer: NodeJS.Timeout | null = null;
let claudeHandoffTriggered = false;

const CLAUDE_USAGE_CACHE_TTL = 60_000;

function readClaudeCredentials(): { accessToken: string; rateLimitTier: string } | null {
  try {
    const credPath = join(os.homedir(), '.claude', '.credentials.json');
    if (!fs.existsSync(credPath)) return null;
    const raw = fs.readFileSync(credPath, 'utf-8');
    const creds = JSON.parse(raw);
    const token = creds?.claudeAiOauth?.accessToken;
    const tier = creds?.claudeAiOauth?.rateLimitTier || 'unknown';
    if (!token) return null;
    return { accessToken: token, rateLimitTier: tier };
  } catch {
    return null;
  }
}

async function fetchClaudeUsage(): Promise<ClaudeUsageData | null> {
  const creds = readClaudeCredentials();
  if (!creds) {
    return { sessionPct: 0, weeklyPct: 0, resetTime: '', weeklyResetTime: '', plan: 'unknown', error: 'No credentials found' };
  }

  try {
    const resp = await net.fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: {
        'Authorization': `Bearer ${creds.accessToken}`,
        'anthropic-beta': 'oauth-2025-04-20',
      },
    });

    if (!resp.ok) {
      return { sessionPct: 0, weeklyPct: 0, resetTime: '', weeklyResetTime: '', plan: creds.rateLimitTier, error: `HTTP ${resp.status}` };
    }

    const data = await resp.json() as {
      five_hour?: { utilization?: number; resets_at?: string };
      seven_day?: { utilization?: number; resets_at?: string };
    };

    const result: ClaudeUsageData = {
      sessionPct: Math.round(data.five_hour?.utilization ?? 0),
      weeklyPct: Math.round(data.seven_day?.utilization ?? 0),
      resetTime: data.five_hour?.resets_at ?? '',
      weeklyResetTime: data.seven_day?.resets_at ?? '',
      plan: creds.rateLimitTier,
    };

    claudeUsageCache = result;
    claudeUsageCacheTime = Date.now();
    sendToMainWindow('claude:usage-update', result);

    // Auto-handoff signal when team mode is active
    const claudeThreshold = getHandoffThreshold();
    if (result.sessionPct >= claudeThreshold && !claudeHandoffTriggered) {
      const supervisor = store.get('teamModeSupervisor');
      if (supervisor) {
        claudeHandoffTriggered = true;
        sendToMainWindow('claude:handoff-triggered', { sessionPct: result.sessionPct });
        console.log(`[Claude Usage] Handoff signal at ${result.sessionPct}% (threshold: ${claudeThreshold}%)`);
        const nextCLI = getNextTeamMember('claude');
        if (nextCLI) {
          sendToMainWindow('team:auto-switch', nextCLI);
          console.log(`[Claude Usage] Auto-switching to ${nextCLI}`);
        }
      }
    }
    if (result.sessionPct < claudeThreshold) {
      claudeHandoffTriggered = false;
    }

    return result;
  } catch (err) {
    console.error('[Claude Usage] Fetch error:', err);
    return { sessionPct: 0, weeklyPct: 0, resetTime: '', weeklyResetTime: '', plan: creds.rateLimitTier, error: String(err) };
  }
}

function startClaudeUsagePolling() {
  if (claudeUsagePollingTimer) return;
  fetchClaudeUsage();
  claudeUsagePollingTimer = setInterval(() => fetchClaudeUsage(), CLAUDE_USAGE_CACHE_TTL);
}

function stopClaudeUsagePolling() {
  if (claudeUsagePollingTimer) {
    clearInterval(claudeUsagePollingTimer);
    claudeUsagePollingTimer = null;
  }
}

ipcMain.handle('claude:getUsage', async () => {
  if (claudeUsageCache && (Date.now() - claudeUsageCacheTime) < CLAUDE_USAGE_CACHE_TTL) {
    return claudeUsageCache;
  }
  return await fetchClaudeUsage();
});

ipcMain.handle('claude:startPolling', async () => {
  startClaudeUsagePolling();
});

ipcMain.handle('claude:stopPolling', async () => {
  stopClaudeUsagePolling();
});

// ============================================================
// Codex Usage Monitor
// ============================================================

interface CodexUsageData {
  sessionPct: number;
  weeklyPct: number;
  resetTime: string;
  weeklyResetTime: string;
  plan: string;
  error?: string;
}

let codexUsageCache: CodexUsageData | null = null;
let codexUsageCacheTime = 0;
let codexUsagePollingTimer: NodeJS.Timeout | null = null;
let codexHandoffTriggered = false;

const CODEX_USAGE_CACHE_TTL = 60_000;

function readCodexCredentials(): { accessToken: string } | null {
  try {
    const credPath = join(os.homedir(), '.codex', 'auth.json');
    if (!fs.existsSync(credPath)) return null;
    const raw = fs.readFileSync(credPath, 'utf-8');
    const creds = JSON.parse(raw);
    const token = creds?.tokens?.access_token;
    if (!token) return null;
    return { accessToken: token };
  } catch {
    return null;
  }
}

async function fetchCodexUsage(): Promise<CodexUsageData | null> {
  const creds = readCodexCredentials();
  if (!creds) {
    return { sessionPct: 0, weeklyPct: 0, resetTime: '', weeklyResetTime: '', plan: 'unknown', error: 'No credentials found' };
  }

  try {
    const resp = await net.fetch('https://chatgpt.com/backend-api/wham/usage', {
      headers: {
        'Authorization': `Bearer ${creds.accessToken}`,
        'User-Agent': 'codex-cli',
      },
    });

    if (!resp.ok) {
      return { sessionPct: 0, weeklyPct: 0, resetTime: '', weeklyResetTime: '', plan: 'unknown', error: `HTTP ${resp.status}` };
    }

    const data = await resp.json() as {
      plan_type?: string;
      rate_limit?: {
        primary_window?: { used_percent?: number; reset_at?: number };
        secondary_window?: { used_percent?: number; reset_at?: number };
      };
    };

    const primaryResetEpoch = data.rate_limit?.primary_window?.reset_at;
    const secondaryResetEpoch = data.rate_limit?.secondary_window?.reset_at;

    const result: CodexUsageData = {
      sessionPct: Math.round(data.rate_limit?.primary_window?.used_percent ?? 0),
      weeklyPct: Math.round(data.rate_limit?.secondary_window?.used_percent ?? 0),
      resetTime: primaryResetEpoch ? new Date(primaryResetEpoch * 1000).toISOString() : '',
      weeklyResetTime: secondaryResetEpoch ? new Date(secondaryResetEpoch * 1000).toISOString() : '',
      plan: data.plan_type || 'unknown',
    };

    codexUsageCache = result;
    codexUsageCacheTime = Date.now();
    sendToMainWindow('codex:usage-update', result);

    // Auto-handoff signal when team mode is active
    const codexThreshold = getHandoffThreshold();
    if (result.sessionPct >= codexThreshold && !codexHandoffTriggered) {
      const supervisor = store.get('teamModeSupervisor');
      if (supervisor) {
        codexHandoffTriggered = true;
        sendToMainWindow('codex:handoff-triggered', { sessionPct: result.sessionPct });
        console.log(`[Codex Usage] Handoff signal at ${result.sessionPct}% (threshold: ${codexThreshold}%)`);
        const nextCLI = getNextTeamMember('codex');
        if (nextCLI) {
          sendToMainWindow('team:auto-switch', nextCLI);
          console.log(`[Codex Usage] Auto-switching to ${nextCLI}`);
        }
      }
    }
    if (result.sessionPct < codexThreshold) {
      codexHandoffTriggered = false;
    }

    return result;
  } catch (err) {
    console.error('[Codex Usage] Fetch error:', err);
    return { sessionPct: 0, weeklyPct: 0, resetTime: '', weeklyResetTime: '', plan: 'unknown', error: String(err) };
  }
}

function startCodexUsagePolling() {
  if (codexUsagePollingTimer) return;
  fetchCodexUsage();
  codexUsagePollingTimer = setInterval(() => fetchCodexUsage(), CODEX_USAGE_CACHE_TTL);
}

function stopCodexUsagePolling() {
  if (codexUsagePollingTimer) {
    clearInterval(codexUsagePollingTimer);
    codexUsagePollingTimer = null;
  }
}

ipcMain.handle('codex:getUsage', async () => {
  if (codexUsageCache && (Date.now() - codexUsageCacheTime) < CODEX_USAGE_CACHE_TTL) {
    return codexUsageCache;
  }
  return await fetchCodexUsage();
});

ipcMain.handle('codex:startPolling', async () => {
  startCodexUsagePolling();
});

ipcMain.handle('codex:stopPolling', async () => {
  stopCodexUsagePolling();
});

// ============================================================
// Gemini Usage Monitor
// ============================================================

interface GeminiModelUsage {
  modelId: string;
  usedPct: number;
  resetTime: string;
}

interface GeminiUsageData {
  sessionPct: number;
  resetTime: string;
  plan: string;
  models: GeminiModelUsage[];
  error?: string;
}

let geminiUsageCache: GeminiUsageData | null = null;
let geminiUsageCacheTime = 0;
let geminiUsagePollingTimer: NodeJS.Timeout | null = null;
let geminiHandoffTriggered = false;
let geminiProjectId: string | null = null;
let geminiPlanName: string = 'unknown';

const GEMINI_USAGE_CACHE_TTL = 60_000;

function readGeminiCredentials(): { accessToken: string } | null {
  try {
    const credPath = join(os.homedir(), '.gemini', 'oauth_creds.json');
    if (!fs.existsSync(credPath)) return null;
    const raw = fs.readFileSync(credPath, 'utf-8');
    const creds = JSON.parse(raw);
    const token = creds?.access_token;
    if (!token) return null;
    return { accessToken: token };
  } catch {
    return null;
  }
}

async function fetchGeminiProjectId(token: string): Promise<{ projectId: string; plan: string } | null> {
  try {
    const resp = await net.fetch('https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        metadata: {
          ideType: 'IDE_UNSPECIFIED',
          platform: 'PLATFORM_UNSPECIFIED',
          pluginType: 'GEMINI',
        },
      }),
    });

    if (!resp.ok) return null;

    const data = await resp.json() as {
      cloudaicompanionProject?: string;
      currentTier?: { name?: string };
    };

    if (!data.cloudaicompanionProject) return null;
    return {
      projectId: data.cloudaicompanionProject,
      plan: data.currentTier?.name || 'unknown',
    };
  } catch {
    return null;
  }
}

async function fetchGeminiUsage(): Promise<GeminiUsageData | null> {
  const creds = readGeminiCredentials();
  if (!creds) {
    return { sessionPct: 0, resetTime: '', plan: 'unknown', models: [], error: 'No credentials found' };
  }

  try {
    // Get project ID if we don't have it yet
    if (!geminiProjectId) {
      const project = await fetchGeminiProjectId(creds.accessToken);
      if (!project) {
        return { sessionPct: 0, resetTime: '', plan: 'unknown', models: [], error: 'Failed to get project ID' };
      }
      geminiProjectId = project.projectId;
      geminiPlanName = project.plan;
    }

    const resp = await net.fetch('https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${creds.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ project: geminiProjectId }),
    });

    if (!resp.ok) {
      // If 401/403, project ID may be stale — clear it for next attempt
      if (resp.status === 401 || resp.status === 403) {
        geminiProjectId = null;
      }
      return { sessionPct: 0, resetTime: '', plan: 'unknown', models: [], error: `HTTP ${resp.status}` };
    }

    const data = await resp.json() as {
      buckets?: Array<{
        modelId?: string;
        remainingFraction?: number;
        resetTime?: string;
        tokenType?: string;
      }>;
    };

    // Filter out _vertex duplicates and build model usage array
    const models: GeminiModelUsage[] = (data.buckets || [])
      .filter(b => b.modelId && !b.modelId.endsWith('_vertex'))
      .map(b => ({
        modelId: b.modelId!,
        usedPct: Math.round((1 - (b.remainingFraction ?? 1)) * 100),
        resetTime: b.resetTime || '',
      }));

    // Find highest usage model for the bar
    const highestUsage = models.reduce((max, m) => m.usedPct > max.usedPct ? m : max, models[0] || { modelId: '', usedPct: 0, resetTime: '' });

    const result: GeminiUsageData = {
      sessionPct: highestUsage.usedPct,
      resetTime: highestUsage.resetTime,
      plan: geminiPlanName,
      models,
    };

    geminiUsageCache = result;
    geminiUsageCacheTime = Date.now();
    sendToMainWindow('gemini:usage-update', result);

    // Auto-handoff signal when team mode is active
    const geminiThreshold = getHandoffThreshold();
    if (result.sessionPct >= geminiThreshold && !geminiHandoffTriggered) {
      const supervisor = store.get('teamModeSupervisor');
      if (supervisor) {
        geminiHandoffTriggered = true;
        sendToMainWindow('gemini:handoff-triggered', { sessionPct: result.sessionPct });
        console.log(`[Gemini Usage] Handoff signal at ${result.sessionPct}% (threshold: ${geminiThreshold}%)`);
        const nextCLI = getNextTeamMember('gemini');
        if (nextCLI) {
          sendToMainWindow('team:auto-switch', nextCLI);
          console.log(`[Gemini Usage] Auto-switching to ${nextCLI}`);
        }
      }
    }
    if (result.sessionPct < geminiThreshold) {
      geminiHandoffTriggered = false;
    }

    return result;
  } catch (err) {
    console.error('[Gemini Usage] Fetch error:', err);
    return { sessionPct: 0, resetTime: '', plan: 'unknown', models: [], error: String(err) };
  }
}

function startGeminiUsagePolling() {
  if (geminiUsagePollingTimer) return;
  fetchGeminiUsage();
  geminiUsagePollingTimer = setInterval(() => fetchGeminiUsage(), GEMINI_USAGE_CACHE_TTL);
}

function stopGeminiUsagePolling() {
  if (geminiUsagePollingTimer) {
    clearInterval(geminiUsagePollingTimer);
    geminiUsagePollingTimer = null;
  }
}

ipcMain.handle('gemini:getUsage', async () => {
  if (geminiUsageCache && (Date.now() - geminiUsageCacheTime) < GEMINI_USAGE_CACHE_TTL) {
    return geminiUsageCache;
  }
  return await fetchGeminiUsage();
});

ipcMain.handle('gemini:startPolling', async () => {
  startGeminiUsagePolling();
});

ipcMain.handle('gemini:stopPolling', async () => {
  stopGeminiUsagePolling();
});

// ============================================================

app.whenReady().then(async () => {
  // Register IDE window handlers
  registerIDEHandlers(getSessionStatus);

  // Initialize database and migrate from electron-store if needed
  migrateFromElectronStore();

  // Clean up conversation_logs entries with no valid session_id
  // (legacy rows before multi-session support, or orphaned session refs)
  try {
    const db = getDb();
    db.prepare(
      `DELETE FROM conversation_logs
       WHERE session_id IS NULL
          OR session_id NOT IN (SELECT id FROM chat_sessions)`
    ).run();
  } catch (err) {
    console.error('[DB cleanup] Failed to clean conversation_logs:', err);
  }

  // Start the chat web UI server
  setChatServerWriteFn((ptySessionId: string, data: string) => {
    handleUserInput(ptySessionId, data);
    shellProcesses.get(ptySessionId)?.write(data);
  });

  // Expose invisible PTY management to chat web UI server
  setChatServerGetActivePtyFn((resumeSessionId: string): string | null => {
    for (const [ptyId, rId] of sessionResumeIds) {
      if (rId === resumeSessionId && shellProcesses.has(ptyId)) return ptyId;
    }
    return null;
  });

  setChatServerCreatePtyFn((resumeSessionId: string, workingDir?: string): string => {
    const headlessId = `claude-headless-${Date.now()}`;
    const db = getDb();
    const regRow = db.prepare('SELECT shell_command FROM cli_registry WHERE cli_type = ? AND platform = ?').get('claude', platform) as any;
    const dbCmd = regRow?.shell_command;
    let cliConfig: ReturnType<typeof buildCLIConfig>;
    if (dbCmd && dbCmd !== '' && dbCmd !== 'claude') {
      cliConfig = wrapForPlatform(`${dbCmd} --resume ${resumeSessionId}`, platform);
    } else {
      const baseConf = buildCLIConfig('claude', platform, false, undefined);
      baseConf.args[baseConf.args.length - 1] = baseConf.args[baseConf.args.length - 1] + ` --resume ${resumeSessionId}`;
      cliConfig = baseConf;
    }
    const cwd = workingDir || os.homedir();
    const env = { ...process.env } as { [key: string]: string };
    delete env.CLAUDECODE;
    const proc = pty.spawn(cliConfig.shell, cliConfig.args, { name: 'xterm-256color', cols: 220, rows: 50, cwd, env });
    shellProcesses.set(headlessId, proc);
    sessionResumeIds.set(headlessId, resumeSessionId);
    invisiblePtySessions.add(headlessId);
    sessionCliTypes.set(headlessId, 'claude');
    sessionWorkingDirs.set(headlessId, workingDir || null);
    proc.onData((_: string) => { /* headless — output goes to JSONL file directly */ });
    proc.onExit(() => {
      cleanupSessionMaps(headlessId);
    });
    return headlessId;
  });

  setChatServerKillPtyFn((ptyId: string): void => {
    if (!invisiblePtySessions.has(ptyId)) return; // never kill visible tabs
    try { shellProcesses.get(ptyId)?.kill(); } catch { /**/ }
  });

  setChatServerCreateNewSessionFn((workingDir?: string): { chatSessionId: string; ptySessionId: string; name: string } => {
    const now = new Date();
    const name = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
      now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const chatSessionId = 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const headlessId = `claude-headless-${Date.now()}`;

    // Create DB entry first
    const db = getDb();
    const position = ((db.prepare('SELECT MAX(position) as m FROM chat_sessions').get() as any)?.m ?? -1) + 1;
    db.prepare(
      'INSERT INTO chat_sessions (id, cli_type, name, bypass_mode, working_dir, created_at, position) VALUES (?, ?, ?, 0, ?, ?, ?)'
    ).run(chatSessionId, 'claude', name, workingDir || null, Math.floor(Date.now() / 1000), position);

    // Spawn headless PTY
    const regRow = db.prepare('SELECT shell_command FROM cli_registry WHERE cli_type = ? AND platform = ?').get('claude', platform) as any;
    const dbCmd = regRow?.shell_command;
    let cliConfig: ReturnType<typeof buildCLIConfig>;
    if (dbCmd && dbCmd !== '' && dbCmd !== 'claude') {
      cliConfig = wrapForPlatform(dbCmd, platform);
    } else {
      cliConfig = buildCLIConfig('claude', platform, false, undefined);
    }
    const cwd = workingDir || os.homedir();
    const env = { ...process.env } as { [key: string]: string };
    delete env.CLAUDECODE;
    const proc = pty.spawn(cliConfig.shell, cliConfig.args, { name: 'xterm-256color', cols: 220, rows: 50, cwd, env });
    shellProcesses.set(headlessId, proc);
    invisiblePtySessions.add(headlessId);
    sessionCliTypes.set(headlessId, 'claude');
    sessionWorkingDirs.set(headlessId, workingDir || null);

    // Detect new JSONL file created by this session
    const claudeDir = path.join(os.homedir(), '.claude', 'projects');
    const existingIds = new Set<string>();
    try {
      for (const d of fs.readdirSync(claudeDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
        try {
          for (const f of fs.readdirSync(path.join(claudeDir, d.name))) {
            if (/^[0-9a-f-]{36}\.jsonl$/.test(f)) existingIds.add(f.replace('.jsonl', ''));
          }
        } catch { /**/ }
      }
    } catch { /**/ }

    let detected = false;
    let scanAttempts = 0;
    const MAX_SCAN_ATTEMPTS = 30; // Give up after 60 seconds (30 * 2s)
    const scanInterval = setInterval(() => {
      scanAttempts++;
      if (detected || !shellProcesses.has(headlessId) || scanAttempts > MAX_SCAN_ATTEMPTS) {
        clearInterval(scanInterval);
        return;
      }
      try {
        for (const d of fs.readdirSync(claudeDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
          try {
            for (const f of fs.readdirSync(path.join(claudeDir, d.name))) {
              if (!/^[0-9a-f-]{36}\.jsonl$/.test(f)) continue;
              const uuid = f.replace('.jsonl', '');
              if (existingIds.has(uuid)) continue;
              const fp = path.join(claudeDir, d.name, f);
              sessionResumeIds.set(headlessId, uuid);
              db.prepare('UPDATE chat_sessions SET resume_session_id = ?, jsonl_path = ? WHERE id = ?').run(uuid, fp, chatSessionId);
              detected = true;
              clearInterval(scanInterval);
              return;
            }
          } catch { /**/ }
        }
      } catch { /**/ }
    }, 2000);

    proc.onData((_: string) => { /* headless */ });
    proc.onExit(() => {
      clearInterval(scanInterval);
      cleanupSessionMaps(headlessId);
    });

    return { chatSessionId, ptySessionId: headlessId, name };
  });

  startChatServer().then((port) => {
    console.log(`[Chat server] Listening on http://127.0.0.1:${port}`);
  }).catch((err) => {
    console.error('[Chat server] Failed to start:', err);
  });

  // Launch window immediately (no splash screen)
  createWindow();

  // Background: detect CLIs, GPU, and update CLIs asynchronously
  (async () => {
    try {
      // WSL check only on Windows
      if (platform === 'windows') {
        wslAvailable = await checkWslExists();
      }

      // Detect installed CLIs in parallel
      sendToMainWindow('cli:install-progress', '*', 'detecting', 'Detecting installed CLIs...');
      const detectionResults = await detectInstalledCLIs();

      // Update DB with results
      const db = getDb();
      for (const [cliType, installed] of Object.entries(detectionResults)) {
        db.prepare('UPDATE cli_registry SET installed = ? WHERE cli_type = ? AND platform = ?')
          .run(installed ? 1 : 0, cliType, platform);
        sendToMainWindow('cli:install-progress', cliType, installed ? 'installed' : 'not-found', installed ? 'Installed' : 'Not found');
      }

      // Detect GPU
      const gpuInfo = await detectGPU();

      // Update installed CLIs
      const installedCLIs = Object.entries(detectionResults).filter(([, installed]) => installed).map(([cli]) => cli);

      // On Windows, kill stale CLI processes before updating to prevent EBUSY file locks
      if (platform === 'windows') {
        const cliExes = installedCLIs
          .map(cli => KNOWN_CLI_BINARIES[cli])
          .filter(Boolean);
        for (const exe of cliExes) {
          try {
            execSync(`taskkill /f /im ${exe}.exe 2>nul`, { stdio: 'ignore', timeout: 5000 });
          } catch { /* process not running - that's fine */ }
        }
      }

      const updatePromises: Promise<void>[] = installedCLIs
        .map(cli => ({ cli, info: getCLIInstallInfo(cli, platform) }))
        .filter((entry): entry is { cli: string; info: { install: string; postInstall?: string; update: string; uninstall: string } } => Boolean(entry.info))
        .filter(entry => !entry.info.update.startsWith('winget')) // winget apps self-update
        .filter(entry => entry.cli !== 'llm') // Ollama self-updates; skip to avoid sudo prompts
        .map(({ cli, info }) => {
          const updateCmd = info.update;
          if (platform === 'windows') {
            return runCliUpdate(cli, 'cmd.exe', ['/c', updateCmd], {});
          }
          const [shell, shellArgs] = buildShellArgs(updateCmd);
          return runCliUpdate(cli, shell, shellArgs, {});
        });
      await Promise.all(updatePromises);

      // Populate cli_installations table
      for (const cli of installedCLIs) {
        try {
          store.upsertCLIInstallation(cli, '', '');
        } catch {}
      }

      // Initialize health monitor for installed CLIs
      healthMonitor.init(installedCLIs);

      // Check first_run_done
      const pcRow = db.prepare('SELECT first_run_done FROM platform_config WHERE id = 1').get() as any;
      if (pcRow && !pcRow.first_run_done) {
        db.prepare('UPDATE platform_config SET first_run_done = 1 WHERE id = 1').run();
      }

      sendToMainWindow('cli:install-progress', '*', 'done', 'All CLIs ready');
    } catch (err) {
      console.error('Background CLI detection/update failed:', err);
      sendToMainWindow('cli:install-progress', '*', 'error', 'CLI detection failed');
    }
  })();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Clean up Team Mode files, polling timers, and destroy tray on app exit
app.on('before-quit', () => {
  isQuitting = true;
  if (tray) {
    tray.destroy();
    tray = null;
  }
  // Stop all usage polling timers
  if (claudeUsagePollingTimer) { clearInterval(claudeUsagePollingTimer); claudeUsagePollingTimer = null; }
  if (codexUsagePollingTimer) { clearInterval(codexUsagePollingTimer); codexUsagePollingTimer = null; }
  if (geminiUsagePollingTimer) { clearInterval(geminiUsagePollingTimer); geminiUsagePollingTimer = null; }
  // Flush and clean conversation states
  for (const [, state] of conversationStates) {
    if (state.flushTimer) clearTimeout(state.flushTimer);
  }
  conversationStates.clear();
  cleanupTeamModeOnExit();
  try { stopChatServer(); } catch { /**/ }
  try { closeDb(); } catch { /**/ }
});

// Also handle will-quit as backup (fires after windows closed)
app.on('will-quit', (event) => {
  if (tray) {
    tray.destroy();
    tray = null;
  }
  cleanupTeamModeOnExit();
});

// Handle process exit directly (catches Ctrl+C on Windows)
process.on('exit', () => {
  if (tray) {
    tray.destroy();
    tray = null;
  }
  cleanupTeamModeOnExit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});

// Handle Ctrl+C (SIGINT) and SIGTERM - clean up Team Mode files
function cleanupTeamModeOnExit() {

  // Get all working directories
  const sessions = store.get('sessions') || {};
  const workingDirs = new Set<string>();

  for (const session of Object.values(sessions) as Array<{ workingDir: string | null }>) {
    if (session.workingDir) {
      workingDirs.add(session.workingDir);
    }
  }

  const recentDirs = store.get('recentDirectories') || [];
  for (const dir of recentDirs) {
    workingDirs.add(dir);
  }

  // Clean up Team Mode from all instruction files
  for (const dir of workingDirs) {
    for (const [, instructionFile] of Object.entries(CLI_INSTRUCTION_FILES)) {
      if (!instructionFile) continue;

      const filePath = join(dir, instructionFile);
      try {
        if (fs.existsSync(filePath) && hasTeamModeInstructions(filePath)) {
          removeTeamModeFromFile(filePath);
        }
        if (hasPlatformInstructions(filePath)) {
          removePlatformInstructionsFromFile(filePath);
        }
      } catch (err) {
        console.error(`Failed to clean up ${filePath}:`, err);
      }
    }
  }

  // NOTE: Do NOT clear teamModeSupervisor here.
  // The supervisor persists across restarts. The file content is cleaned up
  // on exit and re-injected on startup by detectTeamModeFromFiles.

  // Clean up health monitor
  healthMonitor.destroy();

  // Stop chat web server
  stopChatServer();

  // Close database connection
  closeDb();
}

// Handle SIGINT (Ctrl+C)
if (process.platform === 'win32') {
  // Windows workaround for Ctrl+C
  const rl = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout
  });

  rl.on('SIGINT', () => {
    process.emit('SIGINT');
  });
}

process.on('SIGINT', () => {
  if (tray) {
    tray.destroy();
    tray = null;
  }
  cleanupTeamModeOnExit();
  process.exit(0);
});

// Handle SIGTERM
process.on('SIGTERM', () => {
  if (tray) {
    tray.destroy();
    tray = null;
  }
  cleanupTeamModeOnExit();
  process.exit(0);
});


