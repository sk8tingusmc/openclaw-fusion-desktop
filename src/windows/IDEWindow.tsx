import React, { useState, useEffect, useCallback } from 'react';
import { FileTree } from '../components/ide/FileTree';
import { CodeViewer } from '../components/ide/CodeViewer';
import { CLI_CONFIGS, type CLIType } from '../types';
import { Logo } from '../components/Logo';
import '../styles/ide.css';

interface OpenTab {
  path: string;
  name: string;
  isModified: boolean;
}

export const IDEWindow: React.FC = () => {
  const [selectedModel, setSelectedModel] = useState<CLIType | null>(null);
  const [rootPath, setRootPath] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [modifiedFiles, setModifiedFiles] = useState<Set<string>>(new Set());
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [isResizing, setIsResizing] = useState(false);

  // Fetch initial active CLI from main window and sync
  useEffect(() => {
    const fetchInitialState = async () => {
      try {
        // First check if main window has an active CLI
        const activeCli = await window.app?.getActiveCLI?.();
        if (activeCli) {
          setSelectedModel(activeCli as CLIType);
          const status = await window.ide.getSessionStatus();
          const modelStatus = status[activeCli as CLIType];
          if (modelStatus?.workingDir) {
            setRootPath(modelStatus.workingDir);
          }
          return;
        }

        // Fallback: find first active model from session status
        const status = await window.ide.getSessionStatus();
        const activeModel = Object.entries(status).find(
          ([_, s]) => s.active && s.workingDir
        );

        if (activeModel) {
          const [cliType, modelStatus] = activeModel as [CLIType, { active: boolean; workingDir: string | null }];
          setSelectedModel(cliType);
          setRootPath(modelStatus.workingDir);
        }
      } catch (err) {
        console.error('Failed to get initial session status:', err);
      }
    };

    fetchInitialState();
  }, []);

  // Listen for active CLI changes from main window
  useEffect(() => {
    if (!window.app?.onActiveCliChanged) return;

    const unsubscribe = window.app.onActiveCliChanged(async (cliType: string) => {
      const cli = cliType as CLIType;
      setSelectedModel(cli);

      try {
        const status = await window.ide.getSessionStatus();
        const modelStatus = status[cli];
        if (modelStatus?.workingDir) {
          setRootPath(modelStatus.workingDir);
          setOpenTabs([]);
          setActiveTab(null);
          setModifiedFiles(new Set());
        } else {
          setRootPath(null);
        }
      } catch (err) {
        console.error('Failed to get session status after CLI change:', err);
      }
    });

    return unsubscribe;
  }, []);

  // Listen for working directory changes
  useEffect(() => {
    const unsubscribe = window.ide.onWorkingDirChanged(({ cliType, workingDir }: { cliType: CLIType; workingDir: string | null }) => {
      if (cliType === selectedModel && workingDir !== rootPath) {
        setRootPath(workingDir);
        setOpenTabs([]);
        setActiveTab(null);
        setModifiedFiles(new Set());
      }
    });

    return unsubscribe;
  }, [selectedModel, rootPath]);

  // Watch for file changes
  useEffect(() => {
    if (!rootPath) return;

    window.ide.watchDirectory(rootPath).catch(console.error);

    const unsubscribe = window.ide.onFileChanged((changes: Array<{ type: string; path: string }>) => {
      setModifiedFiles((prev) => {
        const next = new Set(prev);
        changes.forEach((change) => {
          if (change.type === 'change' || change.type === 'add') {
            next.add(change.path);
          } else if (change.type === 'unlink') {
            next.delete(change.path);
          }
        });
        return next;
      });

      // Update tab modified status
      setOpenTabs(prev => prev.map(tab => ({
        ...tab,
        isModified: changes.some(c => tab.path.endsWith(c.path) && (c.type === 'change' || c.type === 'add'))
      })));
    });

    return () => {
      unsubscribe();
      window.ide.unwatchDirectory().catch(console.error);
    };
  }, [rootPath]);

  // Get display name for active CLI
  const activeCliConfig = selectedModel ? CLI_CONFIGS[selectedModel] : null;

  // Handle file selection - open in tab
  const handleFileSelect = useCallback((filePath: string, isNew: boolean = false) => {
    const fileName = filePath.split('/').pop() || filePath.split('\\').pop() || filePath;

    // Check if tab already exists
    const existingTab = openTabs.find(t => t.path === filePath);
    if (existingTab) {
      setActiveTab(filePath);
      return;
    }

    // Add new tab
    const newTab: OpenTab = {
      path: filePath,
      name: fileName,
      isModified: isNew
    };

    setOpenTabs(prev => [...prev, newTab]);
    setActiveTab(filePath);

    // Remove from modified set when viewing (unless it's new)
    if (rootPath && !isNew) {
      const relativePath = filePath.replace(`${rootPath}/`, '').replace(`${rootPath}\\`, '');
      setModifiedFiles((prev) => {
        const next = new Set(prev);
        next.delete(relativePath);
        return next;
      });
    }
  }, [openTabs, rootPath]);

  // Close tab
  const handleCloseTab = useCallback((tabPath: string, e?: React.MouseEvent) => {
    e?.stopPropagation();

    setOpenTabs(prev => {
      const newTabs = prev.filter(t => t.path !== tabPath);

      // If closing active tab, switch to another
      if (activeTab === tabPath && newTabs.length > 0) {
        const closedIndex = prev.findIndex(t => t.path === tabPath);
        const newActiveIndex = Math.min(closedIndex, newTabs.length - 1);
        setActiveTab(newTabs[newActiveIndex]?.path || null);
      } else if (newTabs.length === 0) {
        setActiveTab(null);
      }

      return newTabs;
    });
  }, [activeTab]);

  // Handle sidebar resize
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const newWidth = Math.max(180, Math.min(400, e.clientX));
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Get folder name from path
  const getFolderName = (path: string | null): string => {
    if (!path) return '';
    const parts = path.split(/[/\\]/);
    return parts[parts.length - 1] || path;
  };

  return (
    <div className="ide-window">
      {/* Header - matches main window style */}
      <header className="ide-header">
        <div className="header-left">
          <h1>IDE View</h1>
          {rootPath && (
            <span className="project-name" title={rootPath}>
              {getFolderName(rootPath)}
            </span>
          )}
        </div>
        <div className="header-center">
          <div className="active-cli-badge">
            {selectedModel && activeCliConfig ? (
              <>
                <Logo type={selectedModel} size={20} />
                <span className="cli-name">{activeCliConfig.name}</span>
                <span className="sync-label">Auto-synced</span>
              </>
            ) : (
              <span className="no-cli">No active CLI</span>
            )}
          </div>
        </div>
        <div className="header-right">
          {modifiedFiles.size > 0 && (
            <span className="modified-count">
              {modifiedFiles.size} changed
            </span>
          )}
        </div>
      </header>

      {/* Main content */}
      <div className="ide-content">
        {/* Sidebar - File Tree */}
        <aside className="ide-sidebar" style={{ width: sidebarWidth }}>
          {rootPath ? (
            <FileTree
              rootPath={rootPath}
              onFileSelect={handleFileSelect}
              selectedFile={activeTab}
              modifiedFiles={modifiedFiles}
            />
          ) : (
            <div className="no-project">
              <span className="message">
                {selectedModel
                  ? 'No working directory'
                  : 'Select a model'}
              </span>
            </div>
          )}
        </aside>

        {/* Resize handle */}
        <div
          className={`resize-handle ${isResizing ? 'active' : ''}`}
          onMouseDown={handleMouseDown}
        />

        {/* Main area */}
        <main className="ide-main">
          {/* Tabs */}
          {openTabs.length > 0 && (
            <div className="tabs-bar">
              {openTabs.map(tab => (
                <div
                  key={tab.path}
                  className={`tab ${activeTab === tab.path ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.path)}
                >
                  <span className="tab-name">{tab.name}</span>
                  {tab.isModified && <span className="tab-modified">●</span>}
                  <button
                    className="tab-close"
                    onClick={(e) => handleCloseTab(tab.path, e)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Code Viewer */}
          <CodeViewer
            filePath={activeTab}
            rootPath={rootPath || ''}
          />
        </main>
      </div>
    </div>
  );
};

export default IDEWindow;
