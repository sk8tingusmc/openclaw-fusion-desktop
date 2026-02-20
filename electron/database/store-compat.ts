import { getDb } from './db';

// Drop-in replacement for electron-store's get/set/delete
// Supports dotted paths like 'sessions.claude.bypassMode'

export class StoreAdapter {
  // Get a value by key path
  get(keyPath: string, defaultValue?: any): any {
    try {
      const db = getDb();

      // Handle dotted paths for sessions
      if (keyPath.startsWith('sessions.')) {
        return this.getSession(keyPath);
      }
      if (keyPath.startsWith('llmState.')) {
        return this.getSetting(keyPath, defaultValue);
      }
      if (keyPath.startsWith('modelStats.')) {
        return this.getModelStat(keyPath);
      }

      // Simple key-value from settings table
      switch (keyPath) {
        case 'sessions': return this.getAllSessions();
        case 'recentDirectories': return this.getRecentDirectories();
        case 'customThemes': return this.getAllCustomThemes();
        case 'windowBounds': return this.getSetting('windowBounds', { width: 1200, height: 800 });
        case 'activeTheme': return this.getSetting('activeTheme', 'dark');
        case 'teamModeSupervisor': return this.getTeamSupervisor();
        case 'teamMode': return this.getSetting('teamMode', false);
        case 'llmState': return this.getLlmState();
        case 'llmTeamConfig': return this.getSetting('llmTeamConfig', null);
        case 'modelStats': return this.getAllModelStats();
        case 'skillSettings': return this.getSetting('skillSettings', null);
        default: return this.getSetting(keyPath, defaultValue);
      }
    } catch (err) {
      console.error(`store.get('${keyPath}') failed:`, err);
      return defaultValue;
    }
  }

  // Set a value by key path
  set(keyPath: string, value: any): void {
    try {
      const db = getDb();

      if (keyPath.startsWith('sessions.')) {
        this.setSession(keyPath, value);
        return;
      }
      if (keyPath.startsWith('modelStats.')) {
        this.setModelStat(keyPath, value);
        return;
      }
      if (keyPath === 'recentDirectories') {
        this.setRecentDirectories(value);
        return;
      }
      if (keyPath === 'customThemes') {
        this.setAllCustomThemes(value);
        return;
      }
      if (keyPath === 'teamModeSupervisor') {
        this.setTeamSupervisor(value);
        return;
      }
      if (keyPath === 'modelStats') {
        this.setAllModelStats(value);
        return;
      }

      // Generic settings table
      this.setSetting(keyPath, value);
    } catch (err) {
      console.error(`store.set('${keyPath}') failed:`, err);
    }
  }

  delete(keyPath: string): void {
    try {
      const db = getDb();
      if (keyPath === 'teamModeSupervisor') {
        db.prepare('UPDATE team_config SET supervisor = NULL WHERE id = 1').run();
        return;
      }
      db.prepare('DELETE FROM settings WHERE key = ?').run(keyPath);
    } catch (err) {
      console.error(`store.delete('${keyPath}') failed:`, err);
    }
  }

  // --- Sessions ---
  private getAllSessions(): Record<string, { bypassMode: boolean; workingDir: string | null; theme?: string }> {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM sessions').all() as any[];
    const result: any = {};
    for (const row of rows) {
      result[row.cli_type] = {
        bypassMode: !!row.bypass_mode,
        workingDir: row.working_dir,
        theme: row.theme || undefined,
      };
    }
    return result;
  }

  private getSession(keyPath: string): any {
    const parts = keyPath.split('.');
    const cliType = parts[1];
    const field = parts[2];

    const db = getDb();
    const row = db.prepare('SELECT * FROM sessions WHERE cli_type = ?').get(cliType) as any;
    if (!row) return field ? undefined : { bypassMode: false, workingDir: null };

    const session = {
      bypassMode: !!row.bypass_mode,
      workingDir: row.working_dir,
      theme: row.theme || undefined,
    };

    if (field) {
      return (session as any)[field];
    }
    return session;
  }

