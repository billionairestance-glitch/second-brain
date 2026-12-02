// Fathom integration: webhook signature verification + payload mapping.
// Docs: https://developers.fathom.ai/webhooks (Standard Webhooks signing)
//       https://developers.fathom.ai/api-reference/webhook-payloads/new-meeting-content-ready
// No I/O and no Deno-only APIs here (WebCrypto + atob/btoa), so it is unit-testable in Node.
import type { IngestPayload } from "./adapters.ts";

const TOLERANCE_SECONDS = 300;

function timingSafeEqualStr(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * Verifies a Fathom (Standard Webhooks) request:
 *   signed content = `${webhook-id}.${webhook-timestamp}.${rawBody}`
 *   HMAC-SHA256 with base64-decoded secret (part after "whsec_"), base64 output,
 *   compared against each space-delimited "v1,<sig>" in webhook-signature; timestamp within 5 min.
 */
export async function verifyFathomSignature(
  secret: string,
  headers: Headers,
  rawBody: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigHeader = headers.get("webhook-signature");
  if (!id || !ts || !sigHeader || !secret) return false;

  const timestamp = Number.parseInt(ts, 10);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) return false;

  let keyBytes: Uint8Array;
  try {
    keyBytes = b64ToBytes(secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${rawBody}`));
  const expected = bytesToB64(mac);

  return sigHeader
    .split(" ")
    .filter(Boolean)
    .map((s) => (s.includes(",") ? s.slice(s.indexOf(",") + 1) : s))
    .some((sig) => timingSafeEqualStr(sig, expected));
}

// ---- payload mapping ---------------------------------------------------------------------

interface FathomPerson {
  name?: string | null;
  email?: string | null;
  is_external?: boolean | null;
  email_domain?: string | null;
}

export interface FathomMeeting {
  title?: string | null;
  meeting_title?: string | null;
  recording_id?: number | string | null;
  url?: string | null;
  share_url?: string | null;
  created_at?: string | null;
  scheduled_start_time?: string | null;
  recording_start_time?: string | null;
  recording_end_time?: string | null;
  calendar_invitees?: FathomPerson[] | null;
  recorded_by?: FathomPerson | null;
  transcript?: { speaker?: { display_name?: string | null } | null; text?: string | null; timestamp?: string | null }[] | null;
  default_summary?: { markdown_formatted?: string | null } | null;
  action_items?: {
    description?: string | null;
    completed?: boolean | null;
    recording_playback_url?: string | null;
    assignee?: { name?: string | null; email?: string | null } | null;
  }[] | null;
  crm_matches?: { companies?: { name?: string | null }[] | null } | null;
}

function summaryText(md: string | null | undefined): string | null {
  if (!md) return null;
  const s = md.replace(/^#{1,6}\s*Summary\s*$/im, "").trim();
  return s || null;
}

export function fathomToIngest(raw: unknown): IngestPayload {
  const m = (raw ?? {}) as FathomMeeting;
  const title = (m.title || m.meeting_title || "Fathom call").trim();
  const when = m.recording_start_time || m.scheduled_start_time || m.created_at || null;
  const invitees = m.calendar_invitees ?? [];
  const externalDomains = [...new Set(invitees.filter((p) => p.is_external && p.email_domain).map((p) => p.email_domain!))];
  const summary = summaryText(m.default_summary?.markdown_formatted);

  const actionItems = (m.action_items ?? [])
    .filter((a) => a.description && a.description.trim())
    .map((a) => ({
      text: a.description!.trim(),
      owner: a.assignee?.name ?? null,
      due: null,
      done: !!a.completed,
      playback_url: a.recording_playback_url ?? null,
    }));

  const attendees = invitees.map((p) => ({
    name: p.name ?? p.email ?? "unknown",
    role: p.is_external ? "external" : "internal",
    email: p.email ?? null,
  }));

  const lines: string[] = [`# ${title}`];
  if (when) lines.push(`Date: ${when}`);
  if (m.meeting_title && m.meeting_title !== title) lines.push(`Calendar event: ${m.meeting_title}`);
  if (attendees.length) {
    lines.push(`Attendees: ${attendees.map((a) => `${a.name} (${a.role})`).join(", ")}`);
  }
  if (externalDomains.length) lines.push(`External domains: ${externalDomains.join(", ")}`);
  if (summary) lines.push("", "## Fathom summary", summary);
  if (actionItems.length) {
    lines.push("", "## Fathom action items");
    for (const a of actionItems) lines.push(`- ${a.done ? "[x]" : "[ ]"} ${a.text}${a.owner ? ` (owner: ${a.owner})` : ""}`);
  }
  const transcript = (m.transcript ?? []).filter((t) => t.text && t.text.trim());
  if (transcript.length) {
    lines.push("", "## Transcript");
    for (const t of transcript) {
      lines.push(`[${t.timestamp ?? "--:--:--"}] ${t.speaker?.display_name ?? "Speaker"}: ${t.text!.trim()}`);
    }
  }

  return {
    type: "call",
    origin: "fathom",
    external_id: m.recording_id != null ? String(m.recording_id) : (m.url ?? null),
    title,
    content: lines.join("\n"),
    url: m.share_url || m.url || null,
    client: m.crm_matches?.companies?.[0]?.name ?? null, // only a CRM-matched company may auto-create a lead
    occurred_at: when,
    call_meta: { summary, attendees, action_items: actionItems },
  };
}
