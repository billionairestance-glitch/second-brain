"use client";
import { useCallback, useEffect, useState } from "react";
import { useBrain } from "../brain/BrainProvider";

/**
 * Runs an owner-scoped (RLS) query and keeps its result. Reloads when `deps` change and whenever the user changes
 * data anywhere in the app (BrainProvider.version), e.g. after Capture.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const { version } = useBrain();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let alive = true;
    fn().then(
      (d) => { if (alive) { setData(d); setError(null); } },
      (e: unknown) => { if (alive) setError(e instanceof Error ? e.message : String(e)); },
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, tick]);
  return { data, error, loading: data === null && error === null, reload, setData };
}

/** Throws on a Supabase error, returns data otherwise. */
export function must<D>(r: { data: D; error: { message: string } | null }): NonNullable<D> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<D>;
}