  private setSession(keyPath: string, value: any): void {
    const parts = keyPath.split('.');
    const cliType = parts[1];

    if (parts.length === 2) {
      // Setting entire session object
      const db = getDb();
      db.prepare(
        'INSERT OR REPLACE INTO sessions (cli_type, bypass_mode, working_dir, theme) VALUES (?, ?, ?, ?)'
      ).run(cliType, value.bypassMode ? 1 : 0, value.workingDir || null, value.theme || null);
    } else {
      // Setting individual field - not typically used but handle it
      const field = parts[2];
      const db = getDb();
      // Use prepared statements for each field to prevent SQL injection
      if (field === 'bypassMode') {
        db.prepare('UPDATE sessions SET bypass_mode = ? WHERE cli_type = ?').run(value ? 1 : 0, cliType);
      } else if (field === 'workingDir') {
        db.prepare('UPDATE sessions SET working_dir = ? WHERE cli_type = ?').run(value, cliType);
      } else if (field === 'theme') {
        db.prepare('UPDATE sessions SET theme = ? WHERE cli_type = ?').run(value, cliType);
      } else {
        throw new Error(`Unknown session field: ${field}`);
      }
    }
  }

  // --- Recent Directories ---
  private getRecentDirectories(): string[] {
    const db = getDb();
    const rows = db.prepare('SELECT path FROM recent_directories ORDER BY last_used DESC LIMIT 10').all() as any[];
    return rows.map(r => r.path);
  }

  private setRecentDirectories(dirs: string[]): void {
    const db = getDb();
    const transaction = db.transaction(() => {
      db.prepare('DELETE FROM recent_directories').run();
      const insert = db.prepare('INSERT OR REPLACE INTO recent_directories (path, last_used) VALUES (?, ?)');
      const now = Date.now();
      dirs.forEach((dir, i) => {
        insert.run(dir, now - i); // Maintain order via timestamp
      });
    });
    transaction();
  }

  // --- Custom Themes ---
  private getAllCustomThemes(): Record<string, { background: string; foreground: string; cursor: string }> {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM custom_themes').all() as any[];
    const result: any = {};
    for (const row of rows) {
      result[row.name] = { background: row.background, foreground: row.foreground, cursor: row.cursor_color };
    }
    return result;
  }

  private setAllCustomThemes(themes: Record<string, { background: string; foreground: string; cursor: string }>): void {
    const db = getDb();
    const transaction = db.transaction(() => {
      db.prepare('DELETE FROM custom_themes').run();
      const insert = db.prepare('INSERT INTO custom_themes (name, background, foreground, cursor_color) VALUES (?, ?, ?, ?)');
      for (const [name, theme] of Object.entries(themes)) {
        insert.run(name, theme.background, theme.foreground, theme.cursor);
      }
    });
    transaction();
  }

  // --- Team Mode ---
  private getTeamSupervisor(): string | null {
    const db = getDb();
    const row = db.prepare('SELECT supervisor FROM team_config WHERE id = 1').get() as any;
    return row?.supervisor || null;
  }

  private setTeamSupervisor(value: string | null): void {
    const db = getDb();
    db.prepare('UPDATE team_config SET supervisor = ? WHERE id = 1').run(value);
  }

  // --- Model Stats ---
  private getAllModelStats(): Record<string, any> {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM model_stats').all() as any[];
    const result: any = {};
    for (const row of rows) {
      result[row.model_name] = {
        totalSessions: row.total_sessions,
        totalTokensUsed: row.tokens_used,
        avgSessionLength: row.avg_length,
        lastUsed: row.last_used,
      };
    }
    return result;
  }

  private getModelStat(keyPath: string): any {
    const parts = keyPath.split('.');
    const modelName = parts[1];
    const db = getDb();
    const row = db.prepare('SELECT * FROM model_stats WHERE model_name = ?').get(modelName) as any;
    if (!row) return undefined;
    return {
      totalSessions: row.total_sessions,
      totalTokensUsed: row.tokens_used,
      avgSessionLength: row.avg_length,
      lastUsed: row.last_used,
    };
  }

