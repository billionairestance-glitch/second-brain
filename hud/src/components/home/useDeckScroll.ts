"use client";
import { useEffect, type RefObject } from "react";

const DIM: [number, number][] = [[0, 0], [0.25, 0.22], [0.55, 0.6], [0.8, 0.88], [1, 1]];
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function dim(p: number) {
  const i = DIM.findIndex(([at]) => p <= at);
  if (i <= 0) return DIM[0][1];
  const [a, va] = DIM[i - 1], [b, vb] = DIM[i];
  return va + ((p - a) / (b - a)) * (vb - va);
}

/** Firefox and older Safari have no scroll-driven CSS animations: set the same values as deck.css from the scroll position. */
export function useDeckScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const deck = ref.current;
    if (!deck || CSS.supports("animation-timeline: view()")) return;
    const wide = matchMedia("(min-width: 761px)"), calm = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    const all = (s: string) => [...deck.querySelectorAll<HTMLElement>(s)];
    const paint = () => {
      raf = 0;
      const grid = deck.querySelector<HTMLElement>(".cgrid");
      if (!grid) return;
      const off = !wide.matches, H = innerHeight, r = grid.getBoundingClientRect();
      const seen = off ? 0 : H - r.top; // how far the grid's top edge is above the bottom of the screen
      const entry = Math.min(H, r.height), far = clamp(seen / (0.4 * (H + r.height)));
      const set = (els: HTMLElement[], style: Partial<CSSStyleDeclaration>) => els.forEach((x) => Object.assign(x.style, style));
      set(all(".dk-shade"), { opacity: String(dim(far)) });
      if (!calm.matches) set(all(".gx-bg"), { transform: far ? `scale(${1 - 0.1 * far})` : "", opacity: String(1 - 0.25 * far) });
      const p = clamp(seen / (0.7 * entry)), h = clamp(seen / (0.45 * entry));
      set(all(".map-p"), { transform: p ? `translateX(calc(${100 * p}% + ${48 * p}px))` : "", opacity: String(1 - p) });
      set(all(".gx-bg .hud-f"), { opacity: String(1 - h), visibility: h === 1 ? "hidden" : "" });
      for (const c of all(".cgrid > .hud-panel, .dock-c")) {
        // offsetTop ignores the transform set below, unlike getBoundingClientRect
        const top = c.classList.contains("dock-c") ? r.bottom + 16 : r.top + c.offsetTop;
        const q = off || calm.matches ? 1 : clamp((H - top) / (0.85 * Math.min(H, c.offsetHeight)));
        const a = clamp(q / 0.6);
        set([c], q === 1 ? { opacity: "", transform: "", filter: "" } : { opacity: String(a), transform: `translateY(${80 * (1 - q)}px) scale(${0.9 + 0.1 * q})`, filter: `blur(${6 * (1 - a)}px)` });
      }
    };
    const ask = () => { raf ||= requestAnimationFrame(paint); };
    ask();
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    const mo = new MutationObserver(ask); // controls and cards that mount later
    mo.observe(deck, { childList: true, subtree: true });
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", ask); removeEventListener("resize", ask); mo.disconnect(); };
  }, [ref]);
}
