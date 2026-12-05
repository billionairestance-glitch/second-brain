"use client";
import { useEffect, useRef } from "react";

type P = { x: number; y: number; vx: number; vy: number; s: number; hot: boolean; born: number };

/**
 * One particle per chunk. Brownian drift inside the core radius (spring), neighbour lines, ~18% hot particles,
 * cursor repulsion, shockwave on pulseKey. The whole field slowly rotates (spin rad/frame, ×speed); the owner chose to keep
 * that rotation even with reduced motion, which otherwise freezes the drift, twinkle and shockwave. Count changes add/remove particles smoothly (fade in) without a reset.
 * One rAF loop, paused while the tab is hidden; DPR capped at 2. Reduced motion → static field.
 */
export function ParticleCore({ count, size = 400, pulseKey = 0, speed = 1, spin = 0.005 }: { count: number; size?: number; pulseKey?: number; speed?: number; spin?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pulse = useRef(0);
  const pts = useRef<P[]>([]);
  const target = useRef(count);
  const speedRef = useRef(speed);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  const spinRef = useRef(spin);
  useEffect(() => { spinRef.current = spin; }, [spin]);
  useEffect(() => { target.current = count; }, [count]);
  useEffect(() => { if (pulseKey) pulse.current = 1; }, [pulseKey]);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const R = size * 0.3, cx = size / 2, cy = size / 2;
    const spawn = (t: number): P => {
      const a = Math.random() * Math.PI * 2, r = R * Math.sqrt(Math.random());
      return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, s: 0.8 + Math.random() * 1.6, hot: Math.random() > 0.82, born: t };
    };
    pts.current = Array.from({ length: target.current }, () => spawn(-100));
    const mouse = { x: -1e4, y: -1e4 };
    let angle = 0;
    const onMove = (e: PointerEvent) => {
      // pointer → the field's rotated frame, so repulsion stays under the cursor while it spins
      const b = canvas.getBoundingClientRect();
      const px = ((e.clientX - b.left) * size) / b.width - cx, py = ((e.clientY - b.top) * size) / b.height - cy;
      const c = Math.cos(-angle), s = Math.sin(-angle);
      mouse.x = cx + px * c - py * s;
      mouse.y = cy + px * s + py * c;
    };
    const onLeave = () => { mouse.x = mouse.y = -1e4; };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);

    let raf = 0, t = 0;
    const frame = () => {
      t++;
      const list = pts.current;
      // grow/shrink toward the live chunk count, a few per frame
      if (list.length < target.current) for (let k = 0; k < 2 && list.length < target.current; k++) list.push(spawn(t));
      else if (list.length > target.current) list.splice(target.current);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      angle += spinRef.current * speedRef.current;
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.translate(-cx, -cy);
      const p = pulse.current;
      pulse.current *= 0.96;
      const sp = speedRef.current;
      for (const a of list) {
        const dx = a.x - cx, dy = a.y - cy, d = Math.hypot(dx, dy) || 1;
        if (d > R) { a.vx -= (dx / d) * 0.05; a.vy -= (dy / d) * 0.05; }
        const mx = a.x - mouse.x, my = a.y - mouse.y, md = Math.hypot(mx, my);
        if (md > 0 && md < 60) { a.vx += (mx / md) * 0.15; a.vy += (my / md) * 0.15; }
        if (p > 0.02) { a.vx += (dx / d) * p * 0.08; a.vy += (dy / d) * p * 0.08; }
        a.vx = (a.vx + (Math.random() - 0.5) * 0.02) * 0.985;
        a.vy = (a.vy + (Math.random() - 0.5) * 0.02) * 0.985;
        if (!reduce) { a.x += a.vx * sp; a.y += a.vy * sp; }
      }
      ctx.lineWidth = 0.6;
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          const ddx = a.x - b.x, ddy = a.y - b.y;
          if (ddx > 46 || ddx < -46 || ddy > 46 || ddy < -46) continue;
          const d = Math.hypot(ddx, ddy);
          if (d < 46) {
            ctx.strokeStyle = `rgba(63,216,255,${(1 - d / 46) * 0.45})`;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      for (const a of list) {
        const fade = Math.min(1, (t - a.born) / 40);
        const tw = (reduce ? 0.85 : 0.6 + 0.4 * Math.sin(t * 0.05 + a.x)) * fade;
        ctx.fillStyle = a.hot ? `rgba(255,255,255,${tw})` : `rgba(95,227,255,${tw})`;
        ctx.shadowColor = "#3FD8FF";
        ctx.shadowBlur = a.hot ? 8 : 4;
        ctx.beginPath(); ctx.arc(a.x, a.y, a.s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
      if (p > 0.02 && !reduce) {
        ctx.strokeStyle = `rgba(191,244,255,${p * 0.8})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, R * (1.6 - p), 0, Math.PI * 2); ctx.stroke();
      }
      // reduced motion: draw once per pulse/count change instead of continuously
      if (reduce && !spinRef.current && list.length === target.current && p <= 0.02) { raf = 0; return; }
      raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
    const onVis = () => { cancelAnimationFrame(raf); raf = 0; if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", onVis);
    const poll = reduce ? setInterval(kick, 500) : undefined;
    kick();
    return () => {
      cancelAnimationFrame(raf);
      if (poll) clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [size]);

  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden />;
}
