import { describe, it, expect } from 'vitest';
import { isNoiseLine, extractResponseContent } from '../../electron/utils/response';

describe('isNoiseLine', () => {
  it('identifies empty lines as noise', () => {
    expect(isNoiseLine('')).toBe(true);
    expect(isNoiseLine('   ')).toBe(true);
  });

  it('identifies progress indicators as noise', () => {
    expect(isNoiseLine('⠋ Processing...')).toBe(true);
    expect(isNoiseLine('⠙ Loading...')).toBe(true);
  });

  it('identifies Claude-specific noise', () => {
    expect(isNoiseLine('> esc to interrupt')).toBe(true);
    expect(isNoiseLine('shift+tab for bypass')).toBe(true);
  });

  it('identifies Gemini noise', () => {
    expect(isNoiseLine('YOLO mode activated')).toBe(true);
    expect(isNoiseLine('ctrl+y to toggle YOLO')).toBe(true);
  });

  it('identifies Copilot noise', () => {
    expect(isNoiseLine('Confirm folder trust')).toBe(true);
    expect(isNoiseLine('Ctrl+c Exit')).toBe(true);
  });

  it('keeps substantial content lines', () => {
    expect(isNoiseLine('This is a meaningful response with actual content that should be kept')).toBe(false);
  });

  it('identifies short non-bullet lines as noise', () => {
    expect(isNoiseLine('OK')).toBe(true);
    expect(isNoiseLine('Yes')).toBe(true);
  });

  it('keeps short bullet continuation lines', () => {
    expect(isNoiseLine('• Item')).toBe(false);
    expect(isNoiseLine('- Item')).toBe(false);
  });
});

describe('extractResponseContent', () => {
  it('returns null for empty/noise-only output', () => {
    expect(extractResponseContent('⠋ Loading...\n⠙ Processing...', 'gemini')).toBe(null);
  });

  it('extracts bullet-point responses', () => {
    const output = '• This is a meaningful response that contains useful information for the user\n\n• Another bullet point with substantial content about coding';
    const result = extractResponseContent(output, 'gemini');
    expect(result).not.toBeNull();
    expect(result).toContain('meaningful response');
  });

  it('handles ANSI-laden input', () => {
    const output = '\x1b[31m• This is a colorful response with meaningful content for testing purposes\x1b[0m';
    const result = extractResponseContent(output, 'gemini');
    expect(result).not.toBeNull();
    expect(result).toContain('colorful response');
  });

  it('returns null for responses with too few words', () => {
    expect(extractResponseContent('OK done', 'gemini')).toBe(null);
  });
});
