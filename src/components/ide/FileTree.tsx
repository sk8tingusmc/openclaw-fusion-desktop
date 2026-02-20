import React, { useState, useEffect, useCallback, useRef } from 'react';

interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size?: number;
  modified?: number;
}

interface FileTreeProps {
  rootPath: string;
  onFileSelect: (filePath: string) => void;
  selectedFile: string | null;
  modifiedFiles: Set<string>;
}

interface TreeNode extends FileEntry {
  children?: TreeNode[];
  isExpanded?: boolean;
  isLoading?: boolean;
}

// File extension to icon mapping
const getFileIcon = (name: string, isDirectory: boolean): string => {
  if (isDirectory) return '\uD83D\uDCC1'; // folder

  const ext = name.split('.').pop()?.toLowerCase() || '';
  const iconMap: Record<string, string> = {
    ts: '\uD83D\uDFE6',      // blue square for TypeScript
    tsx: '\u269B\uFE0F',     // atom for React
    js: '\uD83D\uDFE8',      // yellow square for JavaScript
    jsx: '\u269B\uFE0F',     // atom for React
    json: '{ }',
    md: '\uD83D\uDCDD',      // memo
    css: '\uD83C\uDFA8',     // palette
    scss: '\uD83C\uDFA8',
    html: '\uD83C\uDF10',    // globe
    py: '\uD83D\uDC0D',      // snake
    rb: '\uD83D\uDC8E',      // gem
    go: '\uD83D\uDC39',      // hamster (gopher-ish)
    rs: '\u2699\uFE0F',      // gear
    java: '\u2615',          // coffee
    sh: '\uD83D\uDCBB',      // computer
    yml: '\u2699\uFE0F',
    yaml: '\u2699\uFE0F',
    env: '\uD83D\uDD12',     // lock
    gitignore: '\uD83D\uDEAB', // no entry
    dockerignore: '\uD83D\uDC33', // whale
  };

  return iconMap[ext] || '\uD83D\uDCC4'; // default file
};

const formatSize = (bytes?: number): string => {
  if (bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const FileTree: React.FC<FileTreeProps> = ({
  rootPath,
  onFileSelect,
  selectedFile,
  modifiedFiles,
}) => {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const expandedPaths = useRef<Set<string>>(new Set());
  const [refreshCounter, setRefreshCounter] = useState(0);

  // Load directory contents
  const loadDirectory = useCallback(async (dirPath: string): Promise<TreeNode[]> => {
    try {
      const fullPath = dirPath === '' ? rootPath : `${rootPath}/${dirPath}`;
      const entries = await window.ide.readDirectory(fullPath, rootPath);
      return entries.map((entry: FileEntry) => ({
        ...entry,
        isExpanded: expandedPaths.current.has(entry.path),
        children: entry.isDirectory ? undefined : undefined,
      }));
    } catch (err) {
      console.error('Failed to load directory:', err);
      return [];
    }
  }, [rootPath]);

  // Initial load and refresh on file changes
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const entries = await loadDirectory('');
        setTree(entries);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    };

    if (rootPath) {
      load();
    }
  }, [rootPath, loadDirectory, refreshCounter]);

  // Listen for file changes and refresh tree
  useEffect(() => {
    if (!rootPath) return;

    const unsubscribe = window.ide.onFileChanged((changes) => {
      // Refresh tree for any structural changes
      const hasStructuralChange = changes.some(c =>
        c.type === 'add' || c.type === 'unlink' || c.type === 'addDir' || c.type === 'unlinkDir'
      );

      if (hasStructuralChange) {
        // Small delay to let file system settle
        setTimeout(() => {
          setRefreshCounter(prev => prev + 1);
        }, 100);
      }
    });

    return unsubscribe;
  }, [rootPath]);

  // Toggle folder expansion
  const toggleExpand = useCallback(async (node: TreeNode, path: number[]) => {
    if (!node.isDirectory) {
      onFileSelect(`${rootPath}/${node.path}`);
      return;
    }

    const newTree = [...tree];
    let current: TreeNode[] = newTree;
    let target: TreeNode | null = null;

    for (let i = 0; i < path.length; i++) {
      if (i === path.length - 1) {
        target = current[path[i]];
      } else {
        current = current[path[i]].children || [];
      }
    }

    if (!target) return;

    if (target.isExpanded) {
      target.isExpanded = false;
      expandedPaths.current.delete(target.path);
    } else {
      target.isLoading = true;
      setTree([...newTree]);

      const children = await loadDirectory(target.path);
      target.children = children;
      target.isExpanded = true;
      target.isLoading = false;
      expandedPaths.current.add(target.path);
    }

    setTree([...newTree]);
  }, [tree, rootPath, loadDirectory, onFileSelect]);

  // Render tree node
  const renderNode = (node: TreeNode, path: number[], depth: number = 0): React.ReactNode => {
    const isSelected = selectedFile === `${rootPath}/${node.path}`;
    const isModified = modifiedFiles.has(node.path);
    const indent = depth * 16;

    return (
      <div key={node.path}>
        <div
          className={`file-tree-item ${isSelected ? 'selected' : ''} ${node.isDirectory ? 'directory' : 'file'}`}
          style={{ paddingLeft: `${indent + 8}px` }}
          onClick={() => toggleExpand(node, path)}
          title={`${node.path}${node.size ? ` (${formatSize(node.size)})` : ''}`}
        >
          <span className="expand-icon">
            {node.isDirectory && (
              node.isLoading ? '\u23F3' : (node.isExpanded ? '\u25BC' : '\u25B6')
            )}
          </span>
          <span className="file-icon">{getFileIcon(node.name, node.isDirectory)}</span>
          <span className="file-name">{node.name}</span>
          {isModified && <span className="modified-dot">\u25CF</span>}
          {node.isSymlink && <span className="symlink-badge">\u21D2</span>}
        </div>
        {node.isExpanded && node.children && (
          <div className="file-tree-children">
            {node.children.map((child, index) =>
              renderNode(child, [...path, index], depth + 1)
            )}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="file-tree loading">
        <div className="loading-spinner">Loading file tree...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="file-tree error">
        <div className="error-message">Error: {error}</div>
      </div>
    );
  }

  if (!rootPath) {
    return (
      <div className="file-tree empty">
        <div className="empty-message">No project directory selected</div>
      </div>
    );
  }

  // Get just the folder name from the path
  const folderName = rootPath.split(/[/\\]/).pop() || rootPath;

  return (
    <div className="file-tree">
      <div className="file-tree-header">
        <span className="root-name">{folderName}</span>
      </div>
      <div className="file-tree-content">
        {tree.map((node, index) => renderNode(node, [index], 0))}
      </div>
    </div>
  );
};

export default FileTree;
