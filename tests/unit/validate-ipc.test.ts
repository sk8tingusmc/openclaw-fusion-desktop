import { describe, it, expect } from 'vitest';
import {
  assertString,
  assertCLIType,
  assertPositiveInt,
  assertBoolean,
  assertStringArray,
  assertOptionalString,
} from '../../electron/utils/validate-ipc';

describe('assertString', () => {
  it('accepts valid strings', () => {
    expect(assertString('hello', 'test')).toBe('hello');
    expect(assertString('multi word string', 'test')).toBe('multi word string');
  });

  it('accepts empty string', () => {
    expect(assertString('', 'test')).toBe('');
  });

  it('rejects non-string types', () => {
    expect(() => assertString(123, 'test')).toThrow('test must be a string, got number');
    expect(() => assertString(true, 'test')).toThrow('test must be a string, got boolean');
    expect(() => assertString(null, 'test')).toThrow('test must be a string, got object');
    expect(() => assertString(undefined, 'test')).toThrow('test must be a string, got undefined');
    expect(() => assertString({}, 'test')).toThrow('test must be a string, got object');
    expect(() => assertString([], 'test')).toThrow('test must be a string, got object');
  });

  it('rejects strings exceeding max length', () => {
    const longString = 'a'.repeat(1025);
    expect(() => assertString(longString, 'test', 1024)).toThrow('test exceeds max length of 1024');
  });

  it('accepts strings at max length boundary', () => {
    const maxString = 'a'.repeat(1024);
    expect(assertString(maxString, 'test', 1024)).toBe(maxString);
  });

  it('uses default max length of 1024', () => {
    const longString = 'a'.repeat(1025);
    expect(() => assertString(longString, 'test')).toThrow('test exceeds max length of 1024');
  });
});

describe('assertCLIType', () => {
  it('accepts built-in CLI types', () => {
    expect(assertCLIType('claude')).toBe('claude');
    expect(assertCLIType('gemini')).toBe('gemini');
    expect(assertCLIType('codex')).toBe('codex');
    expect(assertCLIType('copilot')).toBe('copilot');
    expect(assertCLIType('qwen')).toBe('qwen');
    expect(assertCLIType('llm')).toBe('llm');
  });

  it('accepts custom CLI types matching ID pattern', () => {
    expect(assertCLIType('my-cli')).toBe('my-cli');
    expect(assertCLIType('custom_tool')).toBe('custom_tool');
    expect(assertCLIType('tool123')).toBe('tool123');
  });

  it('rejects empty string', () => {
    expect(() => assertCLIType('')).toThrow('Invalid CLI type: ""');
  });

  it('rejects types starting with number', () => {
    expect(() => assertCLIType('1tool')).toThrow('Invalid CLI type: "1tool"');
  });

  it('rejects types starting with hyphen', () => {
    expect(() => assertCLIType('-tool')).toThrow('Invalid CLI type: "-tool"');
  });

  it('rejects types containing uppercase', () => {
    expect(() => assertCLIType('MyTool')).toThrow('Invalid CLI type: "MyTool"');
  });

  it('rejects types containing spaces', () => {
    expect(() => assertCLIType('my tool')).toThrow('Invalid CLI type: "my tool"');
  });

  it('rejects non-string types', () => {
    expect(() => assertCLIType(123)).toThrow('cliType must be a string, got number');
  });

  it('rejects strings exceeding 64 characters', () => {
    const longType = 'a'.repeat(65);
    expect(() => assertCLIType(longType)).toThrow('cliType exceeds max length of 64');
  });
});

describe('assertPositiveInt', () => {
  it('accepts valid positive integers', () => {
    expect(assertPositiveInt(1, 'test')).toBe(1);
    expect(assertPositiveInt(100, 'test')).toBe(100);
    expect(assertPositiveInt(500, 'test')).toBe(500);
  });

  it('accepts integers at max boundary', () => {
    expect(assertPositiveInt(10000, 'test', 10000)).toBe(10000);
  });

  it('uses default max of 10000', () => {
    expect(assertPositiveInt(9999, 'test')).toBe(9999);
  });

  it('rejects zero', () => {
    expect(() => assertPositiveInt(0, 'test')).toThrow('test must be a positive integer (1-10000), got 0');
  });

  it('rejects negative integers', () => {
    expect(() => assertPositiveInt(-1, 'test')).toThrow('test must be a positive integer (1-10000), got -1');
  });

  it('rejects decimal numbers', () => {
    expect(() => assertPositiveInt(1.5, 'test')).toThrow('test must be a positive integer (1-10000), got 1.5');
  });

  it('rejects NaN', () => {
    expect(() => assertPositiveInt(NaN, 'test')).toThrow('test must be a positive integer (1-10000), got NaN');
  });

  it('rejects non-number types', () => {
    expect(() => assertPositiveInt('1', 'test')).toThrow('test must be a positive integer (1-10000), got 1');
    expect(() => assertPositiveInt(true, 'test')).toThrow('test must be a positive integer (1-10000), got true');
  });

  it('rejects integers over max', () => {
    expect(() => assertPositiveInt(10001, 'test', 10000)).toThrow('test must be a positive integer (1-10000), got 10001');
  });

  it('respects custom max value', () => {
    expect(assertPositiveInt(50, 'test', 100)).toBe(50);
    expect(() => assertPositiveInt(101, 'test', 100)).toThrow('test must be a positive integer (1-100), got 101');
  });
});

