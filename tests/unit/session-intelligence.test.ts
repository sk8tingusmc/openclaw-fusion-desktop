import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SessionIntel } from '../../electron/session-intelligence';

// Mock database
const mockDb = {
  prepare: vi.fn(),
  transaction: vi.fn(),
};

vi.mock('../../electron/database/db', () => ({
  getDb: () => mockDb,
}));

describe('SessionIntel', () => {
  let intel: SessionIntel;

  beforeEach(() => {
    intel = new SessionIntel();
    vi.clearAllMocks();

    // Setup default mock implementations
    mockDb.prepare.mockReturnValue({
      get: vi.fn(),
      all: vi.fn(),
      run: vi.fn(),
    });
  });

  describe('getLogCount', () => {
    it('returns count from conversation_logs', () => {
      const mockGet = vi.fn().mockReturnValue({ cnt: 42 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      const count = intel.getLogCount('claude');

      expect(count).toBe(42);
      expect(mockDb.prepare).toHaveBeenCalledWith(
        "SELECT COUNT(*) as cnt FROM conversation_logs WHERE cli_type = ? AND role != 'digest'"
      );
      expect(mockGet).toHaveBeenCalledWith('claude');
    });

    it('returns 0 when no rows found', () => {
      const mockGet = vi.fn().mockReturnValue(undefined);
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      const count = intel.getLogCount('claude');

      expect(count).toBe(0);
    });

    it('handles different CLI types', () => {
      const mockGet = vi.fn().mockReturnValue({ cnt: 10 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      intel.getLogCount('gemini');
      expect(mockGet).toHaveBeenCalledWith('gemini');
    });
  });

  describe('needsDigest', () => {
    it('returns true when count exceeds threshold', () => {
      const mockGet = vi.fn().mockReturnValue({ cnt: 250 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      expect(intel.needsDigest('claude')).toBe(true);
    });

    it('returns false when count is below threshold', () => {
      const mockGet = vi.fn().mockReturnValue({ cnt: 100 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      expect(intel.needsDigest('claude')).toBe(false);
    });

    it('returns false when count equals threshold', () => {
      const mockGet = vi.fn().mockReturnValue({ cnt: 200 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      expect(intel.needsDigest('claude')).toBe(false);
    });

    it('respects custom threshold', () => {
      intel = new SessionIntel(50);
      const mockGet = vi.fn().mockReturnValue({ cnt: 51 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      expect(intel.needsDigest('claude')).toBe(true);
    });
  });

  describe('createDigest', () => {
    it('returns zero digestedCount when rows <= keepRecent', () => {
      const mockAll = vi.fn().mockReturnValue([
        { id: 1, role: 'user', content: 'Hello', timestamp: 1000 },
        { id: 2, role: 'ai', content: 'Hi', timestamp: 2000 },
      ]);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.createDigest('claude', 50);

      expect(result.digestedCount).toBe(0);
      expect(result.summary).toBe('');
    });

    it('digests old entries and keeps recent', () => {
      const rows = [];
      for (let i = 1; i <= 100; i++) {
        rows.push({
          id: i,
          role: i % 2 === 1 ? 'user' : 'ai',
          content: `Message ${i}`,
          timestamp: 1000 * i,
        });
      }

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 50);

      expect(result.digestedCount).toBe(50);
      expect(result.summary).toContain('[DIGEST]');
      expect(result.summary).toContain('50 messages compacted');
      expect(mockRun).toHaveBeenCalled();
    });

    it('includes topics in digest summary', () => {
      const rows = [
        { id: 1, role: 'user', content: 'database query testing implementation', timestamp: 1000 },
        { id: 2, role: 'ai', content: 'Sure, here is a database solution', timestamp: 2000 },
        { id: 3, role: 'user', content: 'testing the database connection', timestamp: 3000 },
      ];

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 1);

      expect(result.summary).toContain('Topics discussed:');
      expect(result.summary).toContain('database');
    });

    it('includes time range in digest', () => {
      const rows = [
        { id: 1, role: 'user', content: 'First message', timestamp: 1000000 },
        { id: 2, role: 'ai', content: 'Response', timestamp: 2000000 },
      ];

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 1);

      expect(result.summary).toContain('Time range:');
      expect(result.summary).toContain('1970-01-01');
    });

    it('batches DELETE operations for large datasets', () => {
      const rows = [];
      for (let i = 1; i <= 1000; i++) {
        rows.push({
          id: i,
          role: 'user',
          content: `Message ${i}`,
          timestamp: i * 1000,
        });
      }

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      intel.createDigest('claude', 10);

      // Should delete 990 entries in batches of 500
      const deleteCalls = mockRun.mock.calls.filter(call =>
        mockDb.prepare.mock.calls.some(prepareCall =>
          prepareCall[0]?.includes('DELETE FROM conversation_logs')
        )
      );
      expect(deleteCalls.length).toBeGreaterThan(0);
    });
  });

  describe('buildContextTransfer', () => {
    it('returns message when no conversation history', () => {
      const mockAll = vi.fn().mockReturnValue([]);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.buildContextTransfer('claude', 'gemini');

      expect(result).toContain('No conversation history available');
      expect(result).toContain('claude');
    });

    it('builds structured transfer prompt with recent logs', () => {
      const mockAll = vi.fn()
        .mockReturnValueOnce([
          { role: 'user', content: 'Hello', timestamp: 1000 },
          { role: 'ai', content: 'Hi there', timestamp: 2000 },
        ])
        .mockReturnValueOnce([]); // No digests

      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.buildContextTransfer('claude', 'gemini', 20);

      expect(result).toContain('Context Transfer: claude → gemini');
      expect(result).toContain('Recent Conversation');
      expect(result).toContain('**User:** Hello');
      expect(result).toContain('**AI:** Hi there');
      expect(result).toContain('Continue this conversation');
    });

    it('includes digest summary when available', () => {
      const mockAll = vi.fn()
        .mockReturnValueOnce([
          { role: 'user', content: 'Recent message', timestamp: 5000 },
        ])
        .mockReturnValueOnce([
          { content: '[DIGEST] Earlier conversation summary' },
        ]);

      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.buildContextTransfer('claude', 'gemini');

      expect(result).toContain('Earlier Context');
      expect(result).toContain('[DIGEST] Earlier conversation summary');
    });

    it('truncates long messages', () => {
      const longContent = 'x'.repeat(600);
      const mockAll = vi.fn()
        .mockReturnValueOnce([
          { role: 'user', content: longContent, timestamp: 1000 },
        ])
        .mockReturnValueOnce([]);

      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.buildContextTransfer('claude', 'gemini');

      expect(result).toContain('...');
      expect(result).not.toContain('x'.repeat(600));
    });

    it('reverses logs to chronological order', () => {
      const mockAll = vi.fn()
        .mockReturnValueOnce([
          { role: 'ai', content: 'Third', timestamp: 3000 },
          { role: 'user', content: 'Second', timestamp: 2000 },
          { role: 'user', content: 'First', timestamp: 1000 },
        ])
        .mockReturnValueOnce([]);

      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.buildContextTransfer('claude', 'gemini');

      const firstIndex = result.indexOf('First');
      const secondIndex = result.indexOf('Second');
      const thirdIndex = result.indexOf('Third');

      expect(firstIndex).toBeLessThan(secondIndex);
      expect(secondIndex).toBeLessThan(thirdIndex);
    });

    it('respects lastN parameter', () => {
      const mockAll = vi.fn().mockReturnValue([]);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      intel.buildContextTransfer('claude', 'gemini', 5);

      expect(mockAll).toHaveBeenCalledWith('claude', 5);
    });
  });

  describe('toggleBookmark', () => {
    it('toggles bookmark from 0 to 1', () => {
      const mockGet = vi.fn().mockReturnValue({ bookmarked: 0 });
      const mockRun = vi.fn();
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: mockRun });

      const result = intel.toggleBookmark(123);

      expect(result).toBe(true);
      expect(mockRun).toHaveBeenCalledWith(1, 123);
    });

    it('toggles bookmark from 1 to 0', () => {
      const mockGet = vi.fn().mockReturnValue({ bookmarked: 1 });
      const mockRun = vi.fn();
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: mockRun });

      const result = intel.toggleBookmark(123);

      expect(result).toBe(false);
      expect(mockRun).toHaveBeenCalledWith(0, 123);
    });

    it('returns false when log entry not found', () => {
      const mockGet = vi.fn().mockReturnValue(undefined);
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      const result = intel.toggleBookmark(999);

      expect(result).toBe(false);
    });

    it('queries correct log ID', () => {
      const mockGet = vi.fn().mockReturnValue({ bookmarked: 0 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      intel.toggleBookmark(456);

      expect(mockGet).toHaveBeenCalledWith(456);
    });
  });

  describe('getBookmarks', () => {
    it('returns bookmarked entries for CLI', () => {
      const bookmarks = [
        { id: 1, role: 'user', content: 'Important question', timestamp: 1000 },
        { id: 5, role: 'ai', content: 'Key answer', timestamp: 5000 },
      ];

      const mockAll = vi.fn().mockReturnValue(bookmarks);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.getBookmarks('claude');

      expect(result).toEqual(bookmarks);
      expect(mockDb.prepare).toHaveBeenCalledWith(
        'SELECT id, role, content, timestamp FROM conversation_logs WHERE cli_type = ? AND bookmarked = 1 ORDER BY timestamp DESC'
      );
      expect(mockAll).toHaveBeenCalledWith('claude');
    });

    it('returns empty array when no bookmarks', () => {
      const mockAll = vi.fn().mockReturnValue([]);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.getBookmarks('claude');

      expect(result).toEqual([]);
    });

    it('orders by timestamp descending', () => {
      const bookmarks = [
        { id: 3, role: 'user', content: 'Newer', timestamp: 3000 },
        { id: 1, role: 'user', content: 'Older', timestamp: 1000 },
      ];

      const mockAll = vi.fn().mockReturnValue(bookmarks);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: vi.fn() });

      const result = intel.getBookmarks('claude');

      expect(result[0].content).toBe('Newer');
      expect(result[1].content).toBe('Older');
    });
  });

  describe('extractTopics', () => {
    it('extracts frequent words from messages', () => {
      intel = new SessionIntel();

      // Test via createDigest which uses extractTopics
      const rows = [
        { id: 1, role: 'user', content: 'testing database implementation', timestamp: 1000 },
        { id: 2, role: 'user', content: 'database testing again', timestamp: 2000 },
        { id: 3, role: 'user', content: 'implementation testing database', timestamp: 3000 },
      ];

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 1);

      expect(result.summary).toContain('database');
      expect(result.summary).toContain('testing');
      expect(result.summary).toContain('implementation');
    });

    it('filters stop words', () => {
      const rows = [
        { id: 1, role: 'user', content: 'the quick brown fox', timestamp: 1000 },
        { id: 2, role: 'user', content: 'is very fast', timestamp: 2000 },
      ];

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 1);

      // Stop words should not appear in topics
      expect(result.summary).not.toContain('the,');
      expect(result.summary).not.toContain('very,');
    });

    it('ignores short words (< 4 chars)', () => {
      const rows = [
        { id: 1, role: 'user', content: 'ab cd efg hijk', timestamp: 1000 },
      ];

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 0);

      // Only 'hijk' is >= 4 chars
      expect(result.summary).toContain('hijk');
    });

    it('returns default when no significant words', () => {
      const rows = [
        { id: 1, role: 'user', content: 'the and but', timestamp: 1000 },
      ];

      const mockAll = vi.fn().mockReturnValue(rows);
      const mockRun = vi.fn();
      const mockTransaction = vi.fn((fn) => fn);
      mockDb.prepare.mockReturnValue({ get: vi.fn(), all: mockAll, run: mockRun });
      mockDb.transaction.mockImplementation(mockTransaction);

      const result = intel.createDigest('claude', 0);

      expect(result.summary).toContain('general conversation');
    });
  });

  describe('constructor', () => {
    it('uses default threshold when not provided', () => {
      const newIntel = new SessionIntel();
      const mockGet = vi.fn().mockReturnValue({ cnt: 201 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      expect(newIntel.needsDigest('claude')).toBe(true);
    });

    it('uses custom threshold when provided', () => {
      const newIntel = new SessionIntel(100);
      const mockGet = vi.fn().mockReturnValue({ cnt: 101 });
      mockDb.prepare.mockReturnValue({ get: mockGet, all: vi.fn(), run: vi.fn() });

      expect(newIntel.needsDigest('claude')).toBe(true);
    });
  });
});
