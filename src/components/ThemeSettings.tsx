import { useState, useEffect, useCallback } from 'react';
import { TERMINAL_THEMES, CLI_CONFIGS, type CLIType } from '../types';
import { useSession } from '../contexts/SessionContext';
import { Logo } from './Logo';

interface CustomTheme {
  background: string;
  foreground: string;
  cursor: string;
}

interface ThemeSettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

type ThemeId = keyof typeof TERMINAL_THEMES;

const BRAND_THEME_NAMES: Record<string, string> = {
  claude: 'Claude Blue',
  gemini: 'Gemini Purple',
  codex: 'Codex Green',
  copilot: 'Copilot Orange',
  qwen: 'Qwen Pink',
  llm: 'Local LLM Emerald',
  openclaw: 'OpenClaw Cyan',
  nanoclaw: 'NanoClaw Lime',
};

function isThemeId(themeId: string): themeId is ThemeId {
  return themeId in TERMINAL_THEMES;
}

function toThemeEntry(themeId: ThemeId, name: string) {
  return { id: themeId, name, ...TERMINAL_THEMES[themeId] };
}

const PRESET_THEMES = [
  ...Object.values(CLI_CONFIGS)
    .map((config) => config.defaultTheme)
    .filter((themeId, index, list) => list.indexOf(themeId) === index)
    .filter(isThemeId)
    .map((themeId) => toThemeEntry(themeId, BRAND_THEME_NAMES[themeId] ?? themeId)),
  toThemeEntry('dracula', 'Dracula'),
  toThemeEntry('monokai', 'Monokai'),
  toThemeEntry('solarized-dark', 'Solarized Dark'),
  toThemeEntry('nord', 'Nord'),
  toThemeEntry('gruvbox', 'Gruvbox Dark'),
  toThemeEntry('one-dark', 'One Dark'),
];

