import type { CLIType } from '../types';

interface LogoProps {
  type: CLIType;
  size?: number;
  className?: string;
  iconUrl?: string;
}

const LOGO_IMAGES: Partial<Record<CLIType, string>> = {
  gemini: './Gemini.png',
  claude: './Claude_AI_symbol.png',
  copilot: './GitHub.png',
  qwen: './Qwen.png',
  llm: './Ollama.png',
};

export function Logo({ type, size = 24, className = '', iconUrl }: LogoProps) {
  const style = { width: size, height: size };

  // Use custom icon if provided (URL or data URI)
  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt={`${type} logo`}
        style={style}
        className={className}
      />
    );
  }

  const imageSrc = LOGO_IMAGES[type];

  // Use static image assets when available
  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={`${type} logo`}
        style={style}
        className={className}
      />
    );
  }

  // Codex uses OpenAI SVG logo
  if (type === 'codex') {
    return (
      <svg viewBox="0 0 24 24" style={style} className={className}>
        <defs>
          <linearGradient id="codex-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#10A37F" />
            <stop offset="100%" stopColor="#1A7F64" />
          </linearGradient>
        </defs>
        <path
          fill="url(#codex-gradient)"
          d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.8956zm16.0993 3.8558L12.6 8.3829l2.02-1.1638a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"
        />
      </svg>
    );
  }

  // LLM/Ollama SVG fallback
  if (type === 'llm') {
    return (
      <svg viewBox="0 0 24 24" style={style} className={className} fill="none" stroke="currentColor">
        <circle cx="12" cy="12" r="9" strokeWidth="2" stroke="#10b981" />
        <path d="M12 7v5l3 3" strokeWidth="2" strokeLinecap="round" stroke="#10b981" />
      </svg>
    );
  }

  // OpenClaw SVG fallback
  if (type === 'openclaw') {
    return (
      <svg viewBox="0 0 24 24" style={style} className={className} fill="none">
        <circle cx="12" cy="12" r="10" fill="#0a1114" stroke="#06b6d4" strokeWidth="1.5" />
        <path d="M7 16L9.5 9.5L12 16L14.5 9.5L17 16" stroke="#67e8f9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="7" r="1.5" fill="#06b6d4" />
      </svg>
    );
  }

  // NanoClaw SVG fallback
  if (type === 'nanoclaw') {
    return (
      <svg viewBox="0 0 24 24" style={style} className={className} fill="none">
        <circle cx="12" cy="12" r="10" fill="#11140a" stroke="#84cc16" strokeWidth="1.5" />
        <path d="M8 16V8L16 16V8" stroke="#bef264" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Custom CLI fallback - show first letter in colored circle
  const letter = type.charAt(0).toUpperCase();
  return (
    <div className={`flex items-center justify-center rounded-full bg-[#21262d] text-[#8b949e] font-bold ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.5 }}>
      {letter}
    </div>
  );
}

// App icon for the window
export function AppIcon({ size = 32 }: { size?: number }) {
  return (
    <img
      src="/Claw Fusion.png"
      alt="Claw Fusion Desktop"
      width={size}
      height={size}
    />
  );
}

