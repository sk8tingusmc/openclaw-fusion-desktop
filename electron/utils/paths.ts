import { normalize, resolve, extname } from 'path';
import * as fs from 'fs';

function isWithinRoot(candidate: string, root: string): boolean {
  return candidate === root ||
    candidate.startsWith(root + '/') ||
    candidate.startsWith(root + '\\');
}

export function isPathSafe(filePath: string, rootPath: string): boolean {
  try {
    const normalizedFile = normalize(resolve(filePath));
    const normalizedRoot = normalize(resolve(rootPath));

    // Lexical check blocks direct "../" traversal.
    if (!isWithinRoot(normalizedFile, normalizedRoot)) {
      return false;
    }

    // Resolve symlinks when paths exist to prevent escapes via linked paths.
    // Fall back to lexical paths for non-existent files (for example new files).
    let realRoot = normalizedRoot;
    let realFile = normalizedFile;
    try { realRoot = normalize(fs.realpathSync.native(normalizedRoot)); } catch {}
    try { realFile = normalize(fs.realpathSync.native(normalizedFile)); } catch {}
    return isWithinRoot(realFile, realRoot);
  } catch {
    return false;
  }
}

// Check if file is binary
export function isBinaryFile(buffer: Buffer): boolean {
  // Check for null bytes in first 8KB
  const checkLength = Math.min(buffer.length, 8192);
  for (let i = 0; i < checkLength; i++) {
    if (buffer[i] === 0) return true;
  }
  // Check for high non-text ratio
  let nonText = 0;
  for (let i = 0; i < checkLength; i++) {
    const byte = buffer[i];
    if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) {
      nonText++;
    }
  }
  return nonText / checkLength > 0.3;
}

// Get language from file extension
export function getLanguage(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  const langMap: Record<string, string> = {
    '.ts': 'typescript',
    '.tsx': 'tsx',
    '.js': 'javascript',
    '.jsx': 'jsx',
    '.json': 'json',
    '.md': 'markdown',
    '.css': 'css',
    '.scss': 'scss',
    '.html': 'html',
    '.xml': 'xml',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.py': 'python',
    '.rb': 'ruby',
    '.go': 'go',
    '.rs': 'rust',
    '.java': 'java',
    '.c': 'c',
    '.cpp': 'cpp',
    '.sh': 'bash',
    '.sql': 'sql',
    '.graphql': 'graphql',
    '.vue': 'vue',
  };
  return langMap[ext] || 'text';
}
