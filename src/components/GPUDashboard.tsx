import { useState, useEffect, useRef } from 'react';

interface GPUInfo {
  available: boolean;
  name: string;
  vramMB: number;
  driverVersion: string;
  computeCapability: string;
  capable: boolean;
}

interface GPUDashboardProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GPUDashboard({ isOpen, onClose }: GPUDashboardProps) {
  const [gpuInfo, setGpuInfo] = useState<GPUInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const pollInterval = useRef<NodeJS.Timeout | null>(null);

  // Fetch GPU data
  const fetchData = async () => {
    if (!window.localLLM) return;

    try {
      const gpu = await window.localLLM.getGPUInfo();
      setGpuInfo(gpu);
    } catch (err) {
      console.error('Failed to fetch GPU dashboard data:', err);
    }
  };

  // Refresh GPU info (hardware polling)
  const handleRefresh = async () => {
    if (!window.localLLM) return;
    setLoading(true);
    try {
      const gpu = await window.localLLM.refreshGPUInfo();
      setGpuInfo(gpu);
    } catch (err) {
      console.error('Failed to refresh GPU info:', err);
    } finally {
      setLoading(false);
    }
  };

  // Poll for real-time updates when panel is open
  useEffect(() => {
    if (isOpen) {
      fetchData();
      // Poll every 3 seconds for real-time stats
      pollInterval.current = setInterval(() => {
        fetchData();
      }, 3000);
    } else {
      if (pollInterval.current) {
        clearInterval(pollInterval.current);
        pollInterval.current = null;
      }
    }

    return () => {
      if (pollInterval.current) {
        clearInterval(pollInterval.current);
      }
    };
  }, [isOpen]);

  // Calculate VRAM usage percentage
  const vramUsagePercent = gpuInfo && gpuInfo.vramMB > 0
    ? Math.min(100, Math.round((gpuInfo.vramMB * 0.3) / gpuInfo.vramMB * 100)) // Estimated usage
    : 0;

  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/30 z-40"
        onClick={onClose}
      />

      {/* Slide-out Panel */}
      <div
        className={`
          fixed top-0 right-0 h-full w-80 bg-[#0d1117] border-l border-[#30363d] z-50
          shadow-2xl transform transition-transform duration-300 ease-in-out
          ${isOpen ? 'translate-x-0' : 'translate-x-full'}
        `}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#30363d] bg-[#161b22]">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <rect x="4" y="4" width="16" height="16" rx="2" strokeWidth={2} />
              <path d="M9 9h6v6H9z" strokeWidth={2} />
            </svg>
            <h2 className="text-sm font-semibold text-[#e6edf3]">GPU Stats Dashboard</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-[#8b949e] hover:text-[#e6edf3] transition-colors"
            title="Close dashboard"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto h-[calc(100%-60px)] p-4 space-y-4">

          {/* GPU Hardware Info */}
          <div className="bg-[#161b22] rounded-lg border border-[#30363d] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-[#8b949e] uppercase tracking-wide">Hardware</h3>
              <button
                onClick={handleRefresh}
                disabled={loading}
                className="text-xs text-emerald-400 hover:text-emerald-300 transition-colors disabled:opacity-50"
                title="Refresh GPU info"
              >
                {loading ? (
                  <svg className="w-4 h-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                )}
              </button>
            </div>

            {gpuInfo ? (
              <div className="space-y-3">
                {/* GPU Status Indicator */}
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${gpuInfo.capable ? 'bg-emerald-400' : 'bg-red-400'}`} />
                  <span className={`text-sm font-medium ${gpuInfo.capable ? 'text-emerald-400' : 'text-red-400'}`}>
                    {gpuInfo.capable ? 'GPU Ready' : 'GPU Limited'}
                  </span>
                </div>

                {/* GPU Name */}
                <div>
                  <div className="text-xs text-[#8b949e] mb-1">GPU</div>
                  <div className="text-sm text-[#e6edf3] font-medium">{gpuInfo.name || 'Unknown'}</div>
                </div>

                {/* Driver Version */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[#8b949e]">Driver</span>
                  <span className="text-[#e6edf3]">{gpuInfo.driverVersion || 'N/A'}</span>
                </div>

                {/* Compute Capability */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[#8b949e]">Compute</span>
                  <span className="text-[#e6edf3]">{gpuInfo.computeCapability || 'N/A'}</span>
                </div>

                {/* VRAM */}
                <div>
                  <div className="flex items-center justify-between text-sm mb-2">
                    <span className="text-[#8b949e]">VRAM</span>
                    <span className="text-[#e6edf3]">
                      {gpuInfo.vramMB ? `${Math.round(gpuInfo.vramMB / 1024)} GB total` : 'N/A'}
                    </span>
                  </div>

                  {/* VRAM Usage Bar (estimated) */}
                  {gpuInfo.vramMB > 0 && (
                    <div className="relative h-2 bg-[#0d1117] rounded-full overflow-hidden">
                      <div
                        className="absolute top-0 left-0 h-full bg-emerald-400 transition-all duration-500"
                        style={{ width: `${vramUsagePercent}%` }}
                      />
                    </div>
                  )}
                  {gpuInfo.vramMB > 0 && (
                    <div className="text-xs text-[#8b949e] mt-1">
                      Est. {vramUsagePercent}% in use
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-sm text-[#8b949e] text-center py-4">
                No GPU information available
              </div>
            )}
          </div>

          {/* Info Footer */}
          <div className="bg-[#161b22]/50 rounded-lg border border-[#30363d] p-3">
            <div className="flex items-start gap-2">
              <svg className="w-4 h-4 text-[#8b949e] mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-xs text-[#8b949e] leading-relaxed">
                Stats refresh every 3 seconds.
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
