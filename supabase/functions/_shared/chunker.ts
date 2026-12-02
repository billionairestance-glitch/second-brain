// Splits a note body into overlapping chunks sized for gte-small.
// gte-small truncates input at 512 tokens, so chunks target ~400 tokens (hard max ~480)
// with ~60 tokens of overlap. Token counts are estimated (≈4 chars/token for English).

export interface Chunk {
  content: string;
  tokens: number;
}

export const CHUNK_TARGET_TOKENS = 400;
export const CHUNK_MAX_TOKENS = 480;
export const CHUNK_OVERLAP_TOKENS = 60;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function splitSentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)\s*/g) ?? [paragraph];
  const out: string[] = [];
  for (const p of parts) {
    const s = p.trim();
    if (!s) continue;
    // Hard-split pathological sentences (no punctuation) on word boundaries.
    if (estimateTokens(s) > CHUNK_MAX_TOKENS) {
      const words = s.split(/\s+/);
      let buf = "";
      for (const w of words) {
        if (estimateTokens(buf + " " + w) > CHUNK_TARGET_TOKENS && buf) {
          out.push(buf);
          buf = w;
        } else buf = buf ? `${buf} ${w}` : w;
      }
      if (buf) out.push(buf);
    } else out.push(s);
  }
  return out;
}

export function chunkText(body: string): Chunk[] {
  const text = (body ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  if (estimateTokens(text) <= CHUNK_MAX_TOKENS) return [{ content: text, tokens: estimateTokens(text) }];

  // Units = sentences, with paragraph breaks preserved as "\n\n" joins.
  const units: { text: string; paraStart: boolean }[] = [];
  for (const para of text.split(/\n{2,}/)) {
    splitSentences(para).forEach((s, i) => units.push({ text: s, paraStart: i === 0 }));
  }

  const chunks: Chunk[] = [];
  let current: string[] = [];
  let currentTokens = 0;

  const flush = () => {
    if (!current.length) return;
    const content = current.join(" ").replace(/ ?\n\n ?/g, "\n\n").trim();
    chunks.push({ content, tokens: estimateTokens(content) });
    // Carry the tail sentences forward as overlap.
    const overlap: string[] = [];
    let t = 0;
    for (let i = current.length - 1; i >= 0; i--) {
      const st = estimateTokens(current[i]);
      if (t + st > CHUNK_OVERLAP_TOKENS) break;
      overlap.unshift(current[i]);
      t += st;
    }
    current = overlap;
    currentTokens = t;
  };

  for (const u of units) {
    const piece = u.paraStart && current.length ? `\n\n${u.text}` : u.text;
    const t = estimateTokens(piece);
    if (currentTokens + t > CHUNK_TARGET_TOKENS && currentTokens > CHUNK_OVERLAP_TOKENS) flush();
    current.push(piece);
    currentTokens += t;
  }
  // Last chunk: only emit if it adds something beyond the overlap already in the previous chunk.
  if (current.length && (chunks.length === 0 || currentTokens > CHUNK_OVERLAP_TOKENS)) {
    const content = current.join(" ").replace(/ ?\n\n ?/g, "\n\n").trim();
    chunks.push({ content, tokens: estimateTokens(content) });
  }
  return chunks;
}
