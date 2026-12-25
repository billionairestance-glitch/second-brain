// Model Context Protocol over Streamable HTTP: stateless, JSON answers only, tools only.
// Hand-written because the function needs four methods. It serves both kinds of client:
//   legacy  (2025-11-25 and earlier): opens with an `initialize` handshake
//   modern  (2026-07-28): no handshake; every request carries its version in `_meta`
// Pure code (no Deno or npm imports), so the tests in _tests/ run it with plain node.

export const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SUPPORTED = [MODERN, ...LEGACY];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const MAX_BODY_BYTES = 256 * 1024;

export interface ToolContext {
  /** `_meta` of the call. Grok puts gen_ai.conversation.id here. Sent by the caller, so only a hint. */
  meta: Record<string, unknown>;
}
export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  /** Returns what the bot reads. Throw ToolError for a problem the bot (or its owner) can fix. */
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> | string;
}
export class ToolError extends Error {}

export interface McpOptions {
  name: string;
  version: string;
  instructions: string;
  /** Read after authorize, so the tools can belong to the key that was sent. */
  tools: Tool[] | (() => Tool[]);
  /** True when the key is valid, "limited" when a valid key sends too much. Every refusal gives the caller the same answer. */
  authorize(key: string | null): Promise<boolean | "limited">;
  /** One line per request for the function's own log. Never contains the key or the content. */
  log?(line: Record<string, unknown>): void;
}

/** The key from `Authorization: Bearer <key>`, or from `x-brainos-key`. */
export function keyFrom(headers: Headers): string | null {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(headers.get("authorization") ?? "")?.[1];
  return bearer ?? (headers.get("x-brainos-key")?.trim() || null);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
const rpcError = (status: number, id: unknown, code: number, message: string, data?: unknown) =>
  answer(status, { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });

/** Reads the body, but gives up as soon as it is larger than allowed. */
async function readBody(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  if (!req.body) return "";
  const reader = req.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
}

export async function handleMcp(req: Request, o: McpOptions): Promise<Response> {
  if (req.method !== "POST") return answer(405, { error: "POST only" }, { Allow: "POST" });

  const key = keyFrom(req.headers), header = req.headers.get("mcp-protocol-version");
  const allowed = await o.authorize(key);
  if (allowed === "limited") {
    o.log?.({ status: 429, protocol: header });
    return answer(429, { error: "too many requests, wait a minute" }, { "Retry-After": "60" });
  }
  if (!allowed) {
    // every refusal looks the same to the caller; the log tells the owner which one it was, never the key itself
    o.log?.({ status: 401, key: key ? "wrong" : req.headers.has("authorization") ? "no Bearer" : "none", protocol: header });
    return answer(401, { error: "unauthorized" });
  }

  const tools = typeof o.tools === "function" ? o.tools() : o.tools;
  const raw = await readBody(req);
  if (raw === null) return rpcError(413, null, -32600, "Request too large");
  let msg: unknown;
  try { msg = JSON.parse(raw); } catch { return rpcError(400, null, -32700, "Parse error"); }
  if (!isObj(msg) || msg.jsonrpc !== "2.0") return rpcError(400, null, -32600, "Invalid request: send one JSON-RPC message");
  const { id, method } = msg;
  // an answer from the client: nothing here ever asks the client anything
  if (typeof method !== "string") return "result" in msg || "error" in msg ? new Response(null, { status: 202 }) : rpcError(400, id, -32600, "Invalid request");
  const params = isObj(msg.params) ? msg.params : {}, meta = isObj(params._meta) ? params._meta : {};

  o.log?.({ method, protocol: header, tool: method === "tools/call" ? String(params.name).slice(0, 60) : undefined });
  if (id === undefined) return new Response(null, { status: 202 }); // notification
  if (typeof id !== "string" && typeof id !== "number") return rpcError(400, null, -32600, "Invalid request id");

  const asked = meta[VERSION_KEY] ?? header;
  if (method !== "initialize") {
    // Some of Grok's calls arrive without the header (reported): treat them as a legacy client instead of refusing.
    if (meta[VERSION_KEY] !== undefined && header !== null && meta[VERSION_KEY] !== header)
      return rpcError(400, id, -32020, "Header mismatch: MCP-Protocol-Version differs from the request body");
    if (asked !== undefined && asked !== null && !SUPPORTED.includes(String(asked)))
      return rpcError(400, id, -32022, "Unsupported protocol version", { supported: SUPPORTED, requested: asked });
  }
  const modern = asked === MODERN, info = { name: o.name, version: o.version };
  const ok = (result: Obj, cache?: Obj) => answer(200, {
    jsonrpc: "2.0", id,
    result: modern ? { resultType: "complete", ...result, ...cache, _meta: { "io.modelcontextprotocol/serverInfo": info } } : result,
  });

  switch (method) {
    case "initialize": {
      const want = String(params.protocolVersion ?? "");
      return ok({ protocolVersion: LEGACY.includes(want) ? want : LEGACY[0], capabilities: { tools: {} }, serverInfo: info, instructions: o.instructions });
    }
    case "server/discover":
      return ok({ supportedVersions: SUPPORTED, capabilities: { tools: {} }, instructions: o.instructions }, { ttlMs: 60_000, cacheScope: "private" });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: tools.map(({ run: _run, ...t }) => t) }, { ttlMs: 60_000, cacheScope: "private" });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return rpcError(200, id, -32602, "Unknown tool");
      if (params.arguments !== undefined && !isObj(params.arguments)) return rpcError(200, id, -32602, "arguments must be an object");
      try {
        return ok({ content: [{ type: "text", text: await tool.run(params.arguments ?? {}, { meta }) }], isError: false });
      } catch (e) {
        if (!(e instanceof ToolError)) o.log?.({ method, tool: tool.name, failed: e instanceof Error ? e.message : String(e) });
        const text = e instanceof ToolError ? e.message : "BrainOS could not do this right now. Tell your owner.";
        return ok({ content: [{ type: "text", text }], isError: true });
      }
    }
    default:
      return rpcError(modern ? 404 : 200, id, -32601, "Method not found");
  }
}
