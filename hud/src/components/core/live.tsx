"use client";
import { animate, motion, motionValue, useMotionValueEvent, type MotionValue } from "motion/react";
import { createContext, useContext, useReducer, useState, type ComponentProps } from "react";
import { FlowEdge } from "../hud/fx/FlowEdge";

/**
 * Drag offsets for map nodes (and the core). Every node id gets an x/y MotionValue pair; a node's wrapper uses them as
 * its transform while dragged, and edges read them so lines follow the node. On release the pair springs back to 0.
 */
export type Off = { x: MotionValue<number>; y: MotionValue<number> };
export type Offsets = { get(id: string): Off };

export function useOffsets(): Offsets {
  const [api] = useState<Offsets>(() => {
    const m = new Map<string, Off>();
    return {
      get(id) {
        let o = m.get(id);
        if (!o) { o = { x: motionValue(0), y: motionValue(0) }; m.set(id, o); }
        return o;
      },
    };
  });
  return api;
}

export const OffsetsCtx = createContext<Offsets | null>(null);
export const useOffset = (id: string) => useContext(OffsetsCtx)!.get(id);

const SPRING_BACK = { type: "spring" as const, stiffness: 170, damping: 13, mass: 0.9 };
/** Return a dragged node to its home position with a bouncy spring (always: the owner chose this over reduced motion). */
export function springHome(o: Off) {
  animate(o.x, 0, SPRING_BACK);
  animate(o.y, 0, SPRING_BACK);
}

export type End = { id: string; x: number; y: number };
type Build = (ax: number, ay: number, bx: number, by: number) => string;

/** A path between two endpoints that re-renders only while one of them is being dragged / springing home. */
function useLiveD(a: End, b: End, build: Build) {
  const oa = useOffset(a.id), ob = useOffset(b.id);
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useMotionValueEvent(oa.x, "change", tick);
  useMotionValueEvent(oa.y, "change", tick);
  useMotionValueEvent(ob.x, "change", tick);
  useMotionValueEvent(ob.y, "change", tick);
  return build(a.x + oa.x.get(), a.y + oa.y.get(), b.x + ob.x.get(), b.y + ob.y.get());
}

export const straight: Build = (ax, ay, bx, by) => `M${ax} ${ay} L${bx} ${by}`;

export function LiveFlow({ a, b, build = straight, ...rest }: { a: End; b: End; build?: Build } & Omit<ComponentProps<typeof FlowEdge>, "d">) {
  return <FlowEdge d={useLiveD(a, b, build)} {...rest} />;
}

export function LivePath({ a, b, build = straight, ...rest }: { a: End; b: End; build?: Build } & Omit<ComponentProps<typeof motion.path>, "d">) {
  return <motion.path d={useLiveD(a, b, build)} {...rest} />;
}
