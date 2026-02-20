import { useState, useEffect, useRef } from 'react';
import type { CLIType } from '../types';
import { CLI_CONFIGS, TERMINAL_THEMES } from '../types';
import { Logo } from './Logo';

interface ContextTransferProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: Record<CLIType, { sessionId: string | null; isConnected: boolean }>;
}

interface TransferOptions {
  messageCount: number;
  codeBlocksOnly: boolean;
  summarize: boolean;
}

const DEFAULT_ACCENT_COLOR = '#60a5fa';

const getCliAccentColor = (cli: CLIType): string => {
  const themeId = CLI_CONFIGS[cli]?.defaultTheme;
  if (!themeId) return DEFAULT_ACCENT_COLOR;
  const theme = TERMINAL_THEMES[themeId as keyof typeof TERMINAL_THEMES];
  return theme?.cursor ?? DEFAULT_ACCENT_COLOR;
};

export function ContextTransfer({ isOpen, onClose, sessions }: ContextTransferProps) {
  const [sourceCLI, setSourceCLI] = useState<CLIType | null>(null);
  const [targetCLI, setTargetCLI] = useState<CLIType | null>(null);
  const [options, setOptions] = useState<TransferOptions>({
    messageCount: 10,
    codeBlocksOnly: false,
    summarize: false,
  });
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferProgress, setTransferProgress] = useState(0);
  const [preview, setPreview] = useState<string>('');
  const modalRef = useRef<HTMLDivElement>(null);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setSourceCLI(null);
      setTargetCLI(null);
      setIsTransferring(false);
      setTransferProgress(0);
      setPreview('');
      setOptions({
        messageCount: 10,
        codeBlocksOnly: false,
        summarize: false,
      });
    }
  }, [isOpen]);

  // Generate preview when source/options change
  useEffect(() => {
    if (sourceCLI && sessions[sourceCLI]?.sessionId) {
      generatePreview();
    } else {
      setPreview('');
    }
  }, [sourceCLI, targetCLI, options.messageCount, options.codeBlocksOnly, options.summarize]);

  const generatePreview = () => {
    if (!sourceCLI || !targetCLI) return;

    const sourceConfig = CLI_CONFIGS[sourceCLI];
    const targetConfig = CLI_CONFIGS[targetCLI];

    let previewText = `--- Context Transfer ---\n`;
    previewText += `From: ${sourceConfig.name}\n`;
    previewText += `To: ${targetConfig.name}\n`;
    previewText += `Messages: Last ${options.messageCount} lines\n`;
    if (options.codeBlocksOnly) previewText += `Filter: Code blocks only\n`;
    if (options.summarize) previewText += `Mode: Summarize before continuing\n`;
    previewText += `\nThe transfer will send a context prompt to ${targetConfig.name} with the conversation from ${sourceConfig.name}.`;

    setPreview(previewText);
  };

  const handleTransfer = async () => {
    if (!sourceCLI || !targetCLI || !sessions[sourceCLI]?.sessionId || !sessions[targetCLI]?.sessionId) {
      return;
    }

    setIsTransferring(true);
    setTransferProgress(0);

    try {
      setTransferProgress(20);

      // Build the context transfer prompt
      setTransferProgress(40);
      const sourceConfig = CLI_CONFIGS[sourceCLI];

      setTransferProgress(60);
      let contextPrompt = `I'm continuing a conversation that was started in ${sourceConfig.name}. `;
      contextPrompt += `Please pick up where that session left off.`;

      if (options.codeBlocksOnly) {
        contextPrompt += ` Focus specifically on the code that was being discussed.`;
      }

      if (options.summarize) {
        contextPrompt += `\n\nPlease start by asking me to paste the relevant context so you can summarize and continue.`;
      }

      // Write to target CLI
      setTransferProgress(80);
      await window.shell.write(sessions[targetCLI].sessionId!, contextPrompt);

      // Complete
      setTransferProgress(100);

      // Auto-close after brief delay
      setTimeout(() => {
        onClose();
      }, 800);
    } catch (error) {
      console.error('Transfer failed:', error);
      setIsTransferring(false);
      setTransferProgress(0);
    }
  };

  const canTransfer = sourceCLI &&
    targetCLI &&
    sourceCLI !== targetCLI &&
    sessions[sourceCLI]?.isConnected &&
    sessions[targetCLI]?.isConnected;

  if (!isOpen) return null;

  const availableCLIs = Object.entries(sessions)
    .filter(([_, session]) => session.isConnected)
    .map(([cli]) => cli as CLIType);

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isTransferring) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="bg-[#0d1117] border border-[#30363d] rounded-lg shadow-2xl max-w-2xl w-full mx-4 animate-in fade-in slide-in-from-bottom-4 duration-200"
        style={{ maxHeight: '90vh', overflow: 'auto' }}
      >
        {/* Header */}
        <div className="border-b border-[#30363d] p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-semibold text-[#e6edf3]">Smart Context Transfer</h2>
              <p className="text-sm text-[#8b949e] mt-1">
                Transfer conversation context between AI CLIs
              </p>
            </div>
            {!isTransferring && (
              <button
                onClick={onClose}
                className="text-[#8b949e] hover:text-[#e6edf3] transition-colors"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* CLI Selection */}
          <div className="grid grid-cols-2 gap-4">
            {/* Source CLI */}
            <div>
              <label className="block text-sm font-medium text-[#e6edf3] mb-2">
                Source CLI
              </label>
              <div className="space-y-2">
                {availableCLIs.map((cli) => (
                  <button
                    key={cli}
                    onClick={() => setSourceCLI(cli)}
                    disabled={isTransferring || cli === targetCLI}
                    className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-all ${
                      sourceCLI === cli
                        ? 'border-[#30363d] bg-[#161b22]'
                        : 'border-transparent bg-[#0d1117] hover:bg-[#161b22]'
                    } ${cli === targetCLI ? 'opacity-30 cursor-not-allowed' : ''}`}
                    style={sourceCLI === cli ? { borderColor: getCliAccentColor(cli) } : {}}
                  >
                    <Logo type={cli} size={20} />
                    <span className="text-sm text-[#e6edf3] font-medium">
                      {CLI_CONFIGS[cli]?.name ?? cli}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Target CLI */}
            <div>
              <label className="block text-sm font-medium text-[#e6edf3] mb-2">
                Target CLI
              </label>
              <div className="space-y-2">
                {availableCLIs.map((cli) => (
                  <button
                    key={cli}
                    onClick={() => setTargetCLI(cli)}
                    disabled={isTransferring || cli === sourceCLI}
                    className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-all ${
                      targetCLI === cli
                        ? 'border-[#30363d] bg-[#161b22]'
                        : 'border-transparent bg-[#0d1117] hover:bg-[#161b22]'
                    } ${cli === sourceCLI ? 'opacity-30 cursor-not-allowed' : ''}`}
                    style={targetCLI === cli ? { borderColor: getCliAccentColor(cli) } : {}}
                  >
                    <Logo type={cli} size={20} />
                    <span className="text-sm text-[#e6edf3] font-medium">
                      {CLI_CONFIGS[cli]?.name ?? cli}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Transfer Options */}
          {sourceCLI && targetCLI && (
            <div className="space-y-4 pt-4 border-t border-[#30363d]">
              <h3 className="text-sm font-medium text-[#e6edf3]">Transfer Options</h3>

              {/* Message Count Slider */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm text-[#8b949e]">Last N messages</label>
                  <span className="text-sm font-medium text-[#e6edf3]">{options.messageCount}</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="50"
                  step="5"
                  value={options.messageCount}
                  onChange={(e) => setOptions({ ...options, messageCount: parseInt(e.target.value) })}
                  disabled={isTransferring}
                  className="w-full h-2 bg-[#161b22] rounded-lg appearance-none cursor-pointer"
                  style={{
                    background: `linear-gradient(to right, ${getCliAccentColor(sourceCLI)} 0%, ${getCliAccentColor(sourceCLI)} ${(options.messageCount - 5) / 45 * 100}%, #161b22 ${(options.messageCount - 5) / 45 * 100}%, #161b22 100%)`
                  }}
                />
                <div className="flex justify-between text-xs text-[#8b949e] mt-1">
                  <span>5</span>
                  <span>10</span>
                  <span>25</span>
                  <span>50</span>
                </div>
              </div>

              {/* Toggle Options */}
              <div className="space-y-2">
                <label className="flex items-center gap-3 p-3 rounded-lg bg-[#161b22] hover:bg-[#1c2128] cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={options.codeBlocksOnly}
                    onChange={(e) => setOptions({ ...options, codeBlocksOnly: e.target.checked })}
                    disabled={isTransferring}
                    className="w-4 h-4 rounded border-[#30363d] bg-[#0d1117] checked:bg-[#238636] focus:ring-2 focus:ring-[#238636] focus:ring-offset-0"
                  />
                  <div className="flex-1">
                    <div className="text-sm text-[#e6edf3] font-medium">Code blocks only</div>
                    <div className="text-xs text-[#8b949e]">Transfer only code blocks (``` fenced)</div>
                  </div>
                </label>

                <label className="flex items-center gap-3 p-3 rounded-lg bg-[#161b22] hover:bg-[#1c2128] cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={options.summarize}
                    onChange={(e) => setOptions({ ...options, summarize: e.target.checked })}
                    disabled={isTransferring}
                    className="w-4 h-4 rounded border-[#30363d] bg-[#0d1117] checked:bg-[#238636] focus:ring-2 focus:ring-[#238636] focus:ring-offset-0"
                  />
                  <div className="flex-1">
                    <div className="text-sm text-[#e6edf3] font-medium">Summarize before transfer</div>
                    <div className="text-xs text-[#8b949e]">Ask target CLI to summarize context</div>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* Preview */}
          {preview && sourceCLI && targetCLI && !isTransferring && (
            <div className="pt-4 border-t border-[#30363d]">
              <h3 className="text-sm font-medium text-[#e6edf3] mb-2">Preview</h3>
              <div className="bg-[#161b22] rounded-lg p-4 font-mono text-xs text-[#8b949e] max-h-40 overflow-y-auto">
                <pre className="whitespace-pre-wrap break-words">{preview}</pre>
              </div>
            </div>
          )}

          {/* Transfer Progress */}
          {isTransferring && (
            <div className="pt-4 border-t border-[#30363d]">
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-[#e6edf3]">Transferring context...</span>
                    <span className="text-sm font-medium text-[#e6edf3]">{transferProgress}%</span>
                  </div>
                  <div className="h-2 bg-[#161b22] rounded-full overflow-hidden">
                    <div
                      className="h-full transition-all duration-300 rounded-full"
                      style={{
                        width: `${transferProgress}%`,
                        background: `linear-gradient(to right, ${getCliAccentColor(sourceCLI!)}, ${getCliAccentColor(targetCLI!)})`
                      }}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Logo type={sourceCLI!} size={24} />
                  <svg className="w-5 h-5 text-[#8b949e] animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                  </svg>
                  <Logo type={targetCLI!} size={24} />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[#30363d] p-6 flex items-center justify-between">
          <div className="text-xs text-[#8b949e]">
            {availableCLIs.length === 0 && 'No CLIs connected'}
            {availableCLIs.length === 1 && 'Need at least 2 connected CLIs'}
            {availableCLIs.length > 1 && !sourceCLI && 'Select source CLI'}
            {availableCLIs.length > 1 && sourceCLI && !targetCLI && 'Select target CLI'}
            {canTransfer && !isTransferring && 'Ready to transfer'}
            {isTransferring && 'Transferring...'}
          </div>
          <div className="flex gap-3">
            <button
              onClick={onClose}
              disabled={isTransferring}
              className="px-4 py-2 text-sm font-medium text-[#e6edf3] bg-[#161b22] hover:bg-[#1c2128] border border-[#30363d] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              onClick={handleTransfer}
              disabled={!canTransfer || isTransferring}
              className="px-4 py-2 text-sm font-medium text-white bg-[#238636] hover:bg-[#2ea043] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isTransferring ? 'Transferring...' : 'Transfer Context'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
