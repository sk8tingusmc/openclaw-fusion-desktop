import { useState, useEffect } from 'react';
import { Logo } from './Logo';

interface AddCLIModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

// Legacy component - no longer used in multi-session mode
export function AddCLIModal({ isOpen, onClose, onSuccess }: AddCLIModalProps) {
  const addCLI = async (_cliType: string) => {};
  const setActiveCLI = (_cli: string) => {};
  const removeCLI = async (_cliType: string) => {};
  const [error, setError] = useState<string | null>(null);
  const [availableCLIs, setAvailableCLIs] = useState<Array<{ cliType: string; displayName: string; color: string; isBuiltin: boolean; installed?: boolean; enabled?: boolean; iconUrl?: string }>>([]);
  const [detecting, setDetecting] = useState<string | null>(null);
  const [uninstalling, setUninstalling] = useState<string | null>(null);

  // Load available CLIs when modal opens
  const refreshAvailableCLIs = () => {
    if (window.store?.getAvailableCLIs) {
      window.store.getAvailableCLIs().then(setAvailableCLIs).catch(console.error);
    }
  };

  useEffect(() => {
    if (isOpen) refreshAvailableCLIs();
  }, [isOpen]);

  const handleEnableCLI = async (cliType: string) => {
    setDetecting(cliType);
    setError(null);
    try {
      await window.store.setCLIEnabled(cliType, true);
      await addCLI(cliType);
      setActiveCLI(cliType as any);
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enable CLI');
    } finally {
      setDetecting(null);
    }
  };

  const handleInstallCLI = async (cliType: string) => {
    setDetecting(cliType);
    setError(null);
    try {
      const result = await window.store.detectAndInstall(cliType);
      if (result.found) {
        // Add the CLI to the session context so a tab appears
        await addCLI(cliType);
        setActiveCLI(cliType as any);
        onSuccess?.();
        onClose();
      } else {
        setError(result.error || `Failed to install ${cliType}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to install CLI');
    } finally {
      setDetecting(null);
    }
  };

  const handleUninstallCLI = async (cliType: string) => {
    setUninstalling(cliType);
    setError(null);
    try {
      await window.store.uninstallCLI(cliType);
      // Remove from session context (kills session, removes tab, switches active CLI)
      await removeCLI(cliType);
      // Refresh the list — CLI should now show as "Install" since it's uninstalled
      refreshAvailableCLIs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to uninstall CLI');
    } finally {
      setUninstalling(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      {/* Modal */}
      <div className="relative w-full max-w-lg bg-[#0d1117] border border-[#30363d] rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#30363d]">
          <h2 className="text-lg font-semibold text-[#e6edf3]">Add CLI</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-[#21262d] rounded transition-colors"
          >
            <svg className="w-5 h-5 text-[#8b949e]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="px-4 py-2 bg-red-900/20 border border-red-800/30 rounded text-sm text-red-400">
              {error}
            </div>
          )}
          {availableCLIs.length === 0 ? (
            <div className="text-center py-8 text-[#8b949e]">
              All CLIs are already enabled.
            </div>
          ) : (
            <div className="space-y-2">
              {availableCLIs.map((cli) => {
                const isDisabledInstalled = cli.installed && !cli.enabled;
                return (
                  <div
                    key={cli.cliType}
                    className="flex items-center justify-between p-3 bg-[#161b22] rounded-lg"
                  >
                    <div className="flex items-center gap-3">
                      <Logo type={cli.cliType} size={20} iconUrl={cli.iconUrl} />
                      <span className="text-[#e6edf3] font-medium">{cli.displayName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isDisabledInstalled && (
                        <button
                          onClick={() => handleUninstallCLI(cli.cliType)}
                          disabled={!!detecting || !!uninstalling}
                          className="px-3 py-1.5 bg-transparent text-red-400 border border-red-800/40 rounded hover:bg-red-900/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm"
                        >
                          {uninstalling === cli.cliType ? 'Uninstalling...' : 'Uninstall'}
                        </button>
                      )}
                      <button
                        onClick={() => isDisabledInstalled
                          ? handleEnableCLI(cli.cliType)
                          : handleInstallCLI(cli.cliType)
                        }
                        disabled={!!detecting || !!uninstalling}
                        className="px-3 py-1.5 bg-[#238636] text-white rounded hover:bg-[#2ea043] disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm"
                      >
                        {detecting === cli.cliType
                          ? (isDisabledInstalled ? 'Enabling...' : 'Installing...')
                          : (isDisabledInstalled ? 'Enable' : 'Install')
                        }
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
