// POST /functions/v1/system-metrics   (owner's session only, verify_jwt = true)
// CPU and memory of the project's database server, read from Supabase's Prometheus Metrics API.
// The service-role key is the built-in Edge Function env value and never leaves this function.
//
// CPU time is a counter, so one scrape can't give a percentage: the response carries this scrape's
// idle/total seconds and the web app turns two of them (a minute apart) into a percentage.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, authorizeOwner, CORS_HEADERS, errorMessage, json } from "../_shared/core.ts";

/** Sums a Prometheus series by the value of one label ("" when the label is absent). */
function series(text: string, name: string, label?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of text.split("\n")) {
    if (!line.startsWith(name)) continue;
    const m = /^([a-zA-Z_:][\w:]*)(?:\{(.*)\})?\s+(\S+)/.exec(line);
    if (!m || m[1] !== name) continue;
    const v = Number(m[3]);
    if (!Number.isFinite(v)) continue;
    const key = label ? new RegExp(`(?:^|,)${label}="([^"]*)"`).exec(m[2] ?? "")?.[1] ?? "" : "";
    out.set(key, (out.get(key) ?? 0) + v);
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  try {
    if (!(await authorizeOwner(req, adminClient()))) return json(401, { error: "unauthorized" });

    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return json(500, { error: "service credentials are not available" });

    const res = await fetch(`${url}/customer/v1/privileged/metrics`, {
      headers: { Authorization: `Basic ${btoa(`service_role:${key}`)}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return json(502, { error: `metrics endpoint answered HTTP ${res.status}` });
    }
    const text = await res.text();

    const modes = series(text, "node_cpu_seconds_total", "mode");
    const total = [...modes.values()].reduce((a, b) => a + b, 0);
    const memTotal = series(text, "node_memory_MemTotal_bytes").get("") ?? 0;
    const memFree = series(text, "node_memory_MemAvailable_bytes").get("") ?? 0;
    return json(200, {
      cpu: total > 0 ? { idle: (modes.get("idle") ?? 0) + (modes.get("iowait") ?? 0), total } : null,
      memory_pct: memTotal > 0 ? Math.round((1 - memFree / memTotal) * 1000) / 10 : null,
    });
  } catch (e) {
    return json(500, { error: errorMessage(e) });
  }
});
