export type PlatformType = 'windows' | 'wsl' | 'linux' | 'macos';

export function detectPlatform(): PlatformType {
  if (process.platform === 'linux' && process.env.WSL_DISTRO_NAME) {
    return 'wsl';
  }
  if (process.platform === 'linux') {
    return 'linux';
  }
  if (process.platform === 'win32') {
    return 'windows';
  }
  if (process.platform === 'darwin') {
    return 'macos';
  }
  // Fallback - best guess based on platform
  return 'linux';
}

let cachedHostShell: string | null = null;

export function detectHostShell(): string {
  if (cachedHostShell) return cachedHostShell;

  let result: string;
  // electron.exe is always win32, but when launched from WSL the --wsl-distro arg is present
  const wslDistroArg = process.argv.find(a => a.startsWith('--wsl-distro='));
  if (process.platform === 'win32' && wslDistroArg) {
    const distro = wslDistroArg.split('=')[1] || 'Unknown';
    result = `WSL ${distro}`;
  } else if (process.platform === 'win32') {
    result = process.env.PSModulePath ? 'PowerShell' : 'CMD';
  } else if (process.platform === 'darwin') {
    result = 'macOS';
  } else if (process.platform === 'linux') {
    if (process.env.WSL_DISTRO_NAME) {
      result = `WSL ${process.env.WSL_DISTRO_NAME}`;
    } else {
      try {
        const osRelease = require('fs').readFileSync('/etc/os-release', 'utf8');
        const match = osRelease.match(/PRETTY_NAME="?([^"\n]+)"?/);
        result = match ? match[1] : 'Linux';
      } catch {
        result = 'Linux';
      }
    }
  } else {
    result = process.platform;
  }

  cachedHostShell = result;
  return result;
}

export interface CLIBuildConfig {
  shell: string;
  args: string[];
}

// Known CLI binaries and their detection names
export const KNOWN_CLI_BINARIES: Record<string, string> = {
  claude: 'claude',
  gemini: 'gemini',
  codex: 'codex',
  copilot: 'copilot',
  qwen: 'qwen',
  llm: 'ollama',
  openclaw: 'openclaw',
  nanoclaw: 'nanoclaw',
};

// Known Windows install paths to check when 'where' fails
export const KNOWN_WINDOWS_PATHS: Record<string, string[]> = {
  ollama: [
    '%LOCALAPPDATA%\\Programs\\Ollama\\ollama.exe',
  ],
};

// Build a platform-appropriate command to detect if a binary exists
export function buildDetectionCommand(binary: string, platform: PlatformType): string {
  const nvmSource = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh";';
  switch (platform) {
    case 'windows':
      return `where ${binary}`;
    case 'wsl':
      return `bash -lic "command -v ${binary}"`;
    case 'linux':
      return `/bin/bash -lc '${nvmSource} command -v ${binary}'`;
    case 'macos':
      return `/bin/zsh -lc '${nvmSource} command -v ${binary}'`;
  }
}

// Install/update/uninstall commands per CLI type
export const KNOWN_CLI_INSTALL: Record<string, { install: string; postInstall?: string; update: string; uninstall: string }> = {
  claude: { install: 'npm install -g @anthropic-ai/claude-code', postInstall: 'claude install', update: 'claude update', uninstall: 'npm uninstall -g @anthropic-ai/claude-code' },
  gemini: { install: 'npm install -g @google/gemini-cli', update: 'npm update -g @google/gemini-cli', uninstall: 'npm uninstall -g @google/gemini-cli' },
  codex: { install: 'npm install -g @openai/codex', update: 'npm install -g @openai/codex', uninstall: 'npm uninstall -g @openai/codex' },
  copilot: { install: 'npm install -g @github/copilot', update: 'npm update -g @github/copilot', uninstall: 'npm uninstall -g @github/copilot' },
  qwen: { install: 'npm install -g @qwen-code/qwen-code', update: 'npm update -g @qwen-code/qwen-code', uninstall: 'npm uninstall -g @qwen-code/qwen-code' },
  llm: { install: 'winget install Ollama.Ollama', update: 'winget upgrade Ollama.Ollama', uninstall: 'winget uninstall Ollama.Ollama' },
  openclaw: { install: 'npm install -g openclaw@latest', update: 'npm install -g openclaw@latest', uninstall: 'npm uninstall -g openclaw' },
  nanoclaw: { install: 'npm --prefix "%USERPROFILE%\\dev\\nanoclaw" install', update: 'npm --prefix "%USERPROFILE%\\dev\\nanoclaw" update', uninstall: 'rmdir /s /q "%USERPROFILE%\\dev\\nanoclaw"' },
};

