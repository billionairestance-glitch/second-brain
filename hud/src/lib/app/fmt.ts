import { TZ } from "../brain/hooks";

/** "7 Dec 2026" for a YYYY-MM-DD day or ISO timestamp (days are shown as written; timestamps in Belgrade time). */
export function fmtDate(d: string | null | undefined) {
  if (!d) return "";
  const day = d.length === 10;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: day ? "UTC" : TZ }).format(new Date(day ? `${d}T12:00:00Z` : d));
}
/** "Mon 7 Dec, 10:00" in Europe/Belgrade */
export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
export function safeUrl(u: string | null | undefined) {
  try {
    const x = new URL(u ?? "");
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
}
/** Turns Claude-availability errors into one plain sentence. */
export function friendly(msg: string) {
  if (/credit balance is too low|no_credits/i.test(msg)) return "Claude can't respond right now: the Anthropic account has no API credits. Search still works without it.";
  if (/ANTHROPIC_API_KEY is not set/i.test(msg)) return "Claude isn't configured (ANTHROPIC_API_KEY secret missing). Search still works.";
  return msg;
}
export const typeLabel = (t: string | null | undefined) => (t ? t.replace("_", " ") : "note");
