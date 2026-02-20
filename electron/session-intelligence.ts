import { getDb } from './database/db';

/**
 * Session Intelligence — original implementation for conversation management.
 *
 * Features:
 * 1. Conversation digest: compacts old logs into summaries
 * 2. Smart context builder: structured handoff prompts for CLI transfers
 * 3. Session bookmarks: flag important moments that survive digestion
 */

const DEFAULT_DIGEST_THRESHOLD = 200; // rows before triggering digest

export class SessionIntel {
  private digestThreshold: number;

  constructor(threshold: number = DEFAULT_DIGEST_THRESHOLD) {
    this.digestThreshold = threshold;
  }

  /**
   * Check if a CLI's conversation log needs digesting.
   * Returns the count of non-digest rows.
   */
  getLogCount(cliType: string): number {
    const db = getDb();
    const row = db.prepare(
      "SELECT COUNT(*) as cnt FROM conversation_logs WHERE cli_type = ? AND role != 'digest'"
    ).get(cliType) as { cnt: number } | undefined;
    return row?.cnt ?? 0;
  }

  /**
   * Check if digest is needed and return true if threshold exceeded.
   */
  needsDigest(cliType: string): boolean {
    return this.getLogCount(cliType) > this.digestThreshold;
  }

  /**
   * Create a digest of older conversation entries.
   * Keeps bookmarked entries and recent entries intact.
   * Replaces older entries with a single [DIGEST] summary row.
   */
  createDigest(cliType: string, keepRecent: number = 50): { digestedCount: number; summary: string } {
    const db = getDb();

    // Get all non-bookmarked, non-digest entries older than the keepRecent threshold
    const allRows = db.prepare(
      `SELECT id, role, content, timestamp FROM conversation_logs
       WHERE cli_type = ? AND role != 'digest' AND bookmarked = 0
       ORDER BY timestamp ASC`
    ).all(cliType) as Array<{ id: number; role: string; content: string; timestamp: number }>;

    if (allRows.length <= keepRecent) {
      return { digestedCount: 0, summary: '' };
    }

    // Split: rows to digest vs rows to keep
    const toDigest = allRows.slice(0, allRows.length - keepRecent);
    const digestedCount = toDigest.length;

    if (digestedCount === 0) {
      return { digestedCount: 0, summary: '' };
    }

    // Build summary from entries being digested
    const userMessages = toDigest.filter(r => r.role === 'user').map(r => r.content);
    const aiMessages = toDigest.filter(r => r.role === 'ai').map(r => r.content);

    // Create a structured digest
    const topicSummary = extractTopics(userMessages);
    const summary = [
      `[DIGEST] Conversation summary (${digestedCount} messages compacted):`,
      `Topics discussed: ${topicSummary}`,
      `User queries: ${userMessages.length}`,
      `AI responses: ${aiMessages.length}`,
      `Time range: ${new Date(toDigest[0].timestamp).toISOString()} to ${new Date(toDigest[toDigest.length - 1].timestamp).toISOString()}`,
    ].join('\n');

    // Transaction: delete old rows and insert digest
    const transaction = db.transaction(() => {
      const ids = toDigest.map(r => r.id);
      // Delete in batches of 500 to avoid SQL parameter limits
      for (let i = 0; i < ids.length; i += 500) {
        const batch = ids.slice(i, i + 500);
        const placeholders = batch.map(() => '?').join(',');
        db.prepare(`DELETE FROM conversation_logs WHERE id IN (${placeholders})`).run(...batch);
      }

      // Insert digest row
      db.prepare(
        'INSERT INTO conversation_logs (cli_type, role, content, timestamp) VALUES (?, ?, ?, ?)'
      ).run(cliType, 'digest', summary, Date.now());
    });

    transaction();

    return { digestedCount, summary };
  }

