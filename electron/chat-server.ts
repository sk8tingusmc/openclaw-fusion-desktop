/**
 * Chat Web UI Server
 *
 * Serves a browser-based chat interface on a local HTTP port.
 * Architecture mirrors openclaw-local: Node HTTP server + polling REST API.
 *
 * Routes:
 *   GET /                      → chat HTML page
 *   GET /api/history           → conversation_logs for session
 *   GET /api/sessions          → all chat sessions from DB
 *   GET /api/resume            → get/create invisible PTY for session → { ptySessionId }
 *   POST /api/leave            → kill invisible PTY on session leave
 *   POST /api/send             → write to PTY
 */

import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { parse as parseUrl } from 'url';
import { getDb } from './database/db';

let chatServer: http.Server | null = null;
let chatServerPort = 0;

// Injected from main.ts
let _writeToPty: ((ptySessionId: string, data: string) => void) | null = null;
let _getActivePty: ((resumeSessionId: string) => string | null) | null = null;
let _createPty: ((resumeSessionId: string, workingDir?: string) => string) | null = null;
let _killPty: ((ptyId: string) => void) | null = null;
let _createNewSession: ((workingDir?: string) => { chatSessionId: string; ptySessionId: string; name: string }) | null = null;

export function setChatServerWriteFn(fn: (ptySessionId: string, data: string) => void) {
  _writeToPty = fn;
}
export function setChatServerGetActivePtyFn(fn: (resumeSessionId: string) => string | null) {
  _getActivePty = fn;
}
export function setChatServerCreatePtyFn(fn: (resumeSessionId: string, workingDir?: string) => string) {
  _createPty = fn;
}
export function setChatServerKillPtyFn(fn: (ptyId: string) => void) {
  _killPty = fn;
}
export function setChatServerCreateNewSessionFn(fn: (workingDir?: string) => { chatSessionId: string; ptySessionId: string; name: string }) {
  _createNewSession = fn;
}

export function getChatServerPort(): number {
  return chatServerPort;
}

export function stopChatServer(): void {
  chatServer?.close();
  chatServer = null;
}

