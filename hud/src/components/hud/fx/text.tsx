"use client";
import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

const GLYPHS = "!<>-_\\/[]{}=+*^?#ABCDEF0123456789";

/** Decrypt/scramble reveal. Reduced motion → plain text. */
export function useScramble(text: string, { speed = 28, trigger = 0 } = {}) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = setTimeout(() => setOut(text), 0);
      return () => clearTimeout(id);
    }
    let frame = 0;
    const id = setInterval(() => {
      frame++;
      setOut(text.split("").map((c, i) => (i < frame - 6 || c === " " ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join(""));
      if (frame >= text.length + 6) {
        clearInterval(id);
        setOut(text);
      }
    }, speed);
    return () => clearInterval(id);
  }, [text, trigger, speed]);
  return out;
}

/** Typewriter reveal (characters per frame). Reduced motion → instant. */
export function useTypewriter(text: string, cps = 90) {
  const [n, setN] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) {
      const id = setTimeout(() => setN(text.length), 0);
      return () => clearTimeout(id);
    }
    const c = animate(0, text.length, { duration: Math.min(4, text.length / cps), ease: "linear", onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [text, cps, reduce]);
  return text.slice(0, n);
}

/** Number that counts from its previous value (0 on mount). */
export function CountUp({ value, duration = 0.9, format }: { value: number; duration?: number; format?: (n: number) => string }) {
  const [v, setV] = useState(0);
  const last = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) {
      const id = setTimeout(() => setV((last.current = value)), 0);
      return () => clearTimeout(id);
    }
    const c = animate(last.current, value, { duration, ease: "easeOut", onUpdate: (x) => setV((last.current = x)) });
    return () => c.stop();
  }, [value, duration, reduce]);
  return <>{format ? format(v) : Math.round(v).toLocaleString("en-US")}</>;
}
