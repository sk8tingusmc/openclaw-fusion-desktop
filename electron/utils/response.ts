import { stripAnsi, deduplicateStreamingWords } from './ansi';

// Check if a line is noise (spinner, status, UI chrome) vs actual content
export function isNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;

  // ASCII art detection - lines that are mostly box/block characters
  const boxChars = (trimmed.match(/[█▀▄▌▐░▒▓╔╗╚╝╠╣╦╩╬║═┌┐└┘├┤┬┴┼│─╭╮╯╰]/g) || []).length;
  if (boxChars > trimmed.length * 0.3) return true;  // More than 30% box chars = noise

  // Spinner patterns - characters followed by status words
  const spinnerChars = /^[·✢✶✻✽✷◎⟳⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏\*►▶‣⊳▸☐☑✓✔✕✗✘→⇒➜➤]/;
  const statusWords = /(Creating|Determining|Finagling|Thinking|Working|Loading|Processing|Checking|Analyzing|Reading|Writing|Searching|Generating|Streaming|Connecting|Initializing|Waiting|Defining|Feeling|Lucky|exit vim)/i;

  if (spinnerChars.test(trimmed) && statusWords.test(trimmed)) return true;

  // Specific noise patterns
  const noisePatterns = [
    /^[·✢✶✻✽✷◎⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s/,        // Lines starting with spinner char (NOT * - that's bullets)
    /bypass permissions/i,                  // Claude bypass mode
    /shift\+tab/i,                          // Key hints
    /esc to cancel/i,                       // Escape hints
    /^\s*>\s*$/,                            // Empty prompt
    /^>\s*(Type|Enter)/i,                   // Prompt lines
    /Type your message/i,                   // Input prompts
    /⏵⏵/,                                   // Bypass indicator
    /^\s*[─═│┌┐└┘├┤┬┴┼╭╮╯╰]{3,}\s*$/,      // Box drawing lines only
    /^\s*\d+\s*B\)?\s*$/,                   // Byte counts
    /claude-[\w.-]+\s*\(/i,                 // Model indicators
    /gpt-[\w.-]+/i,                         // GPT model indicators
    /gemini-[\w.-]+/i,                      // Gemini model indicators
    /copilot.*\(\d+x\)/i,                   // Copilot with counts
    /^\/mnt\//,                             // WSL paths
    /^\/home\/\w+\s*$/,                     // Linux home paths (just path, no content)
    /^\s*#[^#]/,                            // Single # comments
    /✓\s*(Checking|Done|Complete)/i,        // Status checkmarks
    /^\s*[-─]\s*$/,                         // Just dashes
    /^\s*-{2,}\s*$/,                        // Multiple dashes (--- separators)
    /^\s*\.{3,}\s*$/,                       // Just dots
    /press enter/i,                         // Instructions
    /\(default\)/i,                         // Default hints
    /^\s*\[\s*\]\s*$/,                      // Empty brackets
    /cost:/i,                               // Cost indicators
    /tokens?:/i,                            // Token counts
    /^\s*⎯+\s*$/,                           // Horizontal rules
    /Welcome back/i,                        // Welcome messages
    /Tips for getting started/i,            // Tips
    /no sandbox/i,                          // Sandbox warnings
    /ctrl\+[a-z]/i,                         // Keyboard shortcuts
    /see \/docs/i,                          // Documentation hints
    /Auto \(Gemini/i,                       // Model indicators
    /coder-model/i,                         // Model indicators
    /context left/i,                        // Context indicators
    /running.*in your home directory/i,    // Home directory warnings
    /recommended to run in a project/i,    // Project directory hints
    /^-\s*\*\*[A-Z]/,                        // Streaming artifact: - **Word (incomplete bold)
    /^(Search|Read|Write|Edit|Glob|Grep|Bash|Task)\s*\(/i,  // Claude tool calls
    /^⎿\s*(Read|Tip|Search)/i,              // Claude tool output markers
    /Mustering/i,                           // Claude thinking indicator
    /thought for \d+s/i,                    // Claude thinking time
    /claude\.com\/download/i,               // Claude download tips
    /esc to interrupt/i,                    // Interrupt hints
    /↵\s*send/i,                            // Claude send hint
    /Deciphering/i,                         // Claude status
    // Gemini-specific noise
    /YOLO mode/i,                           // Gemini YOLO indicator
    /ctrl\s*\+\s*y\s+to\s+toggle/i,         // Gemini YOLO toggle hint
    // Codex-specific noise
    /^›\s+/,                                // Codex prompt marker (› Implement...)
    /Updating.*via.*npm/i,                  // Codex update status
    /^•\s*(Exploring|Explored)/i,           // Codex exploration status
    // Tool/UI chrome (all CLIs)
    /^\s*│\s*[*⊶✓○└├]/,                    // Tool UI indicators (│ * ..., │ ⊶ ...)
    /^\s*[│├└]\s+\S/,                       // Box-prefixed content lines
    /^[│┌┐╭╮].*[│┐┘╯╮]$/,                  // Lines enclosed in box chars
    // Copilot-specific noise
    /Confirm folder trust/i,                // Copilot trust dialog
    /Ctrl\+c\s+Exit/i,                      // Copilot exit hint
    /^•\s*Logged in with/i,                 // Copilot login status
    /^•\s*Connected to.*Server/i,           // Copilot connection status
    /Expand recent/i,                       // Copilot UI hint
  ];

  for (const pattern of noisePatterns) {
    if (pattern.test(trimmed)) return true;
  }

  // Too short to be content (unless it's a bullet continuation)
  if (trimmed.length < 10 && !/^[•●✦\-\*]/.test(trimmed)) return true;

  return false;
}

// Claude-specific extraction - completely separate logic
export function extractClaudeResponse(rawOutput: string): string | null {
  let clean = stripAnsi(rawOutput);

  // Strip Claude startup banner if present (prevents banner from being captured as response)
  // Matches "Claude Code v..." or the ASCII art block character splash
  const bannerIdx = clean.search(/Claude Code v[\d.]+/);
  if (bannerIdx !== -1) {
    // Find the end of the banner region (next blank line after the banner line)
    const afterBanner = clean.indexOf('\n\n', bannerIdx);
    if (afterBanner !== -1) {
      clean = clean.substring(afterBanner + 2);
    }
  }
  // Also strip the block-art splash (▟█▙ etc)
  const artIdx = clean.search(/[▟▙█▀▄▌▐]{2,}/);
  if (artIdx !== -1 && artIdx < 200) {
    // Banner art is near the start - strip everything up to next double-newline
    const afterArt = clean.indexOf('\n\n', artIdx);
    if (afterArt !== -1) {
      clean = clean.substring(afterArt + 2);
    }
  }

  // Claude's TUI appends noise to content lines - strip it per-line first
  const lines = clean.split('\n').map(line => {
    // Strip trailing horizontal lines (─────...)
    line = line.replace(/[─═]{3,}.*$/, '');
    // Strip trailing spinner/status (· Inferring..., ✢ Combobulating..., etc)
    // Match spinner char + any word ending in "ing" + rest of line
    line = line.replace(/[·✢✶✻✽✷◎⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏\*]\s*\w+ing[…\.]*\s*\(.*$/i, '');
    // Strip trailing prompt markers
    line = line.replace(/>\s*$/, '');
    return line;
  });

  // Filter Claude-specific noise
  const contentLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Skip Claude UI chrome
    if (/^[─═]{3,}/.test(trimmed)) continue;  // Horizontal lines
    if (/^>\s*$/.test(trimmed)) continue;      // Empty prompts
    if (/⏵⏵/.test(trimmed)) continue;          // Bypass indicator
    if (/bypass permissions/i.test(trimmed)) continue;
    if (/shift\+tab/i.test(trimmed)) continue;
    if (/esc to (interrupt|cancel)/i.test(trimmed)) continue;
    if (/[·✢✶✻✽✷◎\*]\s*\w+ing/i.test(trimmed) && trimmed.length < 60) continue;
    if (/thought for \d+s/i.test(trimmed) && trimmed.length < 60) continue;
    if (/^>\s+\S/.test(trimmed) && trimmed.length < 100) continue;  // Short prompt echoes

    // Skip tool call UI
    if (/^●\s*\w+\(/.test(trimmed)) continue;  // Tool headers: ● Bash(...), ● Read(...)
    if (/^[●○]\s*(Bash|Read|Write|Edit|Glob|Grep|Task|Search|infrastructure)\s*\(/i.test(trimmed)) continue;
    if (/^⎿/.test(trimmed)) continue;          // Tool output marker
    if (/ctrl\+b/i.test(trimmed)) continue;    // Background hint
    if (/^Waiting[…\.]/i.test(trimmed)) continue;  // Waiting status
    if (/^Running[…\.]/i.test(trimmed)) continue;  // Running status
    if (/^\d+\s*lines?\s*(read|written)/i.test(trimmed)) continue;  // Line counts

    contentLines.push(line);
  }

  // Find the response bullet (●) and extract everything after it
  const text = contentLines.join('\n');
  const bulletMatch = text.match(/●\s*([\s\S]*)/);

  if (bulletMatch) {
    let response = bulletMatch[1]
      .replace(/\n{3,}/g, '\n\n')  // Collapse multiple newlines
      .trim();

    // Validate - must have substantial content (Unicode-aware for non-English)
    const wordCount = (response.match(/[\p{L}]{2,}/gu) || []).length;
    return wordCount >= 3 ? '• ' + response : null;
  }

  return null;
}

// Extract actual response content from CLI TUI output (non-Claude CLIs)
export function extractResponseContent(rawOutput: string, cliType?: string): string | null {
  // Use Claude-specific extraction
  if (cliType === 'claude') {
    return extractClaudeResponse(rawOutput);
  }
  // Clean ANSI codes first
  let clean = stripAnsi(rawOutput);

  // Split into lines and filter out noise, keeping content structure
  const lines = clean.split('\n');
  const cleanLines: string[] = [];

  for (const line of lines) {
    if (!isNoiseLine(line)) {
      cleanLines.push(line);
    }
  }

  // Join back
  const text = cleanLines.join('\n');

  // Try multiple bullet patterns: ●, •, ✦, or * followed by space
  const bulletPatterns = [
    /[•●][^•●]+/g,           // Standard bullets
    /✦[^✦]+/g,               // Gemini's response marker
    /\n\s*\*\s+[^\n*]+/g,    // Asterisk bullets (Gemini sub-items)
  ];

  let response = '';
  let foundBullets = false;

  for (const pattern of bulletPatterns) {
    const bulletMatches = text.match(pattern);
    if (bulletMatches && bulletMatches.length > 0) {
      foundBullets = true;
      const processedBullets = bulletMatches.map(section => {
        let cleaned = section
          .replace(/^[•●✦\*]\s*/, '')  // Remove leading bullet/marker
          .replace(/\n\s*\*\s*\n/g, '\n')    // Remove lines that are just asterisks
          .replace(/\n\s*\*\s+/g, '\n  • ')  // Format * sub-items
          .replace(/\n\s*-\s+/g, '\n  - ')   // Format - sub-items
          .replace(/•\s*\*\s*/g, '• ')       // Clean stray asterisks after bullets
          .replace(/-\*\*([A-Z])/g, '- $1')  // Fix broken bold markers from streaming
          .replace(/\n{2,}/g, '\n')  // Collapse multiple newlines
          .trim();
        return '• ' + cleaned;
      });

      const bullets = processedBullets.filter(b => b.length > 25);
      if (bullets.length > 0) {
        response = bullets.join('\n\n');
        break;
      }
    }
  }

  // If no bullets found, look for paragraph content
  if (!foundBullets || !response) {
    // Find lines that look like actual prose (contain words, sentences)
    const proseLines = cleanLines.filter(line => {
      const trimmed = line.trim();
      // Must have substantial text with actual words
      return trimmed.length > 40 &&
        /[a-zA-Z]{4,}/.test(trimmed) &&
        !/^[^a-zA-Z]*$/.test(trimmed);  // Not just symbols
    });

    if (proseLines.length > 0) {
      // Combine consecutive prose lines
      response = proseLines.join('\n').trim();
    }
  }

  // Deduplicate lines - keep only the longest version of each line
  // (TUI streaming shows incremental builds: "Code" -> "Code modification" -> "Code modification & refactoring")
  const allLines = response.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  const uniqueLines: string[] = [];
  const seenExact = new Set<string>();

  for (const line of allLines) {
    // Skip exact duplicates first
    if (seenExact.has(line)) continue;
    seenExact.add(line);

    // Check if this line is a prefix of an existing line, or vice versa
    let dominated = false;
    let dominatesIndex = -1;

    for (let i = 0; i < uniqueLines.length; i++) {
      const existing = uniqueLines[i];
      // If existing starts with this line, skip this (existing is better)
      if (existing.startsWith(line)) {
        dominated = true;
        break;
      }
      // If this line starts with existing, this is better
      if (line.startsWith(existing)) {
        dominatesIndex = i;
        break;
      }
    }

    if (!dominated) {
      if (dominatesIndex >= 0) {
        uniqueLines[dominatesIndex] = line;  // Replace with longer version
      } else {
        uniqueLines.push(line);
      }
    }
  }
  response = uniqueLines.join('\n');

  // Deduplicate bullets at the section level
  if (response.includes('•')) {
    const bullets = response.split(/(?=• )/).map(b => b.trim()).filter(b => b.length > 30);
    const uniqueBullets: string[] = [];
    const seenStarts = new Set<string>();

    for (const bullet of bullets) {
      const start = bullet.substring(0, 60);
      if (!seenStarts.has(start)) {
        seenStarts.add(start);
        uniqueBullets.push(bullet);
      }
    }
    response = uniqueBullets.join('\n\n');
  }

  // Final cleanup
  response = response
    .replace(/•\s*\*\s*/g, '• ')          // Clean up stray asterisks in bullets (• * -> •)
    .replace(/-\*\*([A-Z])/g, '- **$1')   // Fix broken bold (−**Word -> - **Word)
    .replace(/\s+([.!?,;:])/g, '$1')      // Fix spacing before punctuation
    .replace(/\n{3,}/g, '\n\n')           // Collapse multiple newlines
    .replace(/\*\*\s+/g, '**')            // Fix bold markdown
    .replace(/\s+\*\*/g, '**')
    .replace(/^\s+|\s+$/g, '')            // Trim
    .trim();

  // Apply word-level deduplication for streaming artifacts (Qwen, Gemini)
  response = deduplicateStreamingWords(response);

  // Validate - must have substantial content with actual words (Unicode-aware for non-English)
  const wordCount = (response.match(/[\p{L}]{2,}/gu) || []).length;
  return wordCount >= 3 ? response : null;
}
