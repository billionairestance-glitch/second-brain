// Local unit tests (no network). Run: node supabase/functions/_tests/mcp.test.ts
import { handleMcp, MODERN, type Tool, ToolError } from "../_shared/mcp.ts";

let failed = 0;
function check(name: string, cond: boolean, extra: unknown = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  -> " + JSON.stringify(extra)}`);
  if (!cond) failed++;
}
const KEY = "test-key-" + "x".repeat(32);
const logs: Record<string, unknown>[] = [];
const hints = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const tool = (name: string, run: Tool["run"]): Tool => ({ name, title: name, description: name, inputSchema: { type: "object" }, annotations: hints, run });
const options = {
  name: "BrainOS", version: "1", instructions: "hello", authorize: (k: string | null) => Promise.resolve(k === KEY), log: (l: Record<string, unknown>) => logs.push(l),
  tools: [tool("ping", () => "BrainOS is reachable"), tool("refuse", () => { throw new ToolError("Ask your owner"); }), tool("crash", () => { throw new Error("internal detail"); })],
};
type Init = { headers?: Record<string, string>; auth?: Record<string, string>; method?: string };
async function send(body: unknown, { headers = {}, auth = { authorization: `Bearer ${KEY}` }, method = "POST" }: Init = {}) {
  const res = await handleMcp(new Request("http://x/agents-mcp", {
    method, headers: { "content-type": "application/json", ...auth, ...headers },
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  }), options);
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}
const rpc = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params });
const modernMeta = { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN } };

// key
const none = await send(rpc("ping"), { auth: {} }), wrong = await send(rpc("ping"), { auth: { authorization: "Bearer nope" } });
check("no key and a wrong key get the same 401", none.status === 401 && wrong.status === 401 && none.text === wrong.text, [none, wrong]);
check("the log says which, without the key", logs[0].key === "none" && logs[1].key === "wrong" && !JSON.stringify(logs).includes("nope"), logs);
const bare = await send(rpc("ping"), { auth: { authorization: "just-the-key" } });
check("a key without the word Bearer is refused and named in the log", bare.status === 401 && bare.text === none.text && logs.at(-1)!.key === "no Bearer" && !JSON.stringify(logs).includes("just-the-key"), logs);
check("x-brainos-key works", (await send(rpc("ping"), { auth: { "x-brainos-key": KEY } })).status === 200);
check("a key in the address is ignored", (await handleMcp(new Request(`http://x/?key=${KEY}`, { method: "POST", body: "{}" }), options)).status === 401);
check("GET is 405", (await send(null, { method: "GET" })).status === 405);

// clients that open with a handshake
const init = await send(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }));
check("initialize agrees on the client's version", init.json.result.protocolVersion === "2025-06-18" && init.json.result.serverInfo.name === "BrainOS", init);
check("initialize with an unknown version offers ours", (await send(rpc("initialize", { protocolVersion: "1999-01-01" }))).json.result.protocolVersion === "2025-11-25");
const note = await send({ jsonrpc: "2.0", method: "notifications/initialized" });
check("notification is 202 without a body", note.status === 202 && note.text === "", note);
const list = await send(rpc("tools/list"));
check("tools/list works without the version header", list.status === 200 && list.json.result.tools.length === 3 && !("run" in list.json.result.tools[0]), list);
check("legacy answers stay legacy", !("resultType" in list.json.result));
const call = await send(rpc("tools/call", { name: "ping", arguments: {}, _meta: { "gen_ai.conversation.id": "abc" } }));
check("ping answers", call.json.result.content[0].text === "BrainOS is reachable" && call.json.result.isError === false, call);
check("call without arguments", (await send(rpc("tools/call", { name: "ping" }))).json.result.isError === false);

// clients without a handshake
const disc = await send(rpc("server/discover", modernMeta), { headers: { "mcp-protocol-version": MODERN } });
check("server/discover", disc.json.result.supportedVersions.includes(MODERN) && disc.json.result.resultType === "complete", disc);
const mcall = await send(rpc("tools/call", { name: "ping", ...modernMeta }), { headers: { "mcp-protocol-version": MODERN } });
check("modern call", mcall.json.result.resultType === "complete" && mcall.json.result.content[0].text === "BrainOS is reachable", mcall);
const old = await send(rpc("tools/list"), { headers: { "mcp-protocol-version": "1900-01-01" } });
check("unknown version is refused with the supported list", old.status === 400 && old.json.error.code === -32022 && old.json.error.data.supported.includes(MODERN), old);
check("header and body disagree", (await send(rpc("tools/list", modernMeta), { headers: { "mcp-protocol-version": "2025-06-18" } })).json.error.code === -32020);
check("unknown method", (await send(rpc("resources/list"))).json.error.code === -32601);

// bad input
check("broken JSON", (await send("{nope")).json.error.code === -32700);
check("batch is refused", (await send([rpc("ping")])).status === 400);
check("too large", (await send(JSON.stringify(rpc("ping", { a: "x".repeat(300_000) })))).status === 413);
check("unknown tool", (await send(rpc("tools/call", { name: "drop_tables" }))).json.error.code === -32602);
check("arguments must be an object", (await send(rpc("tools/call", { name: "ping", arguments: "x" }))).json.error.code === -32602);
const refuse = await send(rpc("tools/call", { name: "refuse" }));
check("a refusal reaches the bot", refuse.json.result.isError === true && refuse.json.result.content[0].text === "Ask your owner", refuse);
const crash = await send(rpc("tools/call", { name: "crash" }));
check("a crash does not leak details", crash.json.result.isError === true && !crash.text.includes("internal detail"), crash);
check("the key is never logged", !JSON.stringify(logs).includes(KEY));

console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
if (failed) process.exit(1);
