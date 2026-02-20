import { describe, it, expect } from 'vitest';
import {
  validateModelName,
  validatePackageName,
  validateCLIId,
  validateShellCommand,
  validateIconDataUrl,
} from '../../electron/utils/sanitize';

describe('validateModelName', () => {
  it('accepts valid model names', () => {
    expect(validateModelName('llama3')).toBe('llama3');
    expect(validateModelName('phi3')).toBe('phi3');
    expect(validateModelName('gemma:2b')).toBe('gemma:2b');
    expect(validateModelName('codellama:13b')).toBe('codellama:13b');
    expect(validateModelName('deepseek-r1')).toBe('deepseek-r1');
  });

  it('trims whitespace', () => {
    expect(validateModelName('  llama3  ')).toBe('llama3');
  });

  it('accepts model names with slashes', () => {
    expect(validateModelName('vendor/model')).toBe('vendor/model');
  });

  it('accepts model names with underscores and dots', () => {
    expect(validateModelName('model_v1.5')).toBe('model_v1.5');
  });

  it('rejects empty string', () => {
    expect(() => validateModelName('')).toThrow('Invalid model name: must be 1-128 characters');
  });

  it('rejects whitespace-only string', () => {
    expect(() => validateModelName('   ')).toThrow('Invalid model name: must be 1-128 characters');
  });

  it('rejects names longer than 128 characters', () => {
    const longName = 'a'.repeat(129);
    expect(() => validateModelName(longName)).toThrow('Invalid model name: must be 1-128 characters');
  });

  it('rejects names starting with dot', () => {
    expect(() => validateModelName('.model')).toThrow('contains disallowed characters');
  });

  it('rejects names containing semicolons', () => {
    expect(() => validateModelName('llama;rm -rf')).toThrow('contains disallowed characters');
  });

  it('rejects names containing pipes', () => {
    expect(() => validateModelName('llama|cat /etc/passwd')).toThrow('contains disallowed characters');
  });

  it('rejects names containing backticks', () => {
    expect(() => validateModelName('llama`whoami`')).toThrow('contains disallowed characters');
  });

  it('rejects names containing spaces', () => {
    expect(() => validateModelName('llama 3')).toThrow('contains disallowed characters');
  });

  it('rejects names containing single quotes', () => {
    expect(() => validateModelName("llama'3")).toThrow('contains disallowed characters');
  });

  it('rejects names containing double quotes', () => {
    expect(() => validateModelName('llama"3')).toThrow('contains disallowed characters');
  });
});

describe('validatePackageName', () => {
  it('accepts valid package names', () => {
    expect(validatePackageName('@google/gemini-cli')).toBe('@google/gemini-cli');
    expect(validatePackageName('@openai/codex')).toBe('@openai/codex');
    expect(validatePackageName('claude')).toBe('claude');
  });

  it('trims whitespace', () => {
    expect(validatePackageName('  @google/gemini-cli  ')).toBe('@google/gemini-cli');
  });

  it('accepts package names with underscores and dots', () => {
    expect(validatePackageName('my_package.test')).toBe('my_package.test');
  });

  it('rejects empty string', () => {
    expect(() => validatePackageName('')).toThrow('Invalid package name: must be 1-214 characters');
  });

  it('rejects whitespace-only string', () => {
    expect(() => validatePackageName('   ')).toThrow('Invalid package name: must be 1-214 characters');
  });

  it('rejects names longer than 214 characters', () => {
    const longName = 'a'.repeat(215);
    expect(() => validatePackageName(longName)).toThrow('Invalid package name: must be 1-214 characters');
  });

  it('rejects names containing semicolons', () => {
    expect(() => validatePackageName('package;rm -rf')).toThrow('contains disallowed characters');
  });

  it('rejects names starting with hyphen', () => {
    expect(() => validatePackageName('-package')).toThrow('contains disallowed characters');
  });

  it('rejects names containing pipes', () => {
    expect(() => validatePackageName('package|cat')).toThrow('contains disallowed characters');
  });

  it('rejects names containing backticks', () => {
    expect(() => validatePackageName('package`whoami`')).toThrow('contains disallowed characters');
  });
});

