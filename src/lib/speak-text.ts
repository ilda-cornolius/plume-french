const MAX_SPEAK_CHARS = 280;

/** Keep learner-facing French text safe to send to on-site speech. */
export function sanitizeSpeakText(raw: string): string | null {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  if (cleaned.length > MAX_SPEAK_CHARS) {
    return cleaned.slice(0, MAX_SPEAK_CHARS).trim();
  }
  return cleaned;
}