  private setModelStat(keyPath: string, value: any): void {
    const parts = keyPath.split('.');
    const modelName = parts[1];
    const db = getDb();
    db.prepare(
      'INSERT OR REPLACE INTO model_stats (model_name, total_sessions, tokens_used, avg_length, last_used) VALUES (?, ?, ?, ?, ?)'
    ).run(modelName, value.totalSessions || 0, value.totalTokensUsed || 0, value.avgSessionLength || 0, value.lastUsed || null);
  }

  private setAllModelStats(stats: Record<string, any>): void {
    const db = getDb();
    const transaction = db.transaction(() => {
      const insert = db.prepare(
        'INSERT OR REPLACE INTO model_stats (model_name, total_sessions, tokens_used, avg_length, last_used) VALUES (?, ?, ?, ?, ?)'
      );
      for (const [name, stat] of Object.entries(stats)) {
        insert.run(name, stat.totalSessions || 0, stat.totalTokensUsed || 0, stat.avgSessionLength || 0, stat.lastUsed || null);
      }
    });
    transaction();
  }

  // --- LLM State ---
  private getLlmState(): any {
    return {
      selectedModel: this.getSetting('llmState.selectedModel', null),
      gpuInfo: this.getSetting('llmState.gpuInfo', null),
      installedModels: this.getSetting('llmState.installedModels', []),
    };
  }

  // --- Generic Settings ---
  private getSetting(key: string, defaultValue?: any): any {
    const db = getDb();
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as any;
    if (!row) return defaultValue;
    try {
      return JSON.parse(row.value);
    } catch {
      return row.value;
    }
  }