describe('validateCLIId', () => {
  it('accepts valid CLI IDs', () => {
    expect(validateCLIId('claude')).toBe('claude');
    expect(validateCLIId('my-cli')).toBe('my-cli');
    expect(validateCLIId('test_tool')).toBe('test_tool');
  });

  it('trims whitespace', () => {
    expect(validateCLIId('  claude  ')).toBe('claude');
  });

  it('accepts IDs with hyphens and underscores', () => {
    expect(validateCLIId('my-custom_tool')).toBe('my-custom_tool');
  });

  it('rejects empty string', () => {
    expect(() => validateCLIId('')).toThrow('Invalid CLI ID: must be 1-64 characters');
  });

  it('rejects whitespace-only string', () => {
    expect(() => validateCLIId('   ')).toThrow('Invalid CLI ID: must be 1-64 characters');
  });

  it('rejects IDs longer than 64 characters', () => {
    const longId = 'a'.repeat(65);
    expect(() => validateCLIId(longId)).toThrow('Invalid CLI ID: must be 1-64 characters');
  });

  it('rejects IDs starting with number', () => {
    expect(() => validateCLIId('1tool')).toThrow('must start with a letter');
  });

  it('rejects IDs starting with hyphen', () => {
    expect(() => validateCLIId('-tool')).toThrow('must start with a letter');
  });

  it('rejects IDs containing uppercase letters', () => {
    expect(() => validateCLIId('MyTool')).toThrow('must start with a letter and contain only lowercase');
  });

  it('rejects IDs containing spaces', () => {
    expect(() => validateCLIId('my tool')).toThrow('must start with a letter');
  });

  it('rejects IDs containing semicolons', () => {
    expect(() => validateCLIId('tool;rm')).toThrow('must start with a letter');
  });
});

describe('validateShellCommand', () => {
  it('accepts valid shell commands', () => {
    expect(validateShellCommand('grok')).toBe('grok');
    expect(validateShellCommand('my-cli --flag')).toBe('my-cli --flag');
    expect(validateShellCommand('aider --auto')).toBe('aider --auto');
  });

  it('trims whitespace', () => {
    expect(validateShellCommand('  grok  ')).toBe('grok');
  });

  it('accepts commands with hyphens and flags', () => {
    expect(validateShellCommand('ollama run llama3 --verbose')).toBe('ollama run llama3 --verbose');
  });

  it('rejects empty string', () => {
    expect(() => validateShellCommand('')).toThrow('Invalid shell command: must be 1-1024 characters');
  });

  it('rejects whitespace-only string', () => {
    expect(() => validateShellCommand('   ')).toThrow('Invalid shell command: must be 1-1024 characters');
  });

  it('rejects commands longer than 1024 characters', () => {
    const longCmd = 'a'.repeat(1025);
    expect(() => validateShellCommand(longCmd)).toThrow('Invalid shell command: must be 1-1024 characters');
  });

  it('rejects commands containing semicolons', () => {
    expect(() => validateShellCommand('grok; rm -rf /')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing pipes', () => {
    expect(() => validateShellCommand('grok | cat /etc/passwd')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing ampersands', () => {
    expect(() => validateShellCommand('grok & malicious')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing backticks', () => {
    expect(() => validateShellCommand('grok `whoami`')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing dollar signs', () => {
    expect(() => validateShellCommand('grok $USER')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing parentheses', () => {
    expect(() => validateShellCommand('grok $(whoami)')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing curly braces', () => {
    expect(() => validateShellCommand('grok {1..10}')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing less-than', () => {
    expect(() => validateShellCommand('grok < input.txt')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing greater-than', () => {
    expect(() => validateShellCommand('grok > output.txt')).toThrow('contains dangerous characters');
  });

  it('rejects commands containing newlines', () => {
    expect(() => validateShellCommand('grok\nwhoami')).toThrow('contains control characters');
  });

  it('rejects commands containing tabs', () => {
    expect(() => validateShellCommand('grok\t--flag')).toThrow('contains control characters');
  });
});

describe('validateIconDataUrl', () => {
  it('accepts valid PNG data URL', () => {
    const pngData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBgA8M6wAAAABJRU5ErkJggg==';
    expect(validateIconDataUrl(pngData)).toBe(pngData);
  });

  it('rejects empty values', () => {
    expect(() => validateIconDataUrl('   ')).toThrow('cannot be empty');
  });

  it('rejects non-data URLs', () => {
    expect(() => validateIconDataUrl('https://example.com/icon.png')).toThrow('only base64-encoded image data URLs are allowed');
  });

  it('rejects javascript URLs', () => {
    expect(() => validateIconDataUrl('javascript:alert(1)')).toThrow('only base64-encoded image data URLs are allowed');
  });

  it('rejects unsupported mime types', () => {
    expect(() => validateIconDataUrl('data:text/html;base64,PGgxPkhlbGxvPC9oMT4=')).toThrow('only base64-encoded image data URLs are allowed');
  });
});