  /**
   * Build a structured context handoff prompt for transferring between CLIs.
   * Much better than the generic prompt — includes actual conversation context.
   */
  buildContextTransfer(sourceCLI: string, targetCLI: string, lastN: number = 20): string {
    const db = getDb();

    // Get recent conversation from source CLI
    const recentLogs = db.prepare(
      `SELECT role, content, timestamp FROM conversation_logs
       WHERE cli_type = ? ORDER BY timestamp DESC LIMIT ?`
    ).all(sourceCLI, lastN) as Array<{ role: string; content: string; timestamp: number }>;

    // Reverse to chronological order
    recentLogs.reverse();

    if (recentLogs.length === 0) {
      return `No conversation history available from ${sourceCLI}.`;
    }

    // Get any digests for broader context
    const digests = db.prepare(
      `SELECT content FROM conversation_logs
       WHERE cli_type = ? AND role = 'digest' ORDER BY timestamp DESC LIMIT 1`
    ).all(sourceCLI) as Array<{ content: string }>;

    const sections: string[] = [];

    sections.push(`## Context Transfer: ${sourceCLI} → ${targetCLI}`);
    sections.push(`Transferred at: ${new Date().toISOString()}`);
    sections.push('');

    // Include digest summary if available
    if (digests.length > 0) {
      sections.push('### Earlier Context');
      sections.push(digests[0].content);
      sections.push('');
    }

    // Include recent conversation
    sections.push('### Recent Conversation');
    for (const log of recentLogs) {
      const prefix = log.role === 'user' ? 'User' : 'AI';
      // Truncate very long messages
      const content = log.content.length > 500
        ? log.content.substring(0, 500) + '...'
        : log.content;
      sections.push(`**${prefix}:** ${content}`);
    }

    sections.push('');
    sections.push('### Instructions');
    sections.push(`Continue this conversation. The user was working with ${sourceCLI} and has switched to you (${targetCLI}). Pick up where they left off.`);

    return sections.join('\n');
  }

  /**
   * Toggle bookmark on a conversation log entry.
   */
  toggleBookmark(logId: number): boolean {
    const db = getDb();
    const row = db.prepare('SELECT bookmarked FROM conversation_logs WHERE id = ?').get(logId) as { bookmarked: number } | undefined;
    if (!row) return false;

    const newValue = row.bookmarked ? 0 : 1;
    db.prepare('UPDATE conversation_logs SET bookmarked = ? WHERE id = ?').run(newValue, logId);
    return !!newValue;
  }

  /**
   * Get bookmarked entries for a CLI.
   */
  getBookmarks(cliType: string): Array<{ id: number; role: string; content: string; timestamp: number }> {
    const db = getDb();
    return db.prepare(
      'SELECT id, role, content, timestamp FROM conversation_logs WHERE cli_type = ? AND bookmarked = 1 ORDER BY timestamp DESC'
    ).all(cliType) as Array<{ id: number; role: string; content: string; timestamp: number }>;
  }
}

/**
 * Extract topic keywords from user messages for digest summaries.
 */
function extractTopics(messages: string[]): string {
  // Cap input to prevent unbounded regex processing (100KB limit)
  const MAX_INPUT_BYTES = 102400;
  let totalBytes = 0;
  const cappedMessages: string[] = [];
  for (const msg of messages) {
    if (totalBytes + msg.length > MAX_INPUT_BYTES) {
      cappedMessages.push(msg.substring(0, MAX_INPUT_BYTES - totalBytes));
      break;
    }
    cappedMessages.push(msg);
    totalBytes += msg.length;
  }

  // Simple keyword extraction — find frequently used significant words
  const wordCounts = new Map<string, number>();
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
    'should', 'may', 'might', 'can', 'shall', 'to', 'of', 'in', 'for',
    'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through', 'about',
    'this', 'that', 'these', 'those', 'it', 'its', 'my', 'your', 'his',
    'her', 'our', 'their', 'what', 'which', 'who', 'how', 'when', 'where',
    'and', 'but', 'or', 'not', 'no', 'so', 'if', 'then', 'than', 'too',
    'very', 'just', 'also', 'please', 'thanks', 'yes', 'help', 'want',
    'need', 'like', 'make', 'use', 'get', 'let', 'me', 'you', 'we',
  ]);

  for (const msg of cappedMessages) {
    const words = msg.toLowerCase().match(/[a-z]{4,}/g) || [];
    for (const word of words) {
      if (!stopWords.has(word)) {
        wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
      }
    }
  }

  // Sort by frequency and take top 10
  const sorted = [...wordCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word]) => word);

  return sorted.join(', ') || 'general conversation';
}
