// Global type definitions - SINGLE SOURCE OF TRUTH
// CLIType is now a string to support dynamic/custom CLIs

import type { ShellAPI, StoreAPI, IDEAPI, OllamaAPI, AppAPI, ChatAPI, ClaudeUsageAPI, CodexUsageAPI, GeminiUsageAPI } from '../electron/preload';

// Builtin CLI types for type safety where needed
export const BUILTIN_CLI_TYPES = ['claude', 'gemini', 'codex', 'copilot', 'qwen', 'llm', 'openclaw', 'nanoclaw'] as const;
export type BuiltinCLIType = typeof BUILTIN_CLI_TYPES[number];

declare global {
  type CLIType = string;

  interface Window {
    shell: ShellAPI;
    store: StoreAPI;
    ide: IDEAPI;
    localLLM: OllamaAPI;
    app: AppAPI;
    chat: ChatAPI;
    claudeUsage: ClaudeUsageAPI;
    codexUsage: CodexUsageAPI;
    geminiUsage: GeminiUsageAPI;
  }
}

// Also export as a module for compatibility
export type { CLIType };
