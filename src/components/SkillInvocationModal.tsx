import { useState, useEffect } from 'react';

export interface SkillInvocationProps {
  isOpen: boolean;
  skillName: string;
  context: string;
  onConfirm: () => void;
  onCancel: () => void;
  autoConfirmDelay?: number; // ms to auto-confirm, 0 = no auto-confirm
}

export function SkillInvocationModal({
  isOpen,
  skillName,
  context,
  onConfirm,
  onCancel,
  autoConfirmDelay = 5000,
}: SkillInvocationProps) {
  const [countdown, setCountdown] = useState(Math.floor(autoConfirmDelay / 1000));

  useEffect(() => {
    if (!isOpen || autoConfirmDelay === 0) return;

    setCountdown(Math.floor(autoConfirmDelay / 1000));

    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          onConfirm();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, autoConfirmDelay, onConfirm]);

  if (!isOpen) return null;

  const skillDescriptions: Record<string, string> = {
    brainstorming: 'Explore design alternatives and creative solutions',
    'systematic-debugging': 'Methodically diagnose and fix issues',
    'test-driven-development': 'Write tests first, then implementation',
    'writing-plans': 'Create detailed implementation plans',
    'verification-before-completion': 'Verify work before marking complete',
  };

  const skillIcons: Record<string, string> = {
    brainstorming: '💡',
    'systematic-debugging': '🔍',
    'test-driven-development': '✅',
    'writing-plans': '📋',
    'verification-before-completion': '✓',
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#0d1117] border border-[#21262d] rounded-lg shadow-2xl p-6 max-w-lg w-full mx-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <div className="text-4xl">{skillIcons[skillName] || '⚡'}</div>
          <div className="flex-1">
            <h2 className="text-xl font-semibold text-white">Skill Invocation Detected</h2>
            <p className="text-sm text-[#8b949e]">Switch to Claude Code for skill execution</p>
          </div>
        </div>

        {/* Skill Info */}
        <div className="bg-[#161b22] rounded-lg p-4 mb-4">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs font-medium text-[#484f58] uppercase">Skill</span>
            <span className="text-sm font-mono text-blue-400">/{skillName}</span>
          </div>
          <p className="text-sm text-[#c9d1d9] mb-3">
            {skillDescriptions[skillName] || 'Specialized skill execution'}
          </p>
          {context && (
            <>
              <div className="text-xs font-medium text-[#484f58] uppercase mb-1">Context</div>
              <div className="bg-[#0d1117] rounded p-3 text-xs font-mono text-[#c9d1d9] max-h-32 overflow-y-auto">
                {context}
              </div>
            </>
          )}
        </div>

        {/* Auto-confirm countdown */}
        {autoConfirmDelay > 0 && (
          <div className="flex items-center gap-2 mb-4 text-sm text-[#8b949e]">
            <svg className="w-4 h-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            <span>Auto-executing in {countdown}s...</span>
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            className="flex-1 px-4 py-2 bg-[#161b22] hover:bg-[#21262d] text-[#c9d1d9] rounded-lg transition-colors text-sm font-medium"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors text-sm font-medium flex items-center justify-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M13 10V3L4 14h7v7l9-11h-7z"
              />
            </svg>
            Execute Now
          </button>
        </div>

        {/* Hint */}
        <p className="mt-4 text-xs text-[#484f58] text-center">
          Tip: You can disable auto-routing in settings
        </p>
      </div>
    </div>
  );
}
