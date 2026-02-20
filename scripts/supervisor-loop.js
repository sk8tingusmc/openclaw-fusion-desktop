#!/usr/bin/env node

/**
 * Lightweight supervisor loop for long-running lane orchestration.
 * - Watches AGENT_HANDOFF.md
 * - Emits lane status summaries
 * - Supports interval and simple cron schedules
 * - Optional Telegram notifications on change
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function parseArgs(argv) {
  const args = {
    handoff: process.env.SUPERVISOR_HANDOFF || 'AGENT_HANDOFF.md',
    intervalSec: Math.max(15, Number(process.env.SUPERVISOR_INTERVAL_SEC || 120)),
    cron: process.env.SUPERVISOR_CRON || '',
    once: false,
    telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
    telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
    quiet: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--handoff' && argv[i + 1]) args.handoff = argv[++i];
    else if (arg === '--interval' && argv[i + 1]) args.intervalSec = Math.max(15, Number(argv[++i] || 120));
    else if (arg === '--cron' && argv[i + 1]) args.cron = String(argv[++i] || '');
    else if (arg === '--once') args.once = true;
    else if (arg === '--telegram-token' && argv[i + 1]) args.telegramToken = argv[++i];
    else if (arg === '--telegram-chat-id' && argv[i + 1]) args.telegramChatId = argv[++i];
    else if (arg === '--quiet') args.quiet = true;
  }

  return args;
}

function splitField(expr, min, max) {
  const value = String(expr || '').trim();
  if (!value || value === '*') return { ok: true, values: null };

  const values = new Set();
  const tokens = value.split(',').map((token) => token.trim()).filter(Boolean);
  for (const token of tokens) {
    if (token.startsWith('*/')) {
      const step = Number(token.slice(2));
      if (!Number.isInteger(step) || step <= 0) return { ok: false, values: null };
      for (let n = min; n <= max; n += step) values.add(n);
      continue;
    }

    const rangeMatch = token.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
        return { ok: false, values: null };
      }
      for (let n = start; n <= end; n += 1) values.add(n);
      continue;
    }

    const numeric = Number(token);
    if (!Number.isInteger(numeric) || numeric < min || numeric > max) {
      return { ok: false, values: null };
    }
    values.add(numeric);
  }

  return { ok: true, values };
}

function parseSimpleCron(cronExpr) {
  const parts = String(cronExpr || '').trim().split(/\s+/);
  if (parts.length !== 5) return null;

  const minute = splitField(parts[0], 0, 59);
  const hour = splitField(parts[1], 0, 23);
  const day = splitField(parts[2], 1, 31);
  const month = splitField(parts[3], 1, 12);
  const weekday = splitField(parts[4], 0, 6);
  if (!minute.ok || !hour.ok || !day.ok || !month.ok || !weekday.ok) return null;

  return { minute: minute.values, hour: hour.values, day: day.values, month: month.values, weekday: weekday.values };
}

function cronMatches(schedule, date) {
  if (!schedule) return false;
  const parsed = parseSimpleCron(schedule);
  if (!parsed) return false;

  const checks = [
    [parsed.minute, date.getMinutes()],
    [parsed.hour, date.getHours()],
    [parsed.day, date.getDate()],
    [parsed.month, date.getMonth() + 1],
    [parsed.weekday, date.getDay()],
  ];
  return checks.every(([set, value]) => set === null || set.has(value));
}

