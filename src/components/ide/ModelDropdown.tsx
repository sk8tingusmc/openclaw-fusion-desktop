import React, { useState, useEffect, useRef } from 'react';
import { Logo } from '../Logo';
import { CLI_CONFIGS, type CLIType } from '../../types';

interface ModelSessionStatus {
  active: boolean;
  workingDir: string | null;
}

interface ModelDropdownProps {
  selectedModel: CLIType | null;
  onModelSelect: (model: CLIType) => void;
}

const CLI_ORDER = Object.keys(CLI_CONFIGS) as CLIType[];

const buildDefaultSessionStatus = (): Record<CLIType, ModelSessionStatus> => {
  const defaults: Record<CLIType, ModelSessionStatus> = {} as Record<CLIType, ModelSessionStatus>;
  for (const cliType of CLI_ORDER) {
    defaults[cliType] = { active: false, workingDir: null };
  }
  return defaults;
};

export const ModelDropdown: React.FC<ModelDropdownProps> = ({
  selectedModel,
  onModelSelect,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<Record<CLIType, ModelSessionStatus>>(() => buildDefaultSessionStatus());
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch initial session status
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const status = await window.ide.getSessionStatus();
        setSessionStatus({ ...buildDefaultSessionStatus(), ...status });
      } catch (err) {
        console.error('Failed to get session status:', err);
      }
    };

    fetchStatus();
  }, []);

  // Listen for session status changes from main window
  useEffect(() => {
    const unsubscribe = window.ide.onSessionStatusChanged((status: Record<CLIType, ModelSessionStatus>) => {
      setSessionStatus({ ...buildDefaultSessionStatus(), ...status });
    });

    return unsubscribe;
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Get display info for selected model
  const selectedConfig = selectedModel ? CLI_CONFIGS[selectedModel] : null;
  const selectedStatus = selectedModel ? sessionStatus[selectedModel] : null;

  // Count active models
  const activeCount = Object.values(sessionStatus).filter((s) => s.active).length;

  return (
    <div className="model-dropdown" ref={dropdownRef}>
      <button
        className="model-dropdown-trigger"
        onClick={() => setIsOpen(!isOpen)}
      >
        {selectedModel && selectedConfig ? (
          <>
            <Logo type={selectedModel} size={22} />
            <span className="model-name">{selectedConfig.name}</span>
            <span
              className={`status-dot ${selectedStatus?.active ? 'active' : 'inactive'}`}
            />
          </>
        ) : (
          <span className="placeholder">Select Model</span>
        )}
        <span className="dropdown-arrow">{isOpen ? '▲' : '▼'}</span>
      </button>

      {isOpen && (
        <div className="model-dropdown-menu">
          <div className="menu-header">
            <span>Models</span>
            <span className="active-count">{activeCount} active</span>
          </div>

          {CLI_ORDER.map((cliType) => {
            const config = CLI_CONFIGS[cliType];
            const status = sessionStatus[cliType] || { active: false, workingDir: null };

            return (
              <button
                key={cliType}
                className={`model-option ${selectedModel === cliType ? 'selected' : ''}`}
                onClick={() => {
                  onModelSelect(cliType);
                  setIsOpen(false);
                }}
              >
                <span
                  className={`status-dot ${status.active ? 'active' : 'inactive'}`}
                />
                <Logo type={cliType} size={20} />
                <span className="model-name">{config.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ModelDropdown;
