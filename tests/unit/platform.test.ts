import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectPlatform, buildCLIConfig } from '../../electron/platform';

const NVM_SOURCE = '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh";';

function expectWindowsCommand(cliType: string, command: string) {
  const config = buildCLIConfig(cliType, 'windows', false);
  expect(config.shell).toBe('powershell.exe');
  expect(config.args).toEqual(['-NoLogo', '-Command', command]);
}

function expectLinuxCommand(cliType: string, command: string) {
  const config = buildCLIConfig(cliType, 'linux', false);
  expect(config.shell).toBe('/bin/bash');
  expect(config.args[0]).toBe('-lc');
  expect(config.args[1]).toBe(`${NVM_SOURCE} ${command}`);
}

function expectWslCommand(cliType: string, command: string) {
  const config = buildCLIConfig(cliType, 'wsl', false);
  expect(config.shell).toBe('bash');
  expect(config.args).toEqual(['-lic', command]);
}

function expectMacCommand(cliType: string, command: string) {
  const config = buildCLIConfig(cliType, 'macos', false);
  expect(config.shell).toBe('/bin/zsh');
  expect(config.args[0]).toBe('-lc');
  expect(config.args[1]).toBe(`${NVM_SOURCE} ${command}`);
}

describe('detectPlatform', () => {
  let originalPlatform: string;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    originalPlatform = process.platform;
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      writable: true,
      configurable: true,
    });
    process.env = { ...originalEnv };
  });

  it('returns wsl for linux platform with WSL_DISTRO_NAME', () => {
    Object.defineProperty(process, 'platform', {
      value: 'linux',
      writable: true,
      configurable: true,
    });
    process.env.WSL_DISTRO_NAME = 'Ubuntu';
    expect(detectPlatform()).toBe('wsl');
  });

  it('returns linux for linux platform without WSL_DISTRO_NAME', () => {
    Object.defineProperty(process, 'platform', {
      value: 'linux',
      writable: true,
      configurable: true,
    });
    delete process.env.WSL_DISTRO_NAME;
    expect(detectPlatform()).toBe('linux');
  });

  it('returns windows for win32 platform', () => {
    Object.defineProperty(process, 'platform', {
      value: 'win32',
      writable: true,
      configurable: true,
    });
    expect(detectPlatform()).toBe('windows');
  });

  it('returns macos for darwin platform', () => {
    Object.defineProperty(process, 'platform', {
      value: 'darwin',
      writable: true,
      configurable: true,
    });
    expect(detectPlatform()).toBe('macos');
  });
});

describe('buildCLIConfig', () => {
  describe('standard CLIs', () => {
    it('builds wrapped commands for Claude across platforms', () => {
      expectLinuxCommand('claude', 'claude');
      expectWslCommand('claude', 'claude');
      expectWindowsCommand('claude', 'claude');
      expectMacCommand('claude', 'claude');
    });

    it('applies bypass flags for supported CLIs', () => {
      const winClaudeBypass = buildCLIConfig('claude', 'windows', true);
      expect(winClaudeBypass.args).toEqual(['-NoLogo', '-Command', 'claude --dangerously-skip-permissions']);

      const linuxGeminiBypass = buildCLIConfig('gemini', 'linux', true);
      expect(linuxGeminiBypass.args[1]).toContain('gemini --yolo');

      const linuxCodexBypass = buildCLIConfig('codex', 'linux', true);
      expect(linuxCodexBypass.args[1]).toContain('codex --dangerously-bypass-approvals-and-sandbox');
    });

    it('appends model name for llm safely', () => {
      const config = buildCLIConfig('llm', 'windows', false, 'llama3');
      expect(config.args).toEqual(['-NoLogo', '-Command', 'ollama run llama3']);
    });

    it('appends model name for claude safely', () => {
      const config = buildCLIConfig('claude', 'linux', false, 'sonnet');
      expect(config.args[1]).toContain('claude --model sonnet');
    });

    it('throws on invalid model names', () => {
      expect(() => buildCLIConfig('llm', 'linux', false, 'bad name with spaces')).toThrowError(/Invalid model name/);
      expect(() => buildCLIConfig('claude', 'linux', false, 'bad;model')).toThrowError(/Invalid Claude model name/);
    });
  });

  describe('local repo CLIs', () => {
    it('builds openclaw from local repo command', () => {
      const linux = buildCLIConfig('openclaw', 'linux', false);
      expect(linux.shell).toBe('/bin/bash');
      expect(linux.args[1]).toContain('npm --prefix "$HOME/dev/openclaw" run openclaw');

      const windows = buildCLIConfig('openclaw', 'windows', false);
      expect(windows.args).toEqual(['-NoLogo', '-Command', 'npm --prefix "$env:USERPROFILE\\dev\\openclaw" run openclaw']);
    });

    it('builds nanoclaw from local repo command', () => {
      const wsl = buildCLIConfig('nanoclaw', 'wsl', false);
      expect(wsl.args).toEqual(['-lic', 'npm --prefix "$HOME/dev/nanoclaw" run dev']);

      const windows = buildCLIConfig('nanoclaw', 'windows', false);
      expect(windows.args).toEqual(['-NoLogo', '-Command', 'npm --prefix "$env:USERPROFILE\\dev\\nanoclaw" run dev']);
    });
  });

  describe('custom CLI fallback', () => {
    it('uses raw command for unknown CLI types', () => {
      const linux = buildCLIConfig('custom-tool', 'linux', false);
      expect(linux.shell).toBe('/bin/bash');
      expect(linux.args[1]).toContain('custom-tool');

      const windows = buildCLIConfig('custom-tool', 'windows', true);
      expect(windows.args).toEqual(['-NoLogo', '-Command', 'custom-tool']);
    });
  });
});
