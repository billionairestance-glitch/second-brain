// Local unit tests (no network). Run: node supabase/functions/_tests/scanner_chunker.test.ts
// All "secrets" below are fabricated test strings, not real credentials.
import { scanAndRedact, scanFields, REDACTION_TOKEN } from "../_shared/secret-scanner.ts";
import { chunkText, CHUNK_MAX_TOKENS } from "../_shared/chunker.ts";

let failed = 0;
function check(name: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`);
  if (!cond) failed++;
}
const R = REDACTION_TOKEN;
// Key-shaped fixtures are assembled at runtime so no literal key pattern lives in the repo.
const k = (...parts: string[]) => parts.join("");

const mustRedact: [string, string][] = [
  ["anthropic", `our key is ${k("sk-ant-", "api03-FAKEFAKEFAKEFAKE0123456789abcdef")} ok`],
  ["openai", `export OPENAI=${k("sk-", "proj-FAKEabcdefghijklmnop0123456789")}`],
  ["aws id", `${k("AKIA", "IOSFODNN7EXAMPLE")} was leaked`],
  ["github", k("ghp", "_FAKE0123456789abcdefghijklmnopqrstuv")],
  ["stripe", k("sk", "_live_", "FAKE0123456789abcdefgh")],
  ["google", k("AIza", "SyFAKE-0123456789abcdefghijklmnopqr")],
  ["jwt", k("eyJhbGciOiJIUzI1NiJ9", ".eyJzdWIiOiIxMjM0NTY3ODkwIn0", ".FAKEsignature0123456789")],
  ["bearer", `Authorization: ${k("Bearer ", "abcDEF0123456789ghiJKLmnop")}`],
  ["pg url", "postgres://admin:S3cretPass!@db.example.com:5432/app"],
  ["spoken password", "and the password is Summer2024 for the portal"],
  ["api_key assign", "api_key = 9f8e7d6c5b4a"],
  ["private key", k("-----BEGIN RSA PRIV", "ATE KEY-----\nMIIFAKE\n-----END RSA PRIV", "ATE KEY-----")],
  ["high entropy", "token blob: Zx9Qm2Lp7Rt4Vw8Ky3Nb6Hc1Jd5Fg0Ae"],
];
for (const [name, s] of mustRedact) {
  const r = scanAndRedact(s);
  check(`redacts ${name}`, r.redactions > 0 && r.text.includes(R), r.text);
}

const mustKeep: [string, string][] = [
  ["prose secret", "The secret is consistency and a clear offer."],
  ["slug", "See client-onboarding-framework-v2-2026 for details."],
  ["uuid", "note 3f2b8c1e-9d4a-4b6f-8e2a-1c7d9e0f5a3b"],
  ["notion url", "https://www.notion.so/acme/Pricing-Call-Notes-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d"],
  ["fathom url", "https://fathom.video/calls/123456789"],
  ["git sha", "fixed in a94a8fe5ccb19ba61c4c0873d391e987982fbbd3"],
  ["normal sentence", "We agreed on a 3-month retainer at 4,500 EUR per month starting January."],
];
for (const [name, s] of mustKeep) {
  const r = scanAndRedact(s);
  check(`keeps ${name}`, r.redactions === 0 && r.text === s, r.text);
}

// context preserved for grouped rules
const pw = scanAndRedact("password: hunter22").text;
check("keeps 'password:' prefix", pw === `password: ${R}`, pw);
const url = scanAndRedact("postgres://admin:S3cretPass!@db.example.com:5432/app").text;
check("keeps user/host in url", url === `postgres://admin:${R}@db.example.com:5432/app`, url);

// findings never contain the secret
const f = scanFields({ title: "keys", content: k("sk-ant-", "api03-FAKEFAKEFAKEFAKE0123456789abcdef"), url: "https://x.io/a" });
check("findings have no values", !JSON.stringify(f.findings).includes("FAKEFAKE"), JSON.stringify(f.findings));
check("idempotent", scanAndRedact(scanAndRedact(mustRedact[0][1]).text).redactions === 0);

// chunker
const para = "This is a sentence about client pricing strategy and retainers. ".repeat(12);
const long = Array.from({ length: 20 }, (_, i) => `Paragraph ${i}. ${para}`).join("\n\n");
const chunks = chunkText(long);
check("chunker splits long text", chunks.length > 1, `${chunks.length} chunks`);
check("chunks under max", chunks.every((c) => c.tokens <= CHUNK_MAX_TOKENS), chunks.map((c) => c.tokens).join(","));
check("chunks overlap", chunks.length > 1 && chunks[1].content.slice(0, 40).length > 0 && chunks[0].content.includes(chunks[1].content.slice(0, 30)));
check("short text = 1 chunk", chunkText("Short note.").length === 1);
check("empty = 0 chunks", chunkText("   ").length === 0);
const noPunct = "word ".repeat(3000);
check("no-punctuation text is bounded", chunkText(noPunct).every((c) => c.tokens <= CHUNK_MAX_TOKENS));

console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
if (failed) process.exit(1);
