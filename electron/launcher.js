/**
 * Launcher wrapper for Electron on Windows
 * Catches Ctrl+C (SIGINT) and cleans up Team Mode files before exit
 * On Windows, Electron doesn't receive SIGINT, so we handle cleanup here
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Instruction file mapping for each CLI
const CLI_INSTRUCTION_FILES = {
  claude: 'CLAUDE.md',
  gemini: 'GEMINI.md',
  codex: 'AGENTS.md',
  copilot: '.github/copilot-instructions.md',
  qwen: 'QWEN.md',
  llm: null,
};

const TEAM_MODE_MARKER = '# CLI Team Collaboration Mode';

// Get electron-store config path
function getStorePath() {
  const appNames = ['claw-fusion-desktop', 'ai-cli-switcher'];
  const candidates = appNames.map((appName) => {
    if (process.platform === 'win32') {
      return path.join(os.homedir(), 'AppData', 'Roaming', appName, 'config.json');
    } else if (process.platform === 'darwin') {
      return path.join(os.homedir(), 'Library', 'Application Support', appName, 'config.json');
    }
    return path.join(os.homedir(), '.config', appName, 'config.json');
  });
  const existing = candidates.find((candidate) => fs.existsSync(candidate));
  return existing || candidates[0];
}

// Check if file has Team Mode instructions
function hasTeamModeInstructions(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const content = fs.readFileSync(filePath, 'utf-8');
    return content.includes(TEAM_MODE_MARKER);
  } catch {
    return false;
  }
}

const TEAM_MODE_END_MARKER = '<!-- END TEAM MODE -->';
const TEAM_MODE_SEPARATOR = '\n\n---\n\n';

// Remove Team Mode from a file (handles both prepended and legacy appended format)
function removeTeamModeFromFile(filePath) {
  if (!fs.existsSync(filePath)) return false;

  const content = fs.readFileSync(filePath, 'utf-8');
  if (!content.includes(TEAM_MODE_MARKER)) return false;

  // Prepended format: team mode at top, END marker followed by separator, then original content
  const endMarkerIndex = content.indexOf(TEAM_MODE_END_MARKER);
  if (endMarkerIndex >= 0) {
    let afterTeamMode = content.substring(endMarkerIndex + TEAM_MODE_END_MARKER.length);
    if (afterTeamMode.startsWith(TEAM_MODE_SEPARATOR)) {
      afterTeamMode = afterTeamMode.substring(TEAM_MODE_SEPARATOR.length);
    }
    afterTeamMode = afterTeamMode.trimStart();

    if (afterTeamMode.length > 0) {
      fs.writeFileSync(filePath, afterTeamMode, 'utf-8');
      console.log(`[Launcher] Removed Team Mode section from ${filePath}`);
    } else {
      fs.unlinkSync(filePath);
      console.log(`[Launcher] Deleted ${filePath} (was only Team Mode content)`);
    }
    return true;
  }

  // Legacy appended format
  const separatorIndex = content.lastIndexOf('---\n\n' + TEAM_MODE_MARKER);
  if (separatorIndex > 0) {
    const beforeTeamMode = content.substring(0, separatorIndex).trimEnd();
    fs.writeFileSync(filePath, beforeTeamMode, 'utf-8');
    console.log(`[Launcher] Removed Team Mode section from ${filePath}`);
    return true;
  }

  return false;
}

// Clean up Team Mode files
function cleanupTeamModeFiles() {
  console.log('[Launcher] Cleaning up Team Mode files...');

  try {
    const storePath = getStorePath();
    if (!fs.existsSync(storePath)) {
      console.log('[Launcher] No store file found, skipping cleanup');
      return;
    }

    const storeData = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    const sessions = storeData.sessions || {};
    const recentDirs = storeData.recentDirectories || [];

    // Collect all working directories
    const workingDirs = new Set();
    for (const session of Object.values(sessions)) {
      if (session && session.workingDir) {
        workingDirs.add(session.workingDir);
      }
    }
    for (const dir of recentDirs) {
      workingDirs.add(dir);
    }

    // Clean up Team Mode from all instruction files
    for (const dir of workingDirs) {
      for (const [cliType, instructionFile] of Object.entries(CLI_INSTRUCTION_FILES)) {
        if (!instructionFile) continue;

        const filePath = path.join(dir, instructionFile);
        try {
          if (hasTeamModeInstructions(filePath)) {
            removeTeamModeFromFile(filePath);
          }
        } catch (err) {
          console.error(`[Launcher] Failed to clean up ${filePath}:`, err.message);
        }
      }
    }

    // NOTE: Do NOT clear teamModeSupervisor - it persists across restarts.
    // Team mode content is re-injected on next startup.

    console.log('[Launcher] Team Mode cleanup complete');
  } catch (err) {
    console.error('[Launcher] Cleanup error:', err.message);
  }
}

// When launched from WSL, resolve the WSL VM's IP and isolate Electron's user data
const electronArgs = ['.'];
if (process.platform === 'linux' && process.env.WSL_DISTRO_NAME) {
  try {
    const { execSync } = require('child_process');
    const wslIp = execSync('hostname -I', { encoding: 'utf-8' }).trim().split(' ')[0];
    if (wslIp) {
      const viteUrl = `http://${wslIp}:5173`;
      electronArgs.push(`--vite-dev-url=${viteUrl}`);
      electronArgs.push(`--wsl-distro=${process.env.WSL_DISTRO_NAME}`);

      // Use a separate user-data-dir so WSL launches never touch the PowerShell cache
      const appData = execSync('cmd.exe /c echo %APPDATA%', { encoding: 'utf-8' }).trim();
      if (appData) {
        electronArgs.push(`--user-data-dir=${appData}\\claw-fusion-desktop-wsl`);
      }

      console.log(`[Launcher] WSL detected — will use ${viteUrl}`);
    }
  } catch (err) {
    console.warn('[Launcher] Could not resolve WSL IP, falling back to localhost');
  }
}

// Spawn Electron as child process
const electronPath = require('electron');
const child = spawn(electronPath, electronArgs, {
  stdio: 'inherit',
  cwd: path.join(__dirname, '..'),
});

// Track if we're already quitting
let isQuitting = false;

// Handle Ctrl+C - clean up Team Mode files then kill Electron
process.on('SIGINT', () => {
  if (isQuitting) return;
  isQuitting = true;
  console.log('\n[Launcher] Ctrl+C received - cleaning up and shutting down...');

  // Do cleanup directly in launcher since Electron won't receive SIGINT on Windows
  cleanupTeamModeFiles();

  // Kill Electron
  if (child && !child.killed) {
    child.kill();
  }

  // Exit after short delay
  setTimeout(() => process.exit(0), 500);
});

// Handle SIGTERM
process.on('SIGTERM', () => {
  if (isQuitting) return;
  isQuitting = true;
  console.log('\n[Launcher] SIGTERM received - cleaning up and shutting down...');

  cleanupTeamModeFiles();

  if (child && !child.killed) {
    child.kill();
  }

  setTimeout(() => process.exit(0), 500);
});

// Exit when child exits
child.on('exit', (code) => {
  process.exit(code || 0);
});

child.on('error', (err) => {
  console.error('[Launcher] Failed to start Electron:', err);
  process.exit(1);
});