describe('assertBoolean', () => {
  it('accepts true', () => {
    expect(assertBoolean(true, 'test')).toBe(true);
  });

  it('accepts false', () => {
    expect(assertBoolean(false, 'test')).toBe(false);
  });

  it('rejects numeric zero', () => {
    expect(() => assertBoolean(0, 'test')).toThrow('test must be a boolean, got number');
  });

  it('rejects numeric one', () => {
    expect(() => assertBoolean(1, 'test')).toThrow('test must be a boolean, got number');
  });

  it('rejects string "true"', () => {
    expect(() => assertBoolean('true', 'test')).toThrow('test must be a boolean, got string');
  });

  it('rejects string "false"', () => {
    expect(() => assertBoolean('false', 'test')).toThrow('test must be a boolean, got string');
  });

  it('rejects null', () => {
    expect(() => assertBoolean(null, 'test')).toThrow('test must be a boolean, got object');
  });

  it('rejects undefined', () => {
    expect(() => assertBoolean(undefined, 'test')).toThrow('test must be a boolean, got undefined');
  });

  it('rejects objects', () => {
    expect(() => assertBoolean({}, 'test')).toThrow('test must be a boolean, got object');
  });

  it('rejects arrays', () => {
    expect(() => assertBoolean([], 'test')).toThrow('test must be a boolean, got object');
  });
});

describe('assertStringArray', () => {
  it('accepts valid string arrays', () => {
    expect(assertStringArray(['a', 'b', 'c'], 'test')).toEqual(['a', 'b', 'c']);
  });

  it('accepts empty array', () => {
    expect(assertStringArray([], 'test')).toEqual([]);
  });

  it('accepts array with empty strings', () => {
    expect(assertStringArray(['', 'hello', ''], 'test')).toEqual(['', 'hello', '']);
  });

  it('rejects non-array types', () => {
    expect(() => assertStringArray('not array', 'test')).toThrow('test must be an array, got string');
    expect(() => assertStringArray(123, 'test')).toThrow('test must be an array, got number');
    expect(() => assertStringArray({}, 'test')).toThrow('test must be an array, got object');
  });

  it('rejects array with non-string elements', () => {
    expect(() => assertStringArray(['a', 123, 'c'], 'test')).toThrow('test[1] must be a string, got number');
    expect(() => assertStringArray([true, 'b'], 'test')).toThrow('test[0] must be a string, got boolean');
    expect(() => assertStringArray(['a', null], 'test')).toThrow('test[1] must be a string, got object');
    expect(() => assertStringArray(['a', undefined], 'test')).toThrow('test[1] must be a string, got undefined');
  });

  it('rejects arrays exceeding max items', () => {
    const largeArray = new Array(101).fill('item');
    expect(() => assertStringArray(largeArray, 'test', 100)).toThrow('test exceeds max items of 100');
  });

  it('accepts arrays at max items boundary', () => {
    const maxArray = new Array(100).fill('item');
    expect(assertStringArray(maxArray, 'test', 100)).toEqual(maxArray);
  });

  it('uses default max items of 100', () => {
    const largeArray = new Array(101).fill('item');
    expect(() => assertStringArray(largeArray, 'test')).toThrow('test exceeds max items of 100');
  });
});

describe('assertOptionalString', () => {
  it('returns undefined for undefined input', () => {
    expect(assertOptionalString(undefined, 'test')).toBe(undefined);
  });

  it('returns undefined for null input', () => {
    expect(assertOptionalString(null, 'test')).toBe(undefined);
  });

  it('returns string for valid string input', () => {
    expect(assertOptionalString('hello', 'test')).toBe('hello');
  });

  it('accepts empty string', () => {
    expect(assertOptionalString('', 'test')).toBe('');
  });

  it('rejects non-string, non-null, non-undefined types', () => {
    expect(() => assertOptionalString(123, 'test')).toThrow('test must be a string, got number');
    expect(() => assertOptionalString(true, 'test')).toThrow('test must be a string, got boolean');
    expect(() => assertOptionalString({}, 'test')).toThrow('test must be a string, got object');
    expect(() => assertOptionalString([], 'test')).toThrow('test must be a string, got object');
  });

  it('rejects strings exceeding max length', () => {
    const longString = 'a'.repeat(1025);
    expect(() => assertOptionalString(longString, 'test', 1024)).toThrow('test exceeds max length of 1024');
  });

  it('accepts strings at max length boundary', () => {
    const maxString = 'a'.repeat(1024);
    expect(assertOptionalString(maxString, 'test', 1024)).toBe(maxString);
  });

  it('uses default max length of 1024', () => {
    const longString = 'a'.repeat(1025);
    expect(() => assertOptionalString(longString, 'test')).toThrow('test exceeds max length of 1024');
  });
});