export function startChatServer(): Promise<number> {
  return new Promise((resolve, reject) => {
    if (chatServer) {
      resolve(chatServerPort);
      return;
    }

    const server = http.createServer((req, res) => {
      const parsed = parseUrl(req.url || '/', true);
      const urlPath = parsed.pathname || '/';

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      // ── GET /api/history ─────────────────────────────────────────────────
      if (urlPath === '/api/history' && req.method === 'GET') {
        const sessionId = parsed.query.sessionId as string;
        const limit = Math.min(parseInt((parsed.query.limit as string) || '200', 10), 1000);
        if (!sessionId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'sessionId required' }));
          return;
        }
        try {
          const db = getDb();

          // 1) Try conversation_logs first
          const rows = db
            .prepare(
              `SELECT role, content, timestamp FROM conversation_logs
               WHERE session_id = ? ORDER BY timestamp ASC LIMIT ?`
            )
            .all(sessionId, limit) as { role: string; content: string; timestamp: number }[];

          if (rows.length > 0) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(rows));
            return;
          }

          // 2) Fall back to Claude's JSONL file via jsonl_path stored in DB
          const session = db.prepare('SELECT jsonl_path, resume_session_id FROM chat_sessions WHERE id = ?').get(sessionId) as any;
          let jsonlFile: string | null = session?.jsonl_path || null;

          // If no stored path but we have a resume_session_id, scan for it
          if (!jsonlFile && session?.resume_session_id) {
            const claudeDir = path.join(os.homedir(), '.claude', 'projects');
            try {
              for (const d of fs.readdirSync(claudeDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
                const fp = path.join(claudeDir, d.name, `${session.resume_session_id}.jsonl`);
                if (fs.existsSync(fp)) { jsonlFile = fp; break; }
              }
            } catch { /**/ }
          }

          if (!jsonlFile || !fs.existsSync(jsonlFile)) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify([]));
            return;
          }

          // Parse JSONL
          const messages: { role: string; content: string; timestamp: number }[] = [];
          const fileContent = fs.readFileSync(jsonlFile, 'utf8');
          for (const line of fileContent.split('\n').filter((l) => l.trim())) {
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
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(messages.slice(-limit)));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      // ── GET /api/sessions ─────────────────────────────────────────────────
      if (urlPath === '/api/sessions' && req.method === 'GET') {
        try {
          const db = getDb();
          const rows = db
            .prepare(
              `SELECT id, name, cli_type as cliType, created_at as createdAt
               FROM chat_sessions ORDER BY created_at DESC`
            )
            .all();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(rows));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      // ── GET /api/resume ──────────────────────────────────────────────────
      // Returns { ptySessionId } — either an existing active PTY (visible tab)
      // or a newly spawned invisible PTY using claude --resume <uuid>.
      if (urlPath === '/api/resume' && req.method === 'GET') {
        const sessionId = parsed.query.sessionId as string;
        if (!sessionId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'sessionId required' }));
          return;
        }
        try {
          const db = getDb();
          const session = db
            .prepare('SELECT resume_session_id FROM chat_sessions WHERE id = ?')
            .get(sessionId) as any;

          if (!session?.resume_session_id) {
            // No resume ID yet — can't start a PTY
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ptySessionId: null }));
            return;
          }

          // Check for an already-active PTY (visible tab or prior invisible PTY)
          let ptySessionId: string | null = _getActivePty
            ? _getActivePty(session.resume_session_id)
            : null;

          // If none found, spawn a new invisible PTY
          if (!ptySessionId && _createPty) {
            ptySessionId = _createPty(session.resume_session_id);
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ptySessionId }));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      // ── POST /api/leave ──────────────────────────────────────────────────
      // Kill the invisible PTY when the user switches sessions or closes the page.
      // Only kills PTYs spawned by the chat server (not visible tabs).
      if (urlPath === '/api/leave' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
        req.on('end', () => {
          try {
            const { ptySessionId } = JSON.parse(body);
            if (ptySessionId && _killPty) _killPty(ptySessionId);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid JSON body' }));
          }
        });
        return;
      }

      // ── POST /api/send ────────────────────────────────────────────────────
      if (urlPath === '/api/send' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
        req.on('end', () => {
          try {
            const { ptySessionId, message } = JSON.parse(body);
            if (!ptySessionId || typeof message !== 'string') {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'ptySessionId and message required' }));
              return;
            }
            if (_writeToPty) {
              // Write text then Enter separately for PTY line-discipline compatibility
              _writeToPty(ptySessionId, message);
              setTimeout(() => _writeToPty?.(ptySessionId, '\r'), 30);
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid JSON body' }));
          }
        });
        return;
      }

      // ── GET / → Chat HTML page ────────────────────────────────────────────
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(CHAT_HTML);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        chatServerPort = addr.port;
        chatServer = server;
        resolve(chatServerPort);
      } else {
        reject(new Error('Could not determine chat server port'));
      }
    });

    server.on('error', reject);
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Chat HTML — self-contained, no build step needed.
// Styled after openclaw-local with Claw Fusion Desktop color system.
// ────────────────────────────────────────────────────────────────────────────
const CHAT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Chat — Claw Fusion Desktop</title>
  <style>
    @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap");

    :root {
      --bg:          #0d1117;
      --bg-elevated: #161b22;
      --bg-hover:    #1c2128;
      --border:      #21262d;
      --border-strong: #30363d;
      --text:        #e6edf3;
      --text-muted:  #8b949e;
      --text-dim:    #484f58;
      --accent:      #60a5fa;
      --accent-hover:#93c5fd;
      --accent-subtle: rgba(96,165,250,0.12);
      --ok:          #3fb950;
      --radius-sm:   6px;
      --radius-md:   8px;
      --radius-lg:   12px;
      --mono: "JetBrains Mono", ui-monospace, monospace;
      --font: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; }

    body {
      font: 14px/1.55 var(--font);
      background: var(--bg);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
    }

    /* ── Layout ── */
    .shell {
      display: grid;
      grid-template-columns: 220px 1fr;
      grid-template-rows: 52px 1fr;
      grid-template-areas: "topbar topbar" "sidebar chat";
      height: 100vh;
      overflow: hidden;
    }

    /* ── Topbar ── */
    .topbar {
      grid-area: topbar;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 20px;
      border-bottom: 1px solid var(--border);
      background: var(--bg);
    }
    .topbar-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
      letter-spacing: -0.01em;
    }
    .topbar-badge {
      font-size: 10px;
      font-weight: 500;
      color: var(--text-muted);
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      padding: 1px 6px;
      border-radius: 4px;
    }
    .topbar-session {
      margin-left: auto;
      font-size: 12px;
      color: var(--text-muted);
      max-width: 280px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    /* ── Sidebar ── */
    .sidebar {
      grid-area: sidebar;
      border-right: 1px solid var(--border);
      background: var(--bg);
      overflow-y: auto;
      display: flex;
      flex-direction: column;
    }
    .sidebar-header {
      padding: 12px 16px 8px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-dim);
    }
    .session-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 16px;
      cursor: pointer;
      border-left: 2px solid transparent;
      transition: background 120ms;
      color: var(--text-muted);
      font-size: 13px;
      /* reset button styles */
      background: none;
      border-top: none;
      border-right: none;
      border-bottom: none;
      width: 100%;
      text-align: left;
      font-family: inherit;
    }
    .session-item:hover { background: var(--bg-elevated); }
    .session-item.active {
      background: var(--accent-subtle);
      border-left-color: var(--accent);
      color: var(--text);
    }
    .session-dot {
      width: 6px; height: 6px;
      border-radius: 50%;
      background: var(--text-dim);
      flex-shrink: 0;
    }
    .session-item.active .session-dot { background: var(--accent); }
    .session-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* ── Chat area ── */
    .chat {
      grid-area: chat;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      overflow: hidden;
      background: var(--bg);
    }

    .chat-thread {
      flex: 1 1 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 20px 24px;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    /* ── Message groups (openclaw-style) ── */
    .chat-group {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      margin-bottom: 12px;
    }
    .chat-group.user { flex-direction: row-reverse; }
    .chat-group.user .chat-group-messages { align-items: flex-end; }

    .chat-avatar {
      width: 32px; height: 32px;
      border-radius: var(--radius-sm);
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      display: grid;
      place-items: center;
      font-weight: 600;
      font-size: 12px;
      flex-shrink: 0;
      align-self: flex-end;
    }
    .chat-avatar.user { background: var(--accent-subtle); color: var(--accent); border-color: rgba(96,165,250,0.3); }
    .chat-avatar.assistant { background: var(--bg-elevated); color: var(--text-muted); }

    .chat-group-messages { display: flex; flex-direction: column; gap: 2px; max-width: min(760px, calc(100% - 56px)); }

    .chat-bubble {
      display: inline-block;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 9px 13px;
      word-wrap: break-word;
      overflow-wrap: break-word;
      max-width: 100%;
    }
    .chat-group.user .chat-bubble {
      background: var(--accent-subtle);
      border-color: rgba(96,165,250,0.25);
    }

    .chat-text {
      font-size: 14px;
      line-height: 1.55;
      white-space: pre-wrap;
    }
    .chat-text code {
      font-family: var(--mono);
      font-size: 0.88em;
      background: rgba(0,0,0,0.25);
      padding: 0.15em 0.4em;
      border-radius: 4px;
    }
    .chat-text pre {
      background: rgba(0,0,0,0.25);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      overflow-x: auto;
      margin-top: 6px;
    }
    .chat-text pre code { background: none; padding: 0; }

    .chat-group-footer {
      display: flex;
      gap: 8px;
      align-items: baseline;
      margin-top: 4px;
      padding: 0 2px;
    }
    .chat-group.user .chat-group-footer { justify-content: flex-end; }
    .chat-sender { font-size: 11px; font-weight: 500; color: var(--text-dim); }
    .chat-time { font-size: 10px; color: var(--text-dim); opacity: 0.7; }

    /* ── Thinking indicator ── */
    .thinking {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      margin-bottom: 12px;
    }
    .thinking-dots { display: flex; align-items: center; gap: 4px; padding: 10px 14px; }
    .thinking-dot {
      width: 6px; height: 6px;
      border-radius: 50%;
      background: var(--text-muted);
      animation: blink 1.2s infinite;
    }
    .thinking-dot:nth-child(2) { animation-delay: 0.2s; }
    .thinking-dot:nth-child(3) { animation-delay: 0.4s; }
    @keyframes blink { 0%,80%,100% { opacity: 0.3; transform: scale(0.8); } 40% { opacity: 1; transform: scale(1); } }

    /* ── Empty state ── */
    .empty-state {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      color: var(--text-dim);
    }
    .empty-icon { font-size: 32px; opacity: 0.4; }
    .empty-text { font-size: 14px; }

    /* ── Compose ── */
    .chat-compose {
      flex-shrink: 0;
      padding: 12px 24px 16px;
      background: linear-gradient(to bottom, transparent, var(--bg) 24%);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .compose-box {
      display: flex;
      gap: 8px;
      align-items: flex-end;
      background: var(--bg-elevated);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg);
      padding: 10px 14px;
      transition: border-color 120ms;
    }
    .compose-box:focus-within { border-color: var(--accent); }
    .compose-textarea {
      flex: 1;
      background: transparent;
      border: none;
      outline: none;
      resize: none;
      font: 14px/1.5 var(--font);
      color: var(--text);
      min-height: 20px;
      max-height: 140px;
      overflow-y: auto;
      padding: 0;
    }
    .compose-textarea::placeholder { color: var(--text-dim); }
    .compose-send {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px; height: 32px;
      border-radius: var(--radius-md);
      border: none;
      background: var(--accent);
      color: #0d1117;
      cursor: pointer;
      transition: background 120ms;
    }
    .compose-send:hover:not(:disabled) { background: var(--accent-hover); }
    .compose-send:disabled { opacity: 0.4; cursor: not-allowed; }
    .compose-send svg { width: 16px; height: 16px; stroke: currentColor; fill: none; stroke-width: 2px; stroke-linecap: round; stroke-linejoin: round; }

    .compose-hint {
      font-size: 11px;
      color: var(--text-dim);
      text-align: right;
    }

    /* ── No session ── */
    .no-session {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-muted);
      font-size: 14px;
    }

    /* ── Scrollbar ── */
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 9999px; }
    ::-webkit-scrollbar-thumb:hover { background: var(--text-dim); }
  </style>
