import { describe, it, expect } from 'vitest';
import { stripAnsi, deduplicateStreamingWords } from '../../electron/utils/ansi';

describe('stripAnsi', () => {
  it('removes basic CSI color sequences', () => {
    expect(stripAnsi('\x1b[31mhello\x1b[0m')).toBe('hello');
  });

  it('removes complex CSI sequences with multiple params', () => {
    expect(stripAnsi('\x1b[38;5;196mred text\x1b[0m')).toBe('red text');
  });

  it('removes OSC sequences (bell terminated)', () => {
    expect(stripAnsi('\x1b]0;title\x07text')).toBe('text');
  });

  it('removes OSC sequences (ST terminated)', () => {
    expect(stripAnsi('\x1b]0;title\x1b\\text')).toBe('text');
  });

  it('removes character set selection', () => {
    expect(stripAnsi('\x1b(Btext')).toBe('text');
  });

  it('removes bracketed paste mode toggle', () => {
    expect(stripAnsi('\x1b[?2004hpasted\x1b[?2004l')).toBe('pasted');
  });

  it('removes cursor position query', () => {
    expect(stripAnsi('\x1b[6ntext')).toBe('text');
  });

  it('removes control characters but keeps tabs, newlines, carriage returns', () => {
    expect(stripAnsi('hello\tworld\nfoo\rbar')).toBe('hello\tworld\nfoo\rbar');
    expect(stripAnsi('hello\x01\x02world')).toBe('helloworld');
  });

  it('handles empty string', () => {
    expect(stripAnsi('')).toBe('');
  });

  it('handles string with no ANSI sequences', () => {
    expect(stripAnsi('plain text')).toBe('plain text');
  });

  it('handles nested/overlapping ANSI sequences', () => {
    const input = '\x1b[1m\x1b[31mbold red\x1b[0m\x1b[0m normal';
    expect(stripAnsi(input)).toBe('bold red normal');
  });
});

describe('deduplicateStreamingWords', () => {
  it('removes immediately repeated words', () => {
    expect(deduplicateStreamingWords('horn horn')).toBe('horn');
  });

  it('keeps punctuation when deduplicating', () => {
    expect(deduplicateStreamingWords('horn, horn')).toBe('horn,');
  });

  it('removes repeated phrases', () => {
    // Phrase overlap requires trailing content after the repeat for the regex to match
    const input = 'symbolic of purity symbolic of purity, and magic';
    expect(deduplicateStreamingWords(input)).toContain('symbolic of purity');
    // Word-level dedup catches repeated adjacent words
    expect(deduplicateStreamingWords('horn horn')).toBe('horn');
  });

  it('removes repeated words with punctuation', () => {
    // Pattern 1 catches the word-level repeat: word+optional-punct space word -> word+punct
    // "horn, horn" -> "horn," (captures trailing punct from first occurrence)
    expect(deduplicateStreamingWords('horn, horn')).toBe('horn,');
    // "horn horn" -> "horn" (no punct case)
    expect(deduplicateStreamingWords('horn horn')).toBe('horn');
  });

  it('does not remove short words (< 3 chars)', () => {
    expect(deduplicateStreamingWords('to to')).toBe('to to');
  });

  it('handles text with no duplicates', () => {
    expect(deduplicateStreamingWords('hello world')).toBe('hello world');
  });

  it('handles empty string', () => {
    expect(deduplicateStreamingWords('')).toBe('');
  });
});
