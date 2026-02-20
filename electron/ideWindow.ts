import { BrowserWindow, ipcMain, screen } from 'electron';
import { join, normalize, resolve, relative } from 'path';
import * as fs from 'fs';
import * as chokidar from 'chokidar';
import { isPathSafe, isBinaryFile, getLanguage } from './utils/paths';

// IDE Window instance (single instance by default)
let ideWindow: BrowserWindow | null = null;

// File watcher instance
let fileWatcher: chokidar.FSWatcher | null = null;
let currentWatchRoot: string | null = null;

// Debounce timer for file changes
let changeDebounceTimer: NodeJS.Timeout | null = null;
const pendingChanges: Map<string, { type: string; path: string }> = new Map();

// Default ignored folders
const IGNORED_FOLDERS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.turbo',
  'out',
  '.cache',
  '.vscode',
  '__pycache__',
  '.pytest_cache',
];

// Max file size for reading (2MB)
const MAX_FILE_SIZE = 2 * 1024 * 1024;

// File extensions for syntax highlighting
const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.json', '.md', '.css', '.scss', '.less',
  '.html', '.htm', '.xml', '.yaml', '.yml', '.toml', '.ini', '.conf',
  '.py', '.rb', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.hpp',
  '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd',
  '.sql', '.graphql', '.gql', '.vue', '.svelte', '.astro',
  '.txt', '.log', '.env', '.gitignore', '.dockerignore', '.editorconfig',
]);