const MACOS_CLI_INSTALL: Record<string, { install: string; postInstall?: string; update: string; uninstall: string }> = {
  claude: { install: 'brew install --cask claude-code', update: 'brew upgrade --cask claude-code', uninstall: 'brew uninstall --cask claude-code' },
  gemini: { install: 'brew install gemini-cli', update: 'brew upgrade gemini-cli', uninstall: 'brew uninstall gemini-cli' },
  codex: { install: 'brew install --cask codex', update: 'brew upgrade --cask codex', uninstall: 'brew uninstall --cask codex' },
  copilot: { install: 'brew install --cask copilot-cli', update: 'brew upgrade --cask copilot-cli', uninstall: 'brew uninstall --cask copilot-cli' },
  qwen: { install: 'brew install qwen-code', update: 'brew upgrade qwen-code', uninstall: 'brew uninstall qwen-code' },
  llm: { install: 'brew install ollama', update: 'brew upgrade ollama', uninstall: 'brew uninstall ollama' },
  openclaw: { install: 'npm install -g openclaw@latest', update: 'npm install -g openclaw@latest', uninstall: 'npm uninstall -g openclaw' },
  nanoclaw: {
    install: '[ -d "$HOME/dev/nanoclaw/.git" ] || git clone https://github.com/qwibitai/nanoclaw.git "$HOME/dev/nanoclaw"; npm --prefix "$HOME/dev/nanoclaw" install',
    update: 'npm --prefix "$HOME/dev/nanoclaw" update',
    uninstall: 'rm -rf "$HOME/dev/nanoclaw"',
  },
};

function getLocalRepoRunCommand(cliType: 'openclaw' | 'nanoclaw', platform: PlatformType): string {
  if (cliType === 'openclaw') {
    return platform === 'windows'
      ? 'npm --prefix "$env:USERPROFILE\\dev\\openclaw" run openclaw'
      : 'npm --prefix "$HOME/dev/openclaw" run openclaw';
  }
  return platform === 'windows'
    ? 'npm --prefix "$env:USERPROFILE\\dev\\nanoclaw" run dev'
    : 'npm --prefix "$HOME/dev/nanoclaw" run dev';
}

export function getCLIInstallInfo(
  cliType: string,
  platform: PlatformType
): { install: string; postInstall?: string; update: string; uninstall: string } | undefined {
  const base = KNOWN_CLI_INSTALL[cliType];
  if (!base && !MACOS_CLI_INSTALL[cliType]) return undefined;

  if (platform === 'macos') {
    return MACOS_CLI_INSTALL[cliType] || base;
  }

  if (cliType === 'nanoclaw') {
    if (platform === 'windows') {
      return {
        install: 'if not exist "%USERPROFILE%\\dev\\nanoclaw\\.git" git clone https://github.com/qwibitai/nanoclaw.git "%USERPROFILE%\\dev\\nanoclaw" && npm --prefix "%USERPROFILE%\\dev\\nanoclaw" install',
        update: 'npm --prefix "%USERPROFILE%\\dev\\nanoclaw" update',
        uninstall: 'rmdir /s /q "%USERPROFILE%\\dev\\nanoclaw"',
      };
    }
    return {
      install: '[ -d "$HOME/dev/nanoclaw/.git" ] || git clone https://github.com/qwibitai/nanoclaw.git "$HOME/dev/nanoclaw"; npm --prefix "$HOME/dev/nanoclaw" install',
      update: 'npm --prefix "$HOME/dev/nanoclaw" update',
      uninstall: 'rm -rf "$HOME/dev/nanoclaw"',
    };
  }

  if (cliType === 'llm') {
    if (platform === 'linux') {
      return {
        install: 'curl -fsSL https://ollama.com/install.sh -o /tmp/ollama-install.sh && pkexec bash /tmp/ollama-install.sh && rm -f /tmp/ollama-install.sh',
        update: 'curl -fsSL https://ollama.com/install.sh -o /tmp/ollama-install.sh && pkexec bash /tmp/ollama-install.sh && rm -f /tmp/ollama-install.sh',
        uninstall: 'pkexec rm -f /usr/local/bin/ollama',
      };
    }
    if (platform === 'wsl') {
      return {
        install: 'curl -fsSL https://ollama.com/install.sh | sh',
        update: 'curl -fsSL https://ollama.com/install.sh | sh',
        uninstall: 'rm -f /usr/local/bin/ollama',
      };
    }
  }

  return base;
}

