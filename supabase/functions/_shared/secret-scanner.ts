// Secret scanner: "no secrets in notes" enforced in code.
// Runs on every piece of text BEFORE it is stored. Matches are replaced with REDACTION_TOKEN.
// Findings only ever contain the pattern name and a count, never the matched value.

export const REDACTION_TOKEN = "[REDACTED_SECRET]";

export interface SecretFinding {
  pattern: string;
  count: number;
}

export interface ScanResult {
  text: string;
  findings: SecretFinding[];
  redactions: number;
}

export interface ScanOptions {
  /** Run the generic high-entropy sweep (default true). Disable for URL fields. */
  entropy?: boolean;
}

interface Rule {
  name: string;
  re: RegExp;
  /** If set, only this capture group is redacted (keeps context like "password: "). */
  group?: number;
  /** Optional extra check on the capture groups; return false to leave the match alone. */
  accept?: (groups: (string | undefined)[]) => boolean;
}

const PASSWORD_WORDS = /^(?:password|passwd|passcode|pwd)$/i;

// Order matters: specific vendor formats first, generic heuristics last.
const RULES: Rule[] = [
  { name: "private_key_block", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  { name: "anthropic_api_key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: "openai_api_key", re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { name: "stripe_key", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { name: "aws_access_key_id", re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\b/g },
  { name: "aws_secret_access_key", re: /(aws.{0,20}(?:secret|private).{0,20}[:=]\s*["']?)([A-Za-z0-9/+=]{40})/gi, group: 2 },
  { name: "github_token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,})/g },
  { name: "gitlab_token", re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { name: "slack_token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { name: "slack_webhook", re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g },
  { name: "google_api_key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: "supabase_key", re: /\b(?:sb_secret_[A-Za-z0-9_-]{20,}|sbp_[a-f0-9]{40})/g },
  { name: "sendgrid_key", re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { name: "twilio_key", re: /\bSK[0-9a-f]{32}\b/g },
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { name: "bearer_token", re: /(\bBearer\s+)([A-Za-z0-9._~+/-]{20,}=*)/g, group: 2 },
  // user:password@host in connection strings / URLs: redact only the password
  { name: "url_credentials", re: /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)([^\s@/]+)(@)/gi, group: 2 },
  // "password: hunter2", "api_key=abc123...", "the password is Summer2024!" (spoken transcripts)
  {
    name: "credential_assignment",
    re: /(\b(password|passwd|passcode|pwd|secret|api[_ -]?key|access[_ -]?key|access[_ -]?token|auth[_ -]?token|client[_ -]?secret|private[_ -]?key|token)\b\s*(?:is|=|:|=>)\s*["']?)([^\s"',;]{6,})/gi,
    group: 3,
    // For password words any value counts. For the rest, require something credential-like
    // (a digit or symbol) so prose such as "the secret is consistency" is left alone.
    accept: (g) => PASSWORD_WORDS.test(g[1] ?? "") || /[^A-Za-z]/.test(g[2] ?? ""),
  },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/gi;

function shannonEntropy(s: string): number {
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Long, random-looking tokens (mixed letters + digits, high entropy) that no vendor rule caught. */
function looksLikeHighEntropySecret(token: string): boolean {
  if (token.length < 24 || token.length > 1024) return false;
  if (token.includes(REDACTION_TOKEN) || UUID_RE.test(token)) return false;
  if (!/[a-z]/.test(token) || !/[A-Z0-9]/.test(token) || !/[0-9]/.test(token)) return false;
  if (/^[0-9a-f]+$/i.test(token) && token.length <= 40) return false; // git SHAs, short hashes
  // slug-like: "client-onboarding-framework-v2-2026" -> every segment is a word or a number
  const segs = token.split(/[-_/]+/).filter(Boolean);
  if (segs.length > 1 && segs.every((s) => s.length <= 4 || (s.length <= 14 && (/^[A-Za-z]+$/.test(s) || /^\d+$/.test(s))))) return false;
  const h = shannonEntropy(token);
  return token.length >= 32 ? h >= 4.0 : h >= 4.3;
}

function entropySweep(segment: string, bump: (n: string) => void): string {
  return segment.replace(/[A-Za-z0-9+/=_-]{24,}/g, (tok) => {
    if (!looksLikeHighEntropySecret(tok)) return tok;
    bump("high_entropy_string");
    return REDACTION_TOKEN;
  });
}

export function scanAndRedact(input: string, opts: ScanOptions = {}): ScanResult {
  let text = input ?? "";
  const counts = new Map<string, number>();
  const bump = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);

  for (const rule of RULES) {
    text = text.replace(rule.re, (...args) => {
      const match = args[0] as string;
      const groups = args.slice(1, -2).filter((g) => typeof g !== "object") as (string | undefined)[];
      if (rule.accept && !rule.accept(groups)) return match;
      if (rule.group === undefined) {
        if (match.includes(REDACTION_TOKEN)) return match;
        bump(rule.name);
        return REDACTION_TOKEN;
      }
      if (groups[rule.group - 1] === REDACTION_TOKEN) return match;
      bump(rule.name);
      // Rebuild the match from its outer groups, replacing only the secret group.
      // (Grouped rules are written so their top-level groups cover the whole match.)
      const secret = groups[rule.group - 1] ?? "";
      const before = match.lastIndexOf(secret);
      return match.slice(0, before) + REDACTION_TOKEN + match.slice(before + secret.length);
    });
  }

  if (opts.entropy !== false) {
    // Sweep everything except URLs, so long page IDs in Notion/Fathom links stay intact.
    let out = "";
    let last = 0;
    for (const m of text.matchAll(URL_RE)) {
      out += entropySweep(text.slice(last, m.index), bump) + m[0];
      last = (m.index ?? 0) + m[0].length;
    }
    text = out + entropySweep(text.slice(last), bump);
  }

  const findings = [...counts.entries()].map(([pattern, count]) => ({ pattern, count }));
  return { text, findings, redactions: findings.reduce((n, f) => n + f.count, 0) };
}

/** Scan several fields and merge findings. URL-ish fields skip the entropy sweep. */
export function scanFields(
  fields: Record<string, string | null | undefined>,
  urlFields: string[] = ["url"],
): { fields: Record<string, string | null | undefined>; findings: SecretFinding[]; redactions: number } {
  const merged = new Map<string, number>();
  const out: Record<string, string | null | undefined> = { ...fields };
  for (const [key, v] of Object.entries(fields)) {
    if (typeof v !== "string" || v.length === 0) continue;
    const r = scanAndRedact(v, { entropy: !urlFields.includes(key) });
    out[key] = r.text;
    for (const f of r.findings) merged.set(f.pattern, (merged.get(f.pattern) ?? 0) + f.count);
  }
  const findings = [...merged.entries()].map(([pattern, count]) => ({ pattern, count }));
  return { fields: out, findings, redactions: findings.reduce((n, f) => n + f.count, 0) };
}