export function createIDEWindow(mainWindow: BrowserWindow | null): BrowserWindow {
  // If already open, focus it
  if (ideWindow && !ideWindow.isDestroyed()) {
    ideWindow.focus();
    return ideWindow;
  }

  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
  const displays = screen.getAllDisplays();

  // Try to open on second monitor if available
  let x: number | undefined;
  let y: number | undefined;
  if (displays.length > 1) {
    const secondDisplay = displays[1];
    x = secondDisplay.bounds.x + 50;
    y = secondDisplay.bounds.y + 50;
  }

  const iconPath = process.platform === 'win32'
    ? join(__dirname, '../assets/Claw Fusion.ico')
    : join(__dirname, '../assets/Claw Fusion.png');

  ideWindow = new BrowserWindow({
    width: Math.min(1400, screenWidth),
    height: Math.min(900, screenHeight),
    x,
    y,
    title: 'Claw Fusion Desktop - IDE View',
    backgroundColor: '#0d1117',
    frame: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0d1117', symbolColor: '#e6edf3', height: 40 },
    icon: iconPath,
    show: false, // Don't show until ready
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Show window as soon as it's ready to render
  ideWindow.once('ready-to-show', () => {
    ideWindow?.show();
  });

  // Load the IDE window HTML
  if (process.env.NODE_ENV === 'development' || !require('electron').app.isPackaged) {
    ideWindow.loadURL('http://localhost:5173/ide.html');
  } else {
    ideWindow.loadFile(join(__dirname, '../dist/ide.html'));
  }

  ideWindow.on('closed', () => {
    ideWindow = null;
    // Clean up watcher when window closes
    stopWatching();
  });

  return ideWindow;
}

export function getIDEWindow(): BrowserWindow | null {
  return ideWindow && !ideWindow.isDestroyed() ? ideWindow : null;
}

// Send message to IDE window
function sendToIDE(channel: string, ...args: any[]) {
  if (ideWindow && !ideWindow.isDestroyed()) {
    ideWindow.webContents.send(channel, ...args);
  }
}

function normalizeAbsolutePath(pathValue: string): string {
  return normalize(resolve(pathValue));
}

function getAllowedRoots(getSessionStatus: () => Record<string, { active: boolean; workingDir: string | null }>): Set<string> {
  const allowed = new Set<string>();
  const status = getSessionStatus();

  for (const value of Object.values(status)) {
    if (!value?.workingDir) continue;
    try {
      const normalized = normalizeAbsolutePath(value.workingDir);
      if (fs.existsSync(normalized) && fs.statSync(normalized).isDirectory()) {
        allowed.add(normalized);
      }
    } catch {
      // Ignore invalid or inaccessible paths
    }
  }

  return allowed;
}

function assertAllowedRootPath(
  rootPath: string,
  getSessionStatus: () => Record<string, { active: boolean; workingDir: string | null }>
): string {
  if (typeof rootPath !== 'string' || !rootPath.trim()) {
    throw new Error('Invalid root path');
  }

  const normalizedRoot = normalizeAbsolutePath(rootPath);
  const allowedRoots = getAllowedRoots(getSessionStatus);
  if (!allowedRoots.has(normalizedRoot)) {
    throw new Error('Access denied: Root path is not an active project directory');
  }

  return normalizedRoot;
}

// Start watching a directory
function startWatching(rootPath: string) {
  // Stop existing watcher
  stopWatching();

  currentWatchRoot = rootPath;

  const ignored = IGNORED_FOLDERS.map(folder => `**/${folder}/**`);

  fileWatcher = chokidar.watch(rootPath, {
    ignored,
    persistent: true,
    ignoreInitial: true,
    followSymlinks: false,
    depth: 10,
    awaitWriteFinish: {
      stabilityThreshold: 100,
      pollInterval: 50,
    },
  });

  fileWatcher.on('add', (path) => queueChange('add', path));
  fileWatcher.on('change', (path) => queueChange('change', path));
  fileWatcher.on('unlink', (path) => queueChange('unlink', path));
  fileWatcher.on('addDir', (path) => queueChange('addDir', path));
  fileWatcher.on('unlinkDir', (path) => queueChange('unlinkDir', path));
  fileWatcher.on('error', (error: unknown) => {
    console.error('File watcher error:', error);
    const message = error instanceof Error ? error.message : String(error);
    sendToIDE('ide:watchError', message);
  });
}

// Queue change events with debounce
function queueChange(type: string, filePath: string) {
  if (!currentWatchRoot) return;

  const relativePath = relative(currentWatchRoot, filePath);
  pendingChanges.set(relativePath, { type, path: relativePath });

  if (changeDebounceTimer) {
    clearTimeout(changeDebounceTimer);
  }

  changeDebounceTimer = setTimeout(() => {
    const changes = Array.from(pendingChanges.values());
    pendingChanges.clear();
    sendToIDE('ide:fileChanged', changes);
  }, 150);
}

// Stop watching
function stopWatching() {
  if (fileWatcher) {
    fileWatcher.close();
    fileWatcher = null;
  }
  currentWatchRoot = null;
  if (changeDebounceTimer) {
    clearTimeout(changeDebounceTimer);
    changeDebounceTimer = null;
  }
  pendingChanges.clear();
}

// Register IPC handlers
export function registerIDEHandlers(getSessionStatus: () => Record<string, { active: boolean; workingDir: string | null }>) {
  // Get session status for all models
  ipcMain.handle('ide:getSessionStatus', async () => {
    return getSessionStatus();
  });

  // Read directory contents
  ipcMain.handle('ide:readDirectory', async (_, dirPath: string, rootPath: string) => {
    const safeRoot = assertAllowedRootPath(rootPath, getSessionStatus);
    const safeDir = normalizeAbsolutePath(dirPath);

    if (!isPathSafe(safeDir, safeRoot)) {
      throw new Error('Access denied: Path outside working directory');
    }
    if (!fs.existsSync(safeDir) || !fs.statSync(safeDir).isDirectory()) {
      throw new Error('Directory not found');
    }

    try {
      const entries = fs.readdirSync(safeDir, { withFileTypes: true });
      const result: Array<{
        name: string;
        path: string;
        isDirectory: boolean;
        isSymlink: boolean;
        size?: number;
        modified?: number;
      }> = [];

      for (const entry of entries) {
        // Skip ignored folders
        if (entry.isDirectory() && IGNORED_FOLDERS.includes(entry.name)) {
          continue;
        }
        // Skip hidden files/folders (starting with .)
        if (entry.name.startsWith('.') && entry.name !== '.env') {
          continue;
        }

        const fullPath = join(safeDir, entry.name);
        const relativePath = relative(safeRoot, fullPath);

        try {
          const stats = fs.statSync(fullPath);
          result.push({
            name: entry.name,
            path: relativePath,
            isDirectory: entry.isDirectory(),
            isSymlink: entry.isSymbolicLink(),
            size: stats.size,
            modified: stats.mtimeMs,
          });
        } catch {
          // Skip files we can't stat
        }
      }

      // Sort: directories first, then files, alphabetically
      result.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) {
          return a.isDirectory ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });

      return result;
    } catch (error) {
      throw new Error(`Failed to read directory: ${(error as Error).message}`);
    }
  });

  // Read file contents
  ipcMain.handle('ide:readFile', async (_, filePath: string, rootPath: string) => {
    const safeRoot = assertAllowedRootPath(rootPath, getSessionStatus);
    const safeFilePath = normalizeAbsolutePath(filePath);

    if (!isPathSafe(safeFilePath, safeRoot)) {
      throw new Error('Access denied: Path outside working directory');
    }

    try {
      const stats = fs.statSync(safeFilePath);

      // Check if directory
      if (stats.isDirectory()) {
        return {
          content: null,
          error: 'Path is a directory',
          language: 'text',
          size: 0,
        };
      }

      // Check file size
      if (stats.size > MAX_FILE_SIZE) {
        return {
          content: null,
          error: 'File too large',
          size: stats.size,
          maxSize: MAX_FILE_SIZE,
          language: getLanguage(safeFilePath),
          lineCount: 0,
          modified: stats.mtimeMs,
        };
      }

      const buffer = fs.readFileSync(safeFilePath);

      // Check if binary
      if (isBinaryFile(buffer)) {
        return {
          content: null,
          error: 'Binary file - not previewable',
          size: stats.size,
          language: 'binary',
          lineCount: 0,
          modified: stats.mtimeMs,
        };
      }

      const content = buffer.toString('utf-8');
      const lineCount = content.split('\n').length;

      return {
        content,
        error: null,
        size: stats.size,
        language: getLanguage(safeFilePath),
        lineCount,
        modified: stats.mtimeMs,
      };
    } catch (error) {
      throw new Error(`Failed to read file: ${(error as Error).message}`);
    }
  });

  // Start watching a directory
  ipcMain.handle('ide:watchDirectory', async (_, rootPath: string) => {
    try {
      const safeRoot = assertAllowedRootPath(rootPath, getSessionStatus);
      startWatching(safeRoot);
      return { success: true };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  });

  // Stop watching
  ipcMain.handle('ide:unwatchDirectory', async () => {
    stopWatching();
    return { success: true };
  });

  // Get file stats
  ipcMain.handle('ide:getFileStats', async (_, filePath: string, rootPath: string) => {
    const safeRoot = assertAllowedRootPath(rootPath, getSessionStatus);
    const safeFilePath = normalizeAbsolutePath(filePath);

    if (!isPathSafe(safeFilePath, safeRoot)) {
      throw new Error('Access denied: Path outside working directory');
    }

    try {
      const stats = fs.statSync(safeFilePath);
      return {
        size: stats.size,
        modified: stats.mtimeMs,
        created: stats.birthtimeMs,
        isDirectory: stats.isDirectory(),
        isSymlink: stats.isSymbolicLink(),
      };
    } catch (error) {
      throw new Error(`Failed to get file stats: ${(error as Error).message}`);
    }
  });
}

// Notify IDE window of session status change
export function notifySessionStatusChange(status: Record<string, { active: boolean; workingDir: string | null }>) {
  sendToIDE('ide:sessionStatusChanged', status);
}

// Notify IDE window of working directory change
export function notifyWorkingDirChange(cliType: string, workingDir: string | null) {
  sendToIDE('ide:workingDirChanged', { cliType, workingDir });
}

// Notify IDE window of active CLI change from main window
export function notifyActiveCliChange(cliType: string) {
  sendToIDE('ide:activeCliChanged', cliType);
}

