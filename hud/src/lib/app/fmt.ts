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
/** Turns AI-availability errors into one plain sentence. */
export function friendly(msg: string) {
  if (/rate_limited|free quota|HTTP 429/i.test(msg)) return "The AI can't respond right now: today's free Gemini quota is used up. It resets at midnight Pacific time. Search still works.";
  if (/GEMINI_API_KEY is not set/i.test(msg)) return "The AI isn't set up yet (GEMINI_API_KEY secret missing). Search still works.";
  if (/Gemini is busy|high demand|HTTP 503/i.test(msg)) return "Gemini is overloaded right now (free tier). Try again in a few minutes. Search still works.";
  if (/rejected the key/i.test(msg)) return "Gemini rejected the API key. Check the GEMINI_API_KEY secret. Search still works.";
  return msg;
}
export const typeLabel = (t: string | null | undefined) => (t ? t.replace("_", " ") : "note");
/** Call summaries are stored as markdown; cards show them as plain text. */
export const plain = (md: string) => md.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(^|\s)(#{1,6}|[-*])\s+/g, "$1").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
/** Up to two initials from a name. */
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
