#!/usr/bin/env node
/**
 * Query the user's selected local LLM model
 * Reads the selected model from electron-store config
 * Usage: node query-local-llm.js "your prompt here"
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Get electron-store config path
function getStorePath() {
  const appNames = ['claw-fusion-desktop', 'ai-cli-switcher'];

  // Check for WSL (Windows Subsystem for Linux)
  const isWSL = fs.existsSync('/mnt/c/Users');
  if (isWSL) {
    // Try to find Windows user directory
    const windowsUser = process.env.USER || os.userInfo().username;
    for (const appName of appNames) {
      const wslPath = `/mnt/c/Users/${windowsUser}/AppData/Roaming/${appName}/config.json`;
      if (fs.existsSync(wslPath)) {
        return wslPath;
      }
    }
    // Fallback: try to detect the Windows username from /mnt/c/Users
    try {
      const userDirs = fs.readdirSync('/mnt/c/Users').filter(d =>
        !['Public', 'Default', 'Default User', 'All Users'].includes(d) &&
        !d.startsWith('.')
      );
      for (const user of userDirs) {
        for (const appName of appNames) {
          const testPath = `/mnt/c/Users/${user}/AppData/Roaming/${appName}/config.json`;
          if (fs.existsSync(testPath)) {
            return testPath;
          }
        }
      }
    } catch {}
  }

  const candidates = appNames.map((appName) => {
    if (process.platform === 'win32') {
      return path.join(os.homedir(), 'AppData', 'Roaming', appName, 'config.json');
    } else if (process.platform === 'darwin') {
      return path.join(os.homedir(), 'Library', 'Application Support', appName, 'config.json');
    }
    return path.join(os.homedir(), '.config', appName, 'config.json');
  });
  const existing = candidates.find((candidate) => fs.existsSync(candidate));
  if (existing) {
    return existing;
  }
  return candidates[0];
}

// Get selected model from config
function getSelectedModel() {
  try {
    const storePath = getStorePath();
    if (!fs.existsSync(storePath)) {
      return 'llama3'; // fallback
    }
    const config = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    return config.llmState?.selectedModel || 'llama3';
  } catch (err) {
    console.error('Error reading config:', err.message);
    return 'llama3';
  }
}

// Main
const prompt = process.argv.slice(2).join(' ');
if (!prompt) {
  console.error('Usage: node query-local-llm.js "your prompt here"');
  process.exit(1);
}

const model = getSelectedModel();
console.log(`[Local LLM] Using model: ${model}`);
console.log(`[Local LLM] Query: ${prompt.substring(0, 100)}...`);
console.log('---');

try {
  // Run ollama with the selected model
  const result = execSync(`ollama run ${model} "${prompt.replace(/"/g, '\\"')}"`, {
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 120000, // 2 minute timeout
  });
  console.log(result);
} catch (err) {
  console.error('[Local LLM] Error:', err.message);
  process.exit(1);
}
