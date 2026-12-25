"use client";
import { useEffect, useRef } from "react";
import { coreBrush } from "./render";

/** The sphere from the centre of the Deck's Galaxy, on its own (Ask, sign-in, phone Deck). It turns faster while `busy`.
 *  `size` = the room it takes in the layout; without it the page's CSS decides. */
export function CoreOrb({ busy = false, label, size }: { busy?: boolean; label?: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fast = useRef(busy);
  useEffect(() => { fast.current = busy; }, [busy]);
  useEffect(() => {
    const el = ref.current, c = el?.getContext("2d");
    if (!el || !c) return;
    const paint = coreBrush(c), calm = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0, prev = 0, clock = 0, speed = 1, w = 0, h = 0; // the size is kept: asking for it every frame forces a page layout
    const frame = (now: number) => {
      raf = calm.matches ? 0 : requestAnimationFrame(frame);
      const dt = prev ? Math.min(now - prev, 100) : 0;
      prev = now;
      speed += ((fast.current ? 7 : 1) - speed) * (1 - Math.exp(-dt / 350));
      clock += dt * speed;
      const k = Math.min(w, h) / (size ? 250 : 352);
      const beat = calm.matches ? 1 : 1 + Math.sin(now / (fast.current ? 260 : 1400)) * (fast.current ? 0.03 : 0.012);
      c.clearRect(0, 0, w, h);
      paint(w / 2, h / 2, k * beat, clock, clock);
    };
    const resize = () => {
      w = el.clientWidth; h = el.clientHeight;
      if (!w) { cancelAnimationFrame(raf); raf = 0; return; } // hidden: the phone list on a wide screen
      const D = Math.min(devicePixelRatio || 1, 2);
      el.width = Math.round(w * D); el.height = Math.round(h * D);
      c.setTransform(D, 0, 0, D, 0, 0);
      if (!raf) frame(performance.now());
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const wake = () => { if (!raf && w) frame(performance.now()); };
    calm.addEventListener("change", wake);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); calm.removeEventListener("change", wake); };
  }, [size]);
  const glow = size && size * 1.6; // the canvas reaches past its box, so the glow fades out instead of being cut off
  return (
    <div className="core-orb" style={size ? { width: size, height: size } : undefined} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <canvas ref={ref} style={glow ? { width: glow, height: glow } : undefined} />
    </div>
  );
}
