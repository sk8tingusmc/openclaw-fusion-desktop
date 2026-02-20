import { describe, it, expect } from 'vitest';
import { isPathSafe, isBinaryFile, getLanguage } from '../../electron/utils/paths';

describe('isPathSafe', () => {
  it('returns true for paths within root', () => {
    expect(isPathSafe('/home/user/project/src/file.ts', '/home/user/project')).toBe(true);
  });

  it('returns false for paths outside root', () => {
    expect(isPathSafe('/etc/passwd', '/home/user/project')).toBe(false);
  });

  it('returns false for directory traversal attempts', () => {
    expect(isPathSafe('/home/user/project/../../../etc/passwd', '/home/user/project')).toBe(false);
  });

  it('returns true for root path itself', () => {
    expect(isPathSafe('/home/user/project', '/home/user/project')).toBe(true);
  });

  it('returns false for paths that are prefixes but not children', () => {
    // /home/user/project-other is not inside /home/user/project
    expect(isPathSafe('/home/user/project-other/file.ts', '/home/user/project')).toBe(false);
  });
});

describe('isBinaryFile', () => {
  it('detects binary files with null bytes', () => {
    const buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00]);
    expect(isBinaryFile(buffer)).toBe(true);
  });

  it('identifies text files as non-binary', () => {
    const buffer = Buffer.from('Hello, World!\nThis is a text file.\n');
    expect(isBinaryFile(buffer)).toBe(false);
  });

  it('handles empty buffer', () => {
    const buffer = Buffer.alloc(0);
    // Division by zero in the ratio check — but checkLength would be 0
    // so the loop doesn't execute and nonText/0 = NaN which is not > 0.3
    expect(isBinaryFile(buffer)).toBe(false);
  });

  it('identifies files with high control character ratio as binary', () => {
    // Create buffer with >30% control characters
    const buf = Buffer.alloc(100);
    for (let i = 0; i < 100; i++) {
      buf[i] = i < 35 ? 1 : 65; // 35% control chars, rest are 'A'
    }
    expect(isBinaryFile(buf)).toBe(true);
  });
});

describe('getLanguage', () => {
  it('returns typescript for .ts files', () => {
    expect(getLanguage('src/main.ts')).toBe('typescript');
  });

  it('returns tsx for .tsx files', () => {
    expect(getLanguage('components/App.tsx')).toBe('tsx');
  });

  it('returns javascript for .js files', () => {
    expect(getLanguage('index.js')).toBe('javascript');
  });

  it('returns python for .py files', () => {
    expect(getLanguage('script.py')).toBe('python');
  });

  it('returns text for unknown extensions', () => {
    expect(getLanguage('file.xyz')).toBe('text');
  });

  it('handles uppercase extensions', () => {
    expect(getLanguage('FILE.TS')).toBe('typescript');
  });

  it('returns yaml for both .yaml and .yml', () => {
    expect(getLanguage('config.yaml')).toBe('yaml');
    expect(getLanguage('config.yml')).toBe('yaml');
  });
});