  private setSetting(key: string, value: any): void {
    const db = getDb();
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, serialized);
  }

  // --- Chat Sessions (multi-session) ---
  getChatSessions(): ChatSessionInfo[] {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM chat_sessions ORDER BY position ASC').all() as any[];
    return rows.map((r: any) => ({
      id: r.id,
      cliType: r.cli_type,
      name: r.name,
      bypassMode: !!r.bypass_mode,
      workingDir: r.working_dir,
      theme: r.theme || null,
      createdAt: r.created_at,
      position: r.position,
      role: r.role || 'general',
      resumeSessionId: r.resume_session_id || null,
      jsonlPath: r.jsonl_path || null,
      modelName: r.model_name || null,
    }));
  }

  getChatSession(id: string): ChatSessionInfo | null {
    const db = getDb();
    const r = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id) as any;
    if (!r) return null;
    return {
      id: r.id,
      cliType: r.cli_type,
      name: r.name,
      bypassMode: !!r.bypass_mode,
      workingDir: r.working_dir,
      theme: r.theme || null,
      createdAt: r.created_at,
      position: r.position,
      role: r.role || 'general',
      resumeSessionId: r.resume_session_id || null,
      jsonlPath: r.jsonl_path || null,
      modelName: r.model_name || null,
    };
  }

  createChatSession(input: CreateChatSessionInput & { resumeSessionId?: string | null; jsonlPath?: string | null }): ChatSessionInfo {
    const db = getDb();

    // Duplicate guard: if resume_session_id already exists, return the existing row
    if (input.resumeSessionId) {
      const existing = db.prepare('SELECT * FROM chat_sessions WHERE resume_session_id = ?').get(input.resumeSessionId) as any;
      if (existing) {
        // Update jsonl_path if we now have it and it wasn't stored before
        if (input.jsonlPath && !existing.jsonl_path) {
          db.prepare('UPDATE chat_sessions SET jsonl_path = ? WHERE id = ?').run(input.jsonlPath, existing.id);
        }
        return {
          id: existing.id, cliType: existing.cli_type, name: existing.name,
          bypassMode: !!existing.bypass_mode, workingDir: existing.working_dir,
          theme: existing.theme || null, createdAt: existing.created_at,
          position: existing.position, role: existing.role || 'general',
          resumeSessionId: existing.resume_session_id || null,
          jsonlPath: input.jsonlPath || existing.jsonl_path || null,
          modelName: existing.model_name || null,
        };
      }
    }

    const id = 'session-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const maxPos = (db.prepare('SELECT MAX(position) as maxPos FROM chat_sessions').get() as any)?.maxPos ?? -1;
    const position = maxPos + 1;
    const createdAt = Math.floor(Date.now() / 1000);
    db.prepare(
      'INSERT INTO chat_sessions (id, cli_type, name, bypass_mode, working_dir, theme, created_at, position, role, resume_session_id, jsonl_path, model_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, input.cliType || 'claude', input.name, input.bypassMode ? 1 : 0, input.workingDir || null, input.theme || null, createdAt, position, input.role || 'general', input.resumeSessionId || null, input.jsonlPath || null, (input as any).modelName || null);
    return { id, cliType: input.cliType || 'claude', name: input.name, bypassMode: input.bypassMode || false, workingDir: input.workingDir || null, theme: input.theme || null, createdAt, position, role: input.role || 'general', resumeSessionId: input.resumeSessionId || null, jsonlPath: input.jsonlPath || null, modelName: (input as any).modelName || null };
  }

  updateChatSession(id: string, updates: Partial<ChatSessionInfo> & { resumeSessionId?: string | null }): void {
    const db = getDb();
    const fields: string[] = [];
    const values: any[] = [];
    if (updates.name !== undefined) { fields.push('name = ?'); values.push(updates.name); }
    if (updates.bypassMode !== undefined) { fields.push('bypass_mode = ?'); values.push(updates.bypassMode ? 1 : 0); }
    if (updates.workingDir !== undefined) { fields.push('working_dir = ?'); values.push(updates.workingDir); }
    if (updates.theme !== undefined) { fields.push('theme = ?'); values.push(updates.theme); }
    if (updates.position !== undefined) { fields.push('position = ?'); values.push(updates.position); }
    if (updates.role !== undefined) { fields.push('role = ?'); values.push(updates.role); }
    if (updates.resumeSessionId !== undefined) { fields.push('resume_session_id = ?'); values.push(updates.resumeSessionId); }
    if ((updates as any).jsonlPath !== undefined) { fields.push('jsonl_path = ?'); values.push((updates as any).jsonlPath); }
    if ((updates as any).modelName !== undefined) { fields.push('model_name = ?'); values.push((updates as any).modelName); }
    if (fields.length === 0) return;
    values.push(id);
    db.prepare(`UPDATE chat_sessions SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  }

  deleteChatSession(id: string): void {
    const db = getDb();
    db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(id);
  }

  reorderChatSessions(ids: string[]): void {
    const db = getDb();
    const update = db.prepare('UPDATE chat_sessions SET position = ? WHERE id = ?');
    const transaction = db.transaction(() => {
      ids.forEach((id, index) => update.run(index, id));
    });
    transaction();
  }

  // --- CLI Installations ---
  getCLIInstallations(): CLIInstallationInfo[] {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM cli_installations').all() as any[];
    return rows.map((r: any) => ({
      cliType: r.cli_type,
      version: r.version,
      installPath: r.install_path,
      installedAt: r.installed_at,
      lastUpdated: r.last_updated,
    }));
  }

  upsertCLIInstallation(cliType: string, version: string, installPath: string): void {
    const db = getDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      'INSERT OR REPLACE INTO cli_installations (cli_type, version, install_path, installed_at, last_updated) VALUES (?, ?, ?, COALESCE((SELECT installed_at FROM cli_installations WHERE cli_type = ?), ?), ?)'
    ).run(cliType, version, installPath, cliType, now, now);
  }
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
  jsonlPath: string | null;
  modelName: string | null;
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

// Singleton instance
export const store = new StoreAdapter();
