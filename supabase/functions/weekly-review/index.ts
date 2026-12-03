// POST /functions/v1/weekly-review       (the web app's "Run weekly review" button)
// Body: { "week_end"?: "YYYY-MM-DD" (default: yesterday, Belgrade), "include_ai"?: boolean (default true) }
// Auth: verify_jwt = true (gateway) + the owner's session. The Monday cron runs the same review through
// nightly-update ({"task":"weekly_review"}), which uses the internal secret instead of a user JWT.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, authorizeOwner, CORS_HEADERS, errorMessage, json, logEvent } from "../_shared/core.ts";
import { scopedClient } from "../_shared/search.ts";
import { runWeeklyReview } from "../_shared/weekly.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const admin = adminClient();
  const who = await authorizeOwner(req, admin);
  if (!who) return json(401, { error: "unauthorized: sign in as the owner" });

  let body: { week_end?: string; include_ai?: boolean } = {};
  try {
    body = await req.json();
  } catch { /* defaults */ }

  try {
    return json(200, await runWeeklyReview(scopedClient(req, admin, who.caller), admin, body, who.caller));
  } catch (e) {
    const msg = errorMessage(e);
    await logEvent(admin, "error", "weekly_review_failed", { error: msg });
    return json(500, { error: msg });
  }
});
