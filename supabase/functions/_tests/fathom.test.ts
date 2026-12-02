// Local unit tests for the Fathom adapter. Run: node supabase/functions/_tests/fathom.test.ts
// Uses a throwaway random secret generated at runtime; no real credentials.
import { createHmac, randomBytes } from "node:crypto";
import { fathomToIngest, verifyFathomSignature } from "../_shared/fathom.ts";

let failed = 0;
function check(name: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`);
  if (!cond) failed++;
}

// Reference signer written independently from fathom.ts, following Fathom's docs.
const secret = "whsec_" + randomBytes(24).toString("base64");
function sign(id: string, ts: number, body: string, key = secret) {
  return createHmac("sha256", Buffer.from(key.split("_")[1], "base64")).update(`${id}.${ts}.${body}`).digest("base64");
}
const now = Math.floor(Date.now() / 1000);
const body = JSON.stringify({ title: "x", recording_id: 1 });
const h = (id: string, ts: number, sig: string) =>
  new Headers({ "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": sig });

check("valid signature", await verifyFathomSignature(secret, h("msg_1", now, `v1,${sign("msg_1", now, body)}`), body, now));
check("tampered body rejected", !(await verifyFathomSignature(secret, h("msg_1", now, `v1,${sign("msg_1", now, body)}`), body + " ", now)));
const other = "whsec_" + randomBytes(24).toString("base64");
check("wrong secret rejected", !(await verifyFathomSignature(other, h("msg_1", now, `v1,${sign("msg_1", now, body)}`), body, now)));
check("stale timestamp rejected", !(await verifyFathomSignature(secret, h("msg_1", now - 400, `v1,${sign("msg_1", now - 400, body)}`), body, now)));
check("one of several signatures matches", await verifyFathomSignature(secret, h("msg_2", now, `v1,AAAA v1,${sign("msg_2", now, body)}`), body, now));
check("missing headers rejected", !(await verifyFathomSignature(secret, new Headers(), body, now)));
check("id mismatch rejected", !(await verifyFathomSignature(secret, h("msg_X", now, `v1,${sign("msg_1", now, body)}`), body, now)));

// Mapping: Fathom's documented example payload (+ recording_id)
const example = {
  title: "Quarterly Business Review",
  meeting_title: "QBR 2025 Q1",
  recording_id: 123456789,
  url: "https://fathom.video/xyz123",
  share_url: "https://fathom.video/share/xyz123",
  created_at: "2025-03-01T17:01:30Z",
  scheduled_start_time: "2025-03-01T16:00:00Z",
  recording_start_time: "2025-03-01T16:01:12Z",
  transcript: [
    { speaker: { display_name: "Jane Doe" }, text: "Let's revisit the budget allocations.", timestamp: "00:05:32" },
    { speaker: { display_name: "John Smith" }, text: "I agree, we need to adjust our projections.", timestamp: "00:05:40" },
  ],
  default_summary: { markdown_formatted: "## Summary\nWe reviewed Q1 OKRs, identified budget risks.\n" },
  action_items: [{ description: "Email revised proposal to client", completed: false,
    recording_playback_url: "https://fathom.video/calls/xyz123?timestamp=645", assignee: { name: "Jane Doe" } }],
  calendar_invitees: [
    { name: "Jane Doe", email: "jane.doe@acme.com", is_external: false, email_domain: "acme.com" },
    { name: "John Smith", email: "john.smith@client.com", is_external: true, email_domain: "client.com" },
  ],
  crm_matches: { companies: [{ name: "Acme Corp" }] },
};
const p = fathomToIngest(example);
check("type/origin", p.type === "call" && p.origin === "fathom");
check("external_id = recording_id", p.external_id === "123456789");
check("title", p.title === "Quarterly Business Review");
check("url = share_url", p.url === "https://fathom.video/share/xyz123");
check("occurred_at = recording start", p.occurred_at === "2025-03-01T16:01:12Z");
check("client from CRM company", p.client === "Acme Corp");
check("transcript lines", p.content.includes("[00:05:32] Jane Doe: Let's revisit the budget allocations."));
check("summary heading stripped", p.call_meta?.summary === "We reviewed Q1 OKRs, identified budget risks.");
check("action item mapped", p.call_meta?.action_items?.[0]?.text === "Email revised proposal to client" &&
  p.call_meta?.action_items?.[0]?.owner === "Jane Doe");
check("attendee roles", JSON.stringify(p.call_meta?.attendees?.map((a) => a.role)) === '["internal","external"]');
check("external domain in content", p.content.includes("External domains: client.com"));

const minimal = fathomToIngest({ title: "Quick sync", recording_id: 7, url: "https://fathom.video/q", created_at: "2025-01-01T09:00:00Z",
  transcript: null, default_summary: null, action_items: null, calendar_invitees: [], crm_matches: null });
check("minimal payload works", minimal.content.startsWith("# Quick sync") && minimal.client === null && minimal.external_id === "7");

console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
if (failed) process.exit(1);
