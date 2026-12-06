// Post-processing for the GitHub Pages static export (run after `next build`):
// Flattens nested route-segment payloads: the client prefetches "core/__next.core.__PAGE__.txt" but the
//    export writes "core/__next.core/__PAGE__.txt". Static hosts can't rewrite, so we add the flat copy.
import { existsSync, readdirSync, statSync, copyFileSync } from "node:fs";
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
// /classic/ only holds the redirect page (public/classic/index.html) for old bookmarks; the classic app is gone.
console.log("postbuild: flattened segment payloads");
