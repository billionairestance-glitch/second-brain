// Post-processing for the GitHub Pages static export (run after `next build`):
// 1. Copies the classic no-build app (../web) to out/classic/, so the HUD's CALLS / CLIENTS / OFFERS links
//    open it on the same origin (shared Supabase sign-in).
// 2. Flattens nested route-segment payloads: the client prefetches "core/__next.core.__PAGE__.txt" but the
//    export writes "core/__next.core/__PAGE__.txt". Static hosts can't rewrite, so we add the flat copy.
import { cpSync, existsSync, readdirSync, statSync, copyFileSync } from "node:fs";
import { join } from "node:path";

if (!existsSync("out")) throw new Error("run next build first");

function flatten(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (!statSync(p).isDirectory() || name === "_next" || name === "classic") continue;
    if (name.startsWith("__next.")) {
      for (const f of readdirSync(p)) {
        const src = join(p, f);
        if (statSync(src).isFile()) copyFileSync(src, join(dir, `${name}.${f}`));
      }
    }
    flatten(p);
  }
}
flatten("out");
cpSync("../web", "out/classic", { recursive: true });
console.log("postbuild: flattened segment payloads, copied ../web -> out/classic");