</head>
<body>
  <div class="shell">
    <!-- Topbar -->
    <header class="topbar">
      <span class="topbar-title">Claw Fusion Desktop</span>
      <span class="topbar-badge">Chat</span>
      <span class="topbar-session" id="topbar-session"></span>
    </header>

    <!-- Session sidebar -->
    <nav class="sidebar">
      <div class="sidebar-header">Sessions</div>
      <div id="session-list"></div>
    </nav>

    <!-- Chat area -->
    <main class="chat" id="chat">
      <div class="chat-thread" id="thread"></div>
      <div class="chat-compose" id="compose" style="display:none">
        <div class="compose-box">
          <textarea
            class="compose-textarea"
            id="message-input"
            placeholder="Message… (Enter to send, Shift+Enter for newline)"
            rows="1"
          ></textarea>
          <button class="compose-send" id="send-btn" disabled title="Send">
            <svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
          </button>
        </div>
        <div class="compose-hint">Enter to send · Shift+Enter for newline</div>
      </div>
    </main>
  </div>

  <script>
    // ── State ────────────────────────────────────────────────────────────────
    let currentSessionId = null;
    let currentPtySessionId = null;
    let messages = [];
    let isWaiting = false;
    let pollTimer = null;

    // Read initial session from URL params
    const params = new URLSearchParams(location.search);
    if (params.get('sessionId')) currentSessionId = params.get('sessionId');
    // ptySessionId in URL is optional — we now always call /api/resume
    if (params.get('ptySessionId')) currentPtySessionId = params.get('ptySessionId');

    // ── DOM refs ─────────────────────────────────────────────────────────────
    const threadEl = document.getElementById('thread');
    const composeEl = document.getElementById('compose');
    const inputEl = document.getElementById('message-input');
    const sendBtn = document.getElementById('send-btn');
    const sessionListEl = document.getElementById('session-list');
    const topbarSessionEl = document.getElementById('topbar-session');

    // ── Auto-resize textarea ─────────────────────────────────────────────────
    inputEl.addEventListener('input', () => {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 140) + 'px';
      sendBtn.disabled = !inputEl.value.trim() || !currentPtySessionId;
    });

    // ── Send on Enter ────────────────────────────────────────────────────────
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    sendBtn.addEventListener('click', sendMessage);

    // ── Resume PTY for a session ─────────────────────────────────────────────
    // Calls /api/resume which returns an existing active PTY or creates a new
    // invisible one via claude --resume <uuid>.
    async function resumeSession(sessionId) {
      try {
        const res = await fetch('/api/resume?sessionId=' + encodeURIComponent(sessionId));
        if (res.ok) {
          const data = await res.json();
          currentPtySessionId = data.ptySessionId || null;
          sendBtn.disabled = !inputEl.value.trim() || !currentPtySessionId;
        }
      } catch {}
    }

    // ── SPA session switch ───────────────────────────────────────────────────
    async function selectSession(sessionId) {
      if (sessionId === currentSessionId) return;

      stopPolling();

      // Clean up old invisible PTY before switching
      if (currentPtySessionId) {
        fetch('/api/leave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ptySessionId: currentPtySessionId }),
        }).catch(() => {});
        currentPtySessionId = null;
        sendBtn.disabled = true;
      }

      currentSessionId = sessionId;
      isWaiting = false;
      messages = [];

      // Update URL without page reload
      history.pushState(null, '', '/?sessionId=' + encodeURIComponent(sessionId));

      composeEl.style.display = '';
      threadEl.innerHTML = '<div class="empty-state"><div class="empty-text">Loading…</div></div>';

      await loadSessions();
      await resumeSession(sessionId);
      await loadHistory();
      scrollToBottom();
      startPolling();
      inputEl.focus();
    }

    // ── Load sessions sidebar ────────────────────────────────────────────────
    async function loadSessions() {
      try {
        const res = await fetch('/api/sessions');
        const sessions = await res.json();
        sessionListEl.innerHTML = '';
        for (const s of sessions) {
          const btn = document.createElement('button');
          btn.className = 'session-item' + (s.id === currentSessionId ? ' active' : '');
          btn.onclick = () => selectSession(s.id);
          btn.innerHTML =
            '<div class="session-dot"></div>' +
            '<span class="session-name">' + escapeHtml(s.name) + '</span>';
          sessionListEl.appendChild(btn);
        }
        // Update topbar with current session name
        const cur = sessions.find(s => s.id === currentSessionId);
        if (cur) topbarSessionEl.textContent = cur.name;
      } catch {}
    }

    // ── Load / poll history ──────────────────────────────────────────────────
    async function loadHistory() {
      if (!currentSessionId) return;
      try {
        const res = await fetch('/api/history?sessionId=' + encodeURIComponent(currentSessionId));
        const rows = await res.json();

        // While waiting for AI response, never shrink the messages array.
        // This protects the optimistic user message added in sendMessage().
        if (isWaiting && rows.length < messages.length) return;

        const prevCount = messages.length;
        // Detect new AI message — must clear isWaiting BEFORE renderMessages
        // so the thinking dots are not rendered.
        const hasNewAiMsg = isWaiting
          && rows.length > prevCount
          && rows[rows.length - 1]?.role === 'ai';
        if (hasNewAiMsg) isWaiting = false;

        messages = rows;
        if (rows.length !== prevCount || hasNewAiMsg) renderMessages();
      } catch {}
    }

    function startPolling() {
      stopPolling();
      pollTimer = setInterval(loadHistory, 2000);
    }
    function stopPolling() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    }

    // ── Send ─────────────────────────────────────────────────────────────────
    async function sendMessage() {
      const text = inputEl.value.trim();
      if (!text || !currentPtySessionId) return;
      inputEl.value = '';
      inputEl.style.height = 'auto';
      sendBtn.disabled = true;
      isWaiting = true;

      // Optimistic UI — append user message immediately
      messages.push({ role: 'user', content: text, timestamp: Math.floor(Date.now() / 1000) });
      renderMessages();

      await fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ptySessionId: currentPtySessionId, message: text }),
      }).catch(() => {});
    }

    // ── Render ────────────────────────────────────────────────────────────────
    function renderMessages() {
      const wasAtBottom = isScrolledToBottom();
      threadEl.innerHTML = '';

      if (messages.length === 0) {
        threadEl.innerHTML =
          '<div class="empty-state">' +
          '<div class="empty-icon">💬</div>' +
          '<div class="empty-text">No messages yet — start typing below</div>' +
          '</div>';
      } else {
        for (const msg of messages) {
          const isUser = msg.role === 'user';
          const role = isUser ? 'user' : 'assistant';
          const initial = isUser ? 'U' : 'AI';

          const group = document.createElement('div');
          group.className = 'chat-group ' + role;
          group.innerHTML =
            '<div class="chat-avatar ' + role + '">' + initial + '</div>' +
            '<div class="chat-group-messages">' +
              '<div class="chat-bubble"><div class="chat-text">' + formatContent(msg.content) + '</div></div>' +
              '<div class="chat-group-footer">' +
                '<span class="chat-sender">' + (isUser ? 'You' : 'Claude') + '</span>' +
                '<span class="chat-time">' + formatTime(msg.timestamp) + '</span>' +
              '</div>' +
            '</div>';
          threadEl.appendChild(group);
        }
      }

      // Thinking indicator — only shown while isWaiting is true
      if (isWaiting) {
        const t = document.createElement('div');
        t.className = 'thinking';
        t.innerHTML =
          '<div class="chat-avatar assistant">AI</div>' +
          '<div class="chat-bubble"><div class="thinking-dots">' +
          '<div class="thinking-dot"></div><div class="thinking-dot"></div><div class="thinking-dot"></div>' +
          '</div></div>';
        threadEl.appendChild(t);
      }

      if (wasAtBottom) scrollToBottom();
    }

    function isScrolledToBottom() {
      return threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 80;
    }
    function scrollToBottom() {
      threadEl.scrollTop = threadEl.scrollHeight;
    }

    // ── Formatting ───────────────────────────────────────────────────────────
    function formatContent(text) {
      const escaped = escapeHtml(text);
      return escaped
        .replace(/\`\`\`([\\s\\S]*?)\`\`\`/g, '<pre><code>$1</code></pre>')
        .replace(/\`([^\`\\n]+?)\`/g, '<code>$1</code>');
    }

    function formatTime(ts) {
      const d = new Date(ts * 1000);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function escapeHtml(str) {
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    // ── Cleanup on page unload ────────────────────────────────────────────────
    window.addEventListener('beforeunload', () => {
      if (currentPtySessionId) {
        navigator.sendBeacon(
          '/api/leave',
          new Blob([JSON.stringify({ ptySessionId: currentPtySessionId })], { type: 'application/json' })
        );
      }
    });

    // ── Init ─────────────────────────────────────────────────────────────────
    async function init() {
      await loadSessions();

      if (!currentSessionId) {
        threadEl.innerHTML = '<div class="no-session">Select a session from the sidebar</div>';
        return;
      }

      composeEl.style.display = '';

      // If ptySessionId not already known from URL, call /api/resume to get/create one
      if (!currentPtySessionId) {
        await resumeSession(currentSessionId);
      } else {
        // ptySessionId was passed in URL — update button state
        sendBtn.disabled = false;
      }

      await loadHistory();
      scrollToBottom();
      startPolling();
      inputEl.focus();
    }

    init();
  </script>
</body>
</html>`;

