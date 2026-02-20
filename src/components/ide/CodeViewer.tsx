import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Highlight, themes } from 'prism-react-renderer';

interface FileContent {
  content: string | null;
  error: string | null;
  size: number;
  language: string;
  lineCount: number;
  modified: number;
}

interface CodeViewerProps {
  filePath: string | null;
  rootPath: string;
  onFileChange?: () => void;
}

interface DiffLine {
  type: 'unchanged' | 'added' | 'removed';
  content: string;
  lineNumber?: number;
}

// Simple diff algorithm - computes line-by-line diff
function computeDiff(oldContent: string, newContent: string): DiffLine[] {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');

  // Simple LCS-based diff
  const lcs: number[][] = [];
  for (let i = 0; i <= oldLines.length; i++) {
    lcs[i] = [];
    for (let j = 0; j <= newLines.length; j++) {
      if (i === 0 || j === 0) {
        lcs[i][j] = 0;
      } else if (oldLines[i - 1] === newLines[j - 1]) {
        lcs[i][j] = lcs[i - 1][j - 1] + 1;
      } else {
        lcs[i][j] = Math.max(lcs[i - 1][j], lcs[i][j - 1]);
      }
    }
  }

  // Backtrack to find diff
  let i = oldLines.length;
  let j = newLines.length;
  const result: DiffLine[] = [];

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      result.unshift({ type: 'unchanged', content: newLines[j - 1], lineNumber: j });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || lcs[i][j - 1] >= lcs[i - 1][j])) {
      result.unshift({ type: 'added', content: newLines[j - 1], lineNumber: j });
      j--;
    } else if (i > 0) {
      result.unshift({ type: 'removed', content: oldLines[i - 1] });
      i--;
    }
  }

  return result;
}

// Map our language names to Prism language names
const languageMap: Record<string, string> = {
  typescript: 'typescript',
  tsx: 'tsx',
  javascript: 'javascript',
  jsx: 'jsx',
  json: 'json',
  markdown: 'markdown',
  css: 'css',
  scss: 'scss',
  html: 'markup',
  xml: 'markup',
  yaml: 'yaml',
  python: 'python',
  ruby: 'ruby',
  go: 'go',
  rust: 'rust',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  bash: 'bash',
  sql: 'sql',
  graphql: 'graphql',
  vue: 'markup',
  text: 'text',
  binary: 'text',
};

const formatSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDate = (timestamp: number): string => {
  return new Date(timestamp).toLocaleString();
};

