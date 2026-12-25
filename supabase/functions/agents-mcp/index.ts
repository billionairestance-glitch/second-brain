// POST /functions/v1/agents-mcp   (remote MCP server for Grok Bots, Streamable HTTP)
//
// Auth: `Authorization: Bearer <key>` (or `x-brainos-key`). Keys are made on the Agents page; the database only
// holds their SHA-256. An unknown, revoked or missing key always gets the same 401. 120 requests a minute per key.
// What the tools may do: _shared/agent_tools.ts. What the database allows whoever asks: migration agents_rules.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { type AgentDeps, agentTools, INSTRUCTIONS, type KeyInfo } from "../_shared/agent_tools.ts";
import { adminClient, logEvent, sha256Hex } from "../_shared/core.ts";
import { handleMcp } from "../_shared/mcp.ts";
import { hybridSearch } from "../_shared/search.ts";

const db = adminClient();

const ingest: AgentDeps["ingest"] = async (note) => {
  const secret = Deno.env.get("INGEST_SHARED_SECRET");
  if (!secret) throw new Error("INGEST_SHARED_SECRET is not set");
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-ingest-secret": secret },
    body: JSON.stringify({ type: "doc", origin: "agent", ...note, client: note.client ?? undefined }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => null) as { note_id?: string } | null;
  if (!res.ok || !body?.note_id) throw new Error(`ingest answered ${res.status}`);
  return body.note_id;
};

Deno.serve((req) => {
  let key: KeyInfo | null = null;
  return handleMcp(req, {
    name: "BrainOS",
    version: "1.0.0",
    instructions: INSTRUCTIONS,
    async authorize(given) {
      if (!given || given.length > 200) return false;
      const { data, error } = await db.rpc("bot_authenticate", { p_key_hash: await sha256Hex(given) });
      if (error) console.error("bot_authenticate failed:", error.code);
      if (error || !data) return false;
      key = data as KeyInfo;
      return (data as { limited: boolean }).limited ? "limited" : true;
    },
    tools: () => agentTools({
      key: key!,
      rpc: async (name, args) => await db.rpc(name, args),
      search: (query, client_id, limit) => hybridSearch(db, query, { client_id, tags: null, date_from: null, date_to: null }, limit),
      ingest,
    }),
    log(line) {
      console.log(JSON.stringify(line));
      // Only real failures reach the owner's log; check-ins and logged work would drown it.
      if (line.failed) EdgeRuntime.waitUntil(logEvent(db, "error", "agent_tool_failed", { tool: line.tool, error: String(line.failed).slice(0, 200) }, { origin: "agent" }));
    },
  });
});
