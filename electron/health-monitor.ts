import { EventEmitter } from 'events';

export type HealthStatus = 'healthy' | 'rate-limited' | 'exhausted' | 'error' | 'starting' | 'unknown';

export interface CLIHealth {
  cliType: string;
  status: HealthStatus;
  lastChecked: number;
  cooldownUntil: number | null;
  errorCount: number;
}

// Rate limit patterns per CLI
const RATE_LIMIT_PATTERNS: Record<string, RegExp[]> = {
  claude: [/rate.?limit/i, /too many requests/i, /usage.?limit/i, /exceeded.*quota/i],
  gemini: [/rate.?limit/i, /quota.*exceeded/i, /resource.*exhausted/i],
  codex: [/rate.?limit/i, /too many requests/i],
  copilot: [/rate.?limit/i, /too many requests/i],
  qwen: [/rate.?limit/i],
  llm: [], // Local LLM doesn't rate limit
};

const COOLDOWN_STEPS = [60_000, 300_000, 900_000, 3600_000]; // 1min, 5min, 15min, 1hr

export class HealthMonitor extends EventEmitter {
  private healthMap = new Map<string, CLIHealth>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastOutputTime = new Map<string, number>();

  constructor() {
    super();
  }

  init(cliTypes: string[]): void {
    for (const cli of cliTypes) {
      this.healthMap.set(cli, {
        cliType: cli,
        status: 'unknown',
        lastChecked: Date.now(),
        cooldownUntil: null,
        errorCount: 0,
      });
    }

    // Start heartbeat
    this.heartbeatTimer = setInterval(() => this.heartbeat(), 30_000);
  }

  // Feed PTY output to detect rate limits
  processOutput(cliType: string, data: string): void {
    this.lastOutputTime.set(cliType, Date.now());
    const health = this.healthMap.get(cliType);
    if (!health) return;

    const patterns = RATE_LIMIT_PATTERNS[cliType] || [];
    for (const pattern of patterns) {
      if (pattern.test(data)) {
        this.setStatus(cliType, 'rate-limited');
        return;
      }
    }

    // If we're getting output, CLI is healthy
    if (health.status === 'unknown' || health.status === 'starting') {
      this.setStatus(cliType, 'healthy');
    }
  }

  // Mark CLI as having received user input (proves it's alive)
  markActive(cliType: string): void {
    const health = this.healthMap.get(cliType);
    if (health && health.status !== 'rate-limited' && health.status !== 'exhausted') {
      this.setStatus(cliType, 'healthy');
    }
  }

  private setStatus(cliType: string, status: HealthStatus): void {
    const health = this.healthMap.get(cliType);
    if (!health || health.status === status) return;

    const previousStatus = health.status;
    health.status = status;
    health.lastChecked = Date.now();

    if (status === 'rate-limited') {
      const step = Math.min(health.errorCount, COOLDOWN_STEPS.length - 1);
      health.cooldownUntil = Date.now() + COOLDOWN_STEPS[step];
      health.errorCount++;
    } else if (status === 'healthy') {
      health.cooldownUntil = null;
      health.errorCount = 0;
    }

    this.emit('health-changed', { cliType, status, previousStatus });
  }

  private heartbeat(): void {
    const now = Date.now();
    for (const [cliType, health] of this.healthMap) {
      // Check if cooldown expired for rate-limited CLIs
      if (health.status === 'rate-limited' && health.cooldownUntil && now >= health.cooldownUntil) {
        this.setStatus(cliType, 'healthy');
      }

      // Check for stale CLIs (no output in 60s while expecting response)
      const lastOutput = this.lastOutputTime.get(cliType);
      if (lastOutput && (now - lastOutput) > 60_000 && health.status === 'healthy') {
        // Don't auto-mark as error, just note the staleness
        health.lastChecked = now;
      }
    }
  }

  getHealth(cliType: string): CLIHealth | undefined {
    return this.healthMap.get(cliType);
  }

  getAllHealth(): Record<string, CLIHealth> {
    const result: Record<string, CLIHealth> = {};
    for (const [key, value] of this.healthMap) {
      result[key] = { ...value };
    }
    return result;
  }

  getNextHealthyCLI(exclude: string[] = []): string | null {
    for (const [cliType, health] of this.healthMap) {
      if (!exclude.includes(cliType) && health.status === 'healthy') {
        return cliType;
      }
    }
    return null;
  }

  destroy(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.lastOutputTime.clear();
    this.healthMap.clear();
    this.removeAllListeners();
  }
}
