"use client";
import { useEffect, useState } from "react";
import { invoke } from "@/lib/supabase";

/** RAM (this tab) and GPU (frame rate), once a second. */
export function useTabMeters() {
  const [v, setV] = useState({ fps: 0, mb: 0, mbMax: 0 });
  useEffect(() => {
    let n = 0, t0 = performance.now(), raf = 0;
    const tick = (t: number) => {
      n++;
      if (t - t0 >= 1000) {
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
        // a gap of several seconds means the tab was in the background, not that it ran slowly
        const fps = t - t0 > 3000 ? 0 : Math.round((n * 1000) / (t - t0));
        n = 0; t0 = t;
        setV({ fps, mb: mem ? Math.round(mem.usedJSHeapSize / 1048576) : 0, mbMax: mem ? Math.round(mem.jsHeapSizeLimit / 1048576) : 0 });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return v;
}

type Reading = { cpu: { idle: number; total: number } | null; memory_pct: number | null };
export type ServerMeters = { cpu: number | null; memory: number | null };
// kept between visits to the Deck, so CPU doesn't have to start over
let last: Reading["cpu"] = null;
let shown: ServerMeters = { cpu: null, memory: null };

/** CPU and memory of the database server. CPU needs two readings, so it follows a little after memory. */
export function useServerMeters(): ServerMeters {
  const [v, setV] = useState(shown);
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      if (!document.hidden) {
        const r = await invoke<Reading>("system-metrics", {});
        if (!alive) return;
        if (r.ok) {
          const c = r.data.cpu;
          let cpu = shown.cpu;
          if (c && last && c.total > last.total) cpu = Math.max(0, Math.min(100, (1 - (c.idle - last.idle) / (c.total - last.total)) * 100));
          if (c) last = c;
          shown = { cpu, memory: r.data.memory_pct };
        } else shown = { cpu: null, memory: null };
        setV(shown);
      }
      timer = setTimeout(() => void read(), last && shown.cpu === null ? 20_000 : 60_000);
    };
    timer = setTimeout(() => void read(), 0);
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return v;
}
