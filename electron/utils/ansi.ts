// ANSI escape code stripping and streaming artifact cleanup

export function stripAnsi(data: string): string {
  return data
    .replace(/\x1b\[[0-9;?>=<]*[A-Za-z~]/g, '')  // CSI sequences (including ?, >, =, < for private modes, ~ for function keys)
    .replace(/\x1b\][^\x07]*\x07/g, '')           // OSC sequences (bell terminated)
    .replace(/\x1b\][^\x1b]*\x1b\\/g, '')         // OSC sequences (ST terminated)
    .replace(/\x1b[()][AB012]/g, '')              // Character set selection
    .replace(/\x1b[78DEHM]/g, '')                 // Simple escape sequences
    .replace(/\x1b\[\?2004[hl]/g, '')             // Bracketed paste mode toggle
    .replace(/\x1b\[6n/g, '')                     // Cursor position query
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); // Control characters (except \t\n\r)
}

// Remove word-level duplications from streaming artifacts (e.g., "horn... horn" -> "horn...")
export function deduplicateStreamingWords(text: string): string {
  // Pattern 1: Word repeated immediately after itself (with optional punctuation)
  // "children children's" -> "children's", "horn horn" -> "horn"
  let result = text.replace(/\b(\w{3,})([.,!?;:]*)\s+\1\b/gi, '$1$2');

  // Pattern 2: Phrase overlap - when streaming re-emits the end of previous chunk
  // "...symbolic of purity symbolic of purity, magic" -> "...symbolic of purity, magic"
  result = result.replace(/\b((?:\w+\s+){2,4})(\1)/gi, '$1');

  // Pattern 3: Word with punctuation repeated
  // "folklore. folklore." -> "folklore."
  result = result.replace(/\b(\w+[.,!?;:]+)\s*\1/gi, '$1');

  return result;
}