export const CodeViewer: React.FC<CodeViewerProps> = ({
  filePath,
  rootPath,
  onFileChange,
}) => {
  const [fileContent, setFileContent] = useState<FileContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const lastScrollTop = useRef(0);

  // Diff state
  const [diffLines, setDiffLines] = useState<DiffLine[] | null>(null);
  const [showingDiff, setShowingDiff] = useState(false);
  const previousContentRef = useRef<string | null>(null);
  const diffTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Load file content
  const loadFile = useCallback(async (showSpinner: boolean = false, isRefresh: boolean = false) => {
    if (!filePath || !rootPath) {
      setFileContent(null);
      return;
    }

    if (showSpinner) {
      setLoading(true);
    }
    setError(null);

    try {
      const content = await window.ide.readFile(filePath, rootPath);

      // If this is a refresh and we have previous content, compute diff
      if (isRefresh && previousContentRef.current !== null && content.content !== null) {
        const oldContent = previousContentRef.current;
        const newContent = content.content;

        if (oldContent !== newContent) {
          // Compute and show diff
          const diff = computeDiff(oldContent, newContent);
          setDiffLines(diff);
          setShowingDiff(true);

          // Clear any existing timeout
          if (diffTimeoutRef.current) {
            clearTimeout(diffTimeoutRef.current);
          }

          // After 3 seconds, hide diff and show normal view
          diffTimeoutRef.current = setTimeout(() => {
            setShowingDiff(false);
            setDiffLines(null);
          }, 3000);
        }
      }

      // Store current content for future diffs
      previousContentRef.current = content.content;
      setFileContent(content);

      if (onFileChange) {
        onFileChange();
      }
    } catch (err) {
      setError((err as Error).message);
      setFileContent(null);
    } finally {
      setLoading(false);
    }
  }, [filePath, rootPath, onFileChange]);

  // Initial load when file changes
  useEffect(() => {
    previousContentRef.current = null;
    setDiffLines(null);
    setShowingDiff(false);
    loadFile(true, false);
  }, [filePath, rootPath]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (diffTimeoutRef.current) {
        clearTimeout(diffTimeoutRef.current);
      }
    };
  }, []);

  // Listen for file changes and reload content live
  useEffect(() => {
    if (!filePath || !rootPath) return;

    const unsubscribe = window.ide.onFileChanged((changes) => {
      const relativePath = filePath.replace(rootPath, '').replace(/^[/\\]/, '');

      const wasChanged = changes.some(c =>
        c.type === 'change' &&
        (c.path === relativePath || relativePath.endsWith(c.path) || c.path.endsWith(relativePath))
      );

      if (wasChanged) {
        loadFile(false, true); // isRefresh = true to trigger diff
      }
    });

    return unsubscribe;
  }, [filePath, rootPath, loadFile]);

  // Handle scroll to track if user is at bottom
  const handleScroll = () => {
    if (!containerRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
    const isAtBottom = scrollTop + clientHeight >= scrollHeight - 50;

    if (scrollTop < lastScrollTop.current && !isAtBottom) {
      setAutoScroll(false);
    }

    if (isAtBottom) {
      setAutoScroll(true);
    }

    lastScrollTop.current = scrollTop;
  };

  // Auto-scroll when content changes (if enabled)
  useEffect(() => {
    if (autoScroll && containerRef.current && fileContent?.content) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [fileContent?.content, autoScroll]);

  // No file selected
  if (!filePath) {
    return (
      <div className="code-viewer empty">
        <div className="empty-message">
          <span className="icon">📄</span>
          <span>Select a file to view</span>
        </div>
      </div>
    );
  }

  // Loading
  if (loading) {
    return (
      <div className="code-viewer loading">
        <div className="loading-spinner">Loading file...</div>
      </div>
    );
  }

  // Error
  if (error) {
    return (
      <div className="code-viewer error">
        <div className="error-message">
          <span className="icon">⚠️</span>
          <span>Error: {error}</span>
        </div>
      </div>
    );
  }

  // File content loaded
  if (!fileContent) {
    return (
      <div className="code-viewer empty">
        <div className="empty-message">No content</div>
      </div>
    );
  }

  // File too large or binary
  if (fileContent.error) {
    return (
      <div className="code-viewer file-error">
        <div className="file-header">
          <span className="file-name">{filePath.split('/').pop()}</span>
          <span className="file-info">{formatSize(fileContent.size)}</span>
        </div>
        <div className="file-error-content">
          <span className="icon">
            {fileContent.language === 'binary' ? '🔒' : '📦'}
          </span>
          <span className="message">{fileContent.error}</span>
          {fileContent.size > 0 && (
            <span className="size-info">File size: {formatSize(fileContent.size)}</span>
          )}
        </div>
      </div>
    );
  }

  const prismLanguage = languageMap[fileContent.language] || 'text';
  const fileName = filePath.split('/').pop() || filePath;

  // Render diff view
  if (showingDiff && diffLines) {
    return (
      <div className="code-viewer">
        <div className="file-header diff-header">
          <div className="file-info-left">
            <span className="file-name">{fileName}</span>
            <span className="diff-badge">CHANGED</span>
          </div>
          <div className="file-info-right">
            <span className="diff-stats">
              <span className="diff-added">+{diffLines.filter(l => l.type === 'added').length}</span>
              <span className="diff-removed">-{diffLines.filter(l => l.type === 'removed').length}</span>
            </span>
          </div>
        </div>

        <div className="code-content diff-content" ref={containerRef} onScroll={handleScroll}>
          <pre style={{ margin: 0, background: 'transparent' }}>
            {diffLines.map((line, i) => (
              <div
                key={i}
                className={`code-line diff-line diff-${line.type}`}
              >
                <span className="line-number diff-symbol">
                  {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                </span>
                <span className="line-content">{line.content || ' '}</span>
              </div>
            ))}
          </pre>
        </div>
      </div>
    );
  }

  return (
    <div className="code-viewer">
      <div className="file-header">
        <div className="file-info-left">
          <span className="file-name">{fileName}</span>
          <span className="file-language">{fileContent.language}</span>
        </div>
        <div className="file-info-right">
          <span className="file-lines">{fileContent.lineCount} lines</span>
          <span className="file-size">{formatSize(fileContent.size)}</span>
          <span className="file-modified" title={formatDate(fileContent.modified)}>
            {new Date(fileContent.modified).toLocaleTimeString()}
          </span>
        </div>
      </div>

      <div
        className="code-content"
        ref={containerRef}
        onScroll={handleScroll}
      >
        <Highlight
          theme={themes.vsDark}
          code={fileContent.content || ''}
          language={prismLanguage as any}
        >
          {({ className, style, tokens, getLineProps, getTokenProps }) => (
            <pre className={className} style={{ ...style, margin: 0, background: 'transparent' }}>
              {tokens.map((line, i) => (
                <div key={i} {...getLineProps({ line })} className="code-line">
                  <span className="line-number">{i + 1}</span>
                  <span className="line-content">
                    {line.map((token, key) => (
                      <span key={key} {...getTokenProps({ token })} />
                    ))}
                  </span>
                </div>
              ))}
            </pre>
          )}
        </Highlight>
      </div>

      {!autoScroll && (
        <button
          className="scroll-to-bottom"
          onClick={() => {
            if (containerRef.current) {
              containerRef.current.scrollTop = containerRef.current.scrollHeight;
              setAutoScroll(true);
            }
          }}
          title="Scroll to bottom"
        >
          ↓
        </button>
      )}
    </div>
  );
};

export default CodeViewer;