// CLI commands per CLI type
const CLI_COMMANDS: Record<string, { cmd: string; bypass: string }> = {
  claude: { cmd: 'claude', bypass: 'claude --dangerously-skip-permissions' },
  gemini: { cmd: 'gemini', bypass: 'gemini --yolo' },
  codex: { cmd: 'codex', bypass: 'codex --dangerously-bypass-approvals-and-sandbox' },
  copilot: { cmd: 'copilot --banner', bypass: 'copilot --banner --allow-all-tools' },
  qwen: { cmd: 'qwen', bypass: 'qwen --yolo' },
  llm: { cmd: 'ollama run', bypass: 'ollama run' },
  openclaw: { cmd: 'openclaw', bypass: 'openclaw' },
  nanoclaw: { cmd: 'nanoclaw', bypass: 'nanoclaw' },
};

const SAFE_MODEL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/;

export function buildCLIConfig(cliType: string, platform: PlatformType, bypass: boolean = false, modelName?: string): CLIBuildConfig {
  if (cliType === 'openclaw' || cliType === 'nanoclaw') {
    return wrapForPlatform(getLocalRepoRunCommand(cliType, platform), platform);
  }

  const cliConf = CLI_COMMANDS[cliType];
  if (!cliConf) {
    // Custom CLI - use cliType as command directly
    const cmd = bypass ? cliType : cliType;
    return wrapForPlatform(cmd, platform);
  }

  let cmd = bypass ? cliConf.bypass : cliConf.cmd;

  // For LLM, append selected model (validated)
  if (cliType === 'llm' && modelName) {
    const trimmed = modelName.trim();
    if (!SAFE_MODEL_NAME.test(trimmed) || trimmed.length > 128) {
      throw new Error(`Invalid model name: "${trimmed}"`);
    }
    cmd = `${cmd} ${trimmed}`;
  }

  // For Claude, append --model flag (used for new sessions without history)
  if (cliType === 'claude' && modelName) {
    const trimmed = modelName.trim();
    if (!SAFE_MODEL_NAME.test(trimmed) || trimmed.length > 64) {
      throw new Error(`Invalid Claude model name: "${trimmed}"`);
    }
    cmd = `${cmd} --model ${trimmed}`;
  }

  return wrapForPlatform(cmd, platform);
}

export function wrapForPlatform(command: string, platform: PlatformType): CLIBuildConfig {
  const nvmSource = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh";';
  switch (platform) {
    case 'windows':
      return { shell: 'powershell.exe', args: ['-NoLogo', '-Command', command] };
    case 'wsl':
      return { shell: 'bash', args: ['-lic', command] };
    case 'linux':
      return { shell: '/bin/bash', args: ['-lc', `${nvmSource} ${command}`] };
    case 'macos':
      return { shell: '/bin/zsh', args: ['-lc', `${nvmSource} ${command}`] };
  }
}
