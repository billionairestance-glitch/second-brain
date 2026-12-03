// Deterministic fallback summary, so every note has one even when Claude is unavailable.
// Auto-tag overwrites it with Claude's summary later (tagged_at stays null until then).

const MAX_CHARS = 320;

/** Lines that are metadata or noise rather than content. */
function isNoise(line: string): boolean {
  return /^\s*\[[^\]]*\]\s*$/.test(line) || // [FAKE TRANSCRIPT ...], [00:01:02]
    /^\s*(attendees|participants|date|time|recording|link|url)\s*:/i.test(line) ||
    /^\s*https?:\/\/\S+\s*$/.test(line);
}

/** First one or two sentences of the body (speaker labels stripped), capped at ~320 characters. */
export function fallbackSummary(title: string, body: string): string | null {
  const SPEAKER = /^\s*(\[[\d:.]+\]\s*)?[A-Z][\w .'-]{0,40}:\s+/;
  let lines = body.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim() && !isNoise(l));
  // Strip "Ana: ..." speaker labels only when it looks like a transcript (not "Price range: ..." in a doc).
  if (lines.filter((l) => SPEAKER.test(l)).length >= 3) lines = lines.map((l) => l.replace(SPEAKER, ""));
  lines = lines.map((l) => l.trim());
  const text = lines.join(" ").replace(/\s+/g, " ").trim();
  if (!text) return title.trim() || null;

  const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [text];
  let out = "";
  for (const s of sentences.slice(0, 2)) {
    const next = (out ? out + " " : "") + s.trim();
    if (next.length > MAX_CHARS && out) break;
    out = next;
  }
  if (out.length > MAX_CHARS) out = out.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, "") + "…";
  return out || null;
}