export function ThemeSettings({ isOpen, onClose }: ThemeSettingsProps) {
  const { state, setTheme } = useSession();
  const visibleCLIs = state.sessionOrder;
  const [selectedCLI, setSelectedCLI] = useState<CLIType>('' as CLIType);
  const [customThemes, setCustomThemes] = useState<Record<string, CustomTheme>>({});
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [newThemeName, setNewThemeName] = useState('');
  const [newThemeColors, setNewThemeColors] = useState<CustomTheme>({
    background: '#1a1a2e',
    foreground: '#ffffff',
    cursor: '#ffffff',
  });

  // Load custom themes on mount
  useEffect(() => {
    if (isOpen && window.store) {
      window.store.getCustomThemes().then(setCustomThemes);
    }
  }, [isOpen]);

  // Default selectedCLI to first visible CLI
  const effectiveCLI = (selectedCLI && state.sessions[selectedCLI]) ? selectedCLI : visibleCLIs[0] || '' as CLIType;

  // Get current theme for selected CLI
  const currentTheme = state.sessions[effectiveCLI]?.theme || CLI_CONFIGS[effectiveCLI]?.defaultTheme || 'claude';

  const handleSelectTheme = useCallback(
    async (themeId: string) => {
      if (!effectiveCLI) return;
      // If selecting the default theme, pass null to clear override
      const themeToSet = themeId === CLI_CONFIGS[effectiveCLI]?.defaultTheme ? null : themeId;
      await setTheme(effectiveCLI, themeToSet);
    },
    [effectiveCLI, setTheme]
  );

  const handleResetToDefault = useCallback(async () => {
    if (!effectiveCLI) return;
    await setTheme(effectiveCLI, null);
  }, [effectiveCLI, setTheme]);

  const handleSaveCustomTheme = useCallback(async () => {
    if (!newThemeName.trim()) return;

    const themeId = `custom-${newThemeName.toLowerCase().replace(/\s+/g, '-')}`;
    if (window.store) {
      const updated = await window.store.setCustomTheme(themeId, newThemeColors);
      setCustomThemes(updated);
    }
    setShowCustomForm(false);
    setNewThemeName('');
    handleSelectTheme(themeId);
  }, [newThemeName, newThemeColors, handleSelectTheme]);

  const handleDeleteCustomTheme = useCallback(async (themeId: string) => {
    if (window.store) {
      const updated = await window.store.deleteCustomTheme(themeId);
      setCustomThemes(updated);
      // If the deleted theme was selected, reset to default
      if (currentTheme === themeId && effectiveCLI) {
        await setTheme(effectiveCLI, null);
      }
    }
  }, [currentTheme, effectiveCLI, setTheme]);

  if (!isOpen) return null;

  const allThemes = [
    ...PRESET_THEMES,
    ...Object.entries(customThemes).map(([id, theme]) => ({
      id,
      name: id.replace('custom-', '').replace(/-/g, ' '),
      ...theme,
    })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      {/* Modal */}
      <div className="relative w-full max-w-2xl bg-[#0d1117] border border-[#30363d] rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#30363d]">
          <h2 className="text-lg font-semibold text-white">Terminal Themes</h2>
          <button
            onClick={onClose}
            className="p-1 text-[#8b949e] hover:text-white rounded transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* CLI Tabs */}
        <div className="flex border-b border-[#30363d] px-4">
          {visibleCLIs.map((cli) => {
            const config = CLI_CONFIGS[cli] || { name: cli };
            const hasOverride = state.sessions[cli]?.theme !== null && state.sessions[cli]?.theme !== undefined;
            return (
              <button
                key={cli}
                onClick={() => setSelectedCLI(cli as CLIType)}
                className={`flex items-center gap-2 px-4 py-3 border-b-2 transition-colors ${
                  effectiveCLI === cli
                    ? 'border-blue-500 text-white'
                    : 'border-transparent text-[#8b949e] hover:text-white'
                }`}
              >
                <Logo type={cli} size={16} />
                <span className="text-sm">{(config.name || cli).split(' ')[0]}</span>
                {hasOverride && (
                  <span className="w-2 h-2 rounded-full bg-yellow-500" title="Custom theme" />
                )}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="p-6 max-h-96 overflow-y-auto">
          {/* Current selection info */}
          <div className="flex items-center justify-between mb-4">
            <div className="text-sm text-[#8b949e]">
              Theme for <span className="text-white font-medium">{CLI_CONFIGS[effectiveCLI]?.name || effectiveCLI}</span>
            </div>
            {state.sessions[effectiveCLI]?.theme && (
              <button
                onClick={handleResetToDefault}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                Reset to default ({CLI_CONFIGS[effectiveCLI]?.defaultTheme || 'claude'})
              </button>
            )}
          </div>

          {/* Theme Grid */}
          <div className="grid grid-cols-3 gap-3">
            {allThemes.map((theme) => {
              const isDefault = theme.id === (CLI_CONFIGS[effectiveCLI]?.defaultTheme || '');
              const isSelected = theme.id === currentTheme;
              return (
                <button
                  key={theme.id}
                  onClick={() => handleSelectTheme(theme.id)}
                  className={`relative p-3 rounded-lg border-2 transition-all ${
                    isSelected
                      ? 'border-blue-500 bg-blue-500/10'
                      : 'border-[#30363d] hover:border-[#30363d]'
                  }`}
                >
                  {/* Color Preview */}
                  <div
                    className="h-12 rounded-md mb-2 flex items-center justify-center font-mono text-xs"
                    style={{
                      backgroundColor: theme.background,
                      color: theme.foreground,
                    }}
                  >
                    <span style={{ color: theme.cursor }}>_</span>
                    <span>Terminal</span>
                  </div>
                  <div className="text-xs text-white font-medium truncate capitalize flex items-center gap-1">
                    {theme.name}
                    {isDefault && (
                      <span className="text-[10px] text-[#484f58]">(default)</span>
                    )}
                  </div>

                  {/* Delete button for custom themes */}
                  {theme.id.startsWith('custom-') && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCustomTheme(theme.id);
                      }}
                      className="absolute top-1 right-1 p-1 text-red-400 hover:text-red-300 bg-[#161b22] rounded"
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </button>
              );
            })}

            {/* Add Custom Theme Button */}
            <button
              onClick={() => setShowCustomForm(true)}
              className="p-3 rounded-lg border-2 border-dashed border-[#30363d] hover:border-[#30363d] transition-colors flex flex-col items-center justify-center h-24"
            >
              <svg className="w-5 h-5 text-[#484f58] mb-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
              <span className="text-xs text-[#484f58]">Custom</span>
            </button>
          </div>

          {/* Custom Theme Form */}
          {showCustomForm && (
            <div className="mt-6 p-4 bg-[#161b22] rounded-lg border border-[#30363d]">
              <h3 className="text-sm font-medium text-white mb-4">Create Custom Theme</h3>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs text-[#8b949e] mb-1">Theme Name</label>
                  <input
                    type="text"
                    value={newThemeName}
                    onChange={(e) => setNewThemeName(e.target.value)}
                    placeholder="My Theme"
                    className="w-full px-3 py-2 bg-[#21262d] border border-[#30363d] rounded text-white placeholder-[#484f58] focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[#8b949e] mb-1">Background</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newThemeColors.background}
                        onChange={(e) => setNewThemeColors({ ...newThemeColors, background: e.target.value })}
                        className="w-8 h-8 rounded cursor-pointer"
                      />
                      <input
                        type="text"
                        value={newThemeColors.background}
                        onChange={(e) => setNewThemeColors({ ...newThemeColors, background: e.target.value })}
                        className="flex-1 px-2 py-1 bg-[#21262d] border border-[#30363d] rounded text-white text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-[#8b949e] mb-1">Foreground</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newThemeColors.foreground}
                        onChange={(e) => setNewThemeColors({ ...newThemeColors, foreground: e.target.value })}
                        className="w-8 h-8 rounded cursor-pointer"
                      />
                      <input
                        type="text"
                        value={newThemeColors.foreground}
                        onChange={(e) => setNewThemeColors({ ...newThemeColors, foreground: e.target.value })}
                        className="flex-1 px-2 py-1 bg-[#21262d] border border-[#30363d] rounded text-white text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-[#8b949e] mb-1">Cursor</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newThemeColors.cursor}
                        onChange={(e) => setNewThemeColors({ ...newThemeColors, cursor: e.target.value })}
                        className="w-8 h-8 rounded cursor-pointer"
                      />
                      <input
                        type="text"
                        value={newThemeColors.cursor}
                        onChange={(e) => setNewThemeColors({ ...newThemeColors, cursor: e.target.value })}
                        className="flex-1 px-2 py-1 bg-[#21262d] border border-[#30363d] rounded text-white text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Preview */}
                <div
                  className="h-16 rounded-md flex items-center justify-center font-mono text-sm"
                  style={{
                    backgroundColor: newThemeColors.background,
                    color: newThemeColors.foreground,
                  }}
                >
                  <span style={{ color: newThemeColors.cursor }}>_</span>
                  <span> Preview Text</span>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setShowCustomForm(false)}
                    className="px-4 py-2 text-sm text-[#8b949e] hover:text-white transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveCustomTheme}
                    disabled={!newThemeName.trim()}
                    className="px-4 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Save Theme
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