function parseLaneSummary(content) {
  const lines = String(content || '').split(/\r?\n/);
  const lanes = [];
  let currentLane = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const laneMatch = line.match(/^###\s+Lane\s+([A-Z0-9_-]+)/i);
    if (laneMatch) {
      currentLane = { lane: laneMatch[1].toUpperCase(), status: 'unknown' };
      lanes.push(currentLane);
      continue;
    }

    if (!currentLane) continue;
    const statusMatch = line.match(/^-\s*Status\s*[:\-]\s*(.+)$/i) || line.match(/^Status\s*[:\-]\s*(.+)$/i);
    if (!statusMatch) continue;
    const status = statusMatch[1].toLowerCase();
    if (status.includes('complete') || status.includes('done')) currentLane.status = 'completed';
    else if (status.includes('block')) currentLane.status = 'blocked';
    else if (status.includes('progress') || status.includes('active')) currentLane.status = 'in_progress';
    else if (status.includes('pending') || status.includes('todo')) currentLane.status = 'pending';
    else currentLane.status = statusMatch[1].trim();
  }

  const counts = {
    completed: lanes.filter((lane) => lane.status === 'completed').length,
    blocked: lanes.filter((lane) => lane.status === 'blocked').length,
    inProgress: lanes.filter((lane) => lane.status === 'in_progress').length,
    pending: lanes.filter((lane) => lane.status === 'pending').length,
    total: lanes.length,
  };

  return { lanes, counts };
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function buildMessage(result, reason) {
  const now = new Date().toISOString();
  const c = result.summary.counts;
  const laneBits = result.summary.lanes
    .map((lane) => `Lane ${lane.lane}: ${lane.status}`)
    .join('\n');
  return [
    `Claw Fusion Supervisor Sweep`,
    `Time: ${now}`,
    `Reason: ${reason}`,
    `Handoff: ${result.handoffPath}`,
    `Lanes: total=${c.total}, completed=${c.completed}, in_progress=${c.inProgress}, blocked=${c.blocked}, pending=${c.pending}`,
    laneBits ? `\n${laneBits}` : '\n(no lane headings found)',
  ].join('\n');
}

async function sendTelegramNotification(token, chatId, text) {
  if (!token || !chatId) return;
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
  });
  if (!response.ok) {
    throw new Error(`Telegram send failed: HTTP ${response.status}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const handoffPath = path.isAbsolute(args.handoff) ? args.handoff : path.resolve(process.cwd(), args.handoff);
  let lastHash = '';
  let lastRunTs = 0;
  let lastCronMinuteKey = '';

  const runSweep = async (reason) => {
    if (!fs.existsSync(handoffPath)) {
      throw new Error(`handoff file not found: ${handoffPath}`);
    }
    const content = fs.readFileSync(handoffPath, 'utf8');
    const hash = sha256(content);
    const changed = hash !== lastHash;
    if (!changed && reason !== 'manual') {
      return null;
    }

    lastHash = hash;
    const summary = parseLaneSummary(content);
    const result = { handoffPath, summary, changed };
    const text = buildMessage(result, reason);
    if (!args.quiet) {
      console.log(`\n[supervisor-loop] ${text}\n`);
    }

    if (args.telegramToken && args.telegramChatId) {
      await sendTelegramNotification(args.telegramToken, args.telegramChatId, text);
    }
    return result;
  };

  if (args.once) {
    await runSweep('manual');
    return;
  }

  if (!args.quiet) {
    console.log('[supervisor-loop] starting');
    console.log(`[supervisor-loop] handoff=${handoffPath}`);
    console.log(`[supervisor-loop] interval=${args.intervalSec}s cron=${args.cron || '(disabled)'}`);
  }

  const tick = async () => {
    const now = Date.now();
    const nowDate = new Date();

    let shouldRun = false;
    let reason = 'interval';

    if (now - lastRunTs >= args.intervalSec * 1000) {
      shouldRun = true;
      reason = 'interval';
    }

    if (args.cron) {
      const minuteKey = nowDate.toISOString().slice(0, 16);
      if (minuteKey !== lastCronMinuteKey && cronMatches(args.cron, nowDate)) {
        shouldRun = true;
        reason = 'cron';
        lastCronMinuteKey = minuteKey;
      }
    }

    if (!shouldRun) return;
    lastRunTs = now;

    try {
      await runSweep(reason);
    } catch (err) {
      console.error(`[supervisor-loop] sweep failed: ${err.message || err}`);
    }
  };

  await tick();
  setInterval(() => {
    void tick();
  }, 1000);
}

void main().catch((err) => {
  console.error(`[supervisor-loop] fatal: ${err.message || err}`);
  process.exit(1);
});

