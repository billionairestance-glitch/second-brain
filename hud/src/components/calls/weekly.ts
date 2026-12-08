"use client";
import { useState } from "react";
import { invoke } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { friendly } from "@/lib/app/fmt";

/** When the two digest jobs run (pg_cron, Europe/Belgrade). Kept in one place so the labels match the schedule. */
export const DIGEST_SCHEDULE = {
  weekly: "Weekly review: written automatically every Monday at 08:00 (Belgrade) for the previous 7 days.",
  daily: "Daily digest: written automatically every night at 02:00 (Belgrade) for the previous day.",
};

/** Runs the weekly review now (weekly-review function, owner session) and reports the result as a toast. */
export function useRunWeeklyReview() {
  const { pushToast, dataChanged } = useBrain();
  const [running, setRunning] = useState(false);
  async function run() {
    if (running) return;
    setRunning(true);
    const r = await invoke("weekly-review", {});
    setRunning(false);
    if (!r.ok) return pushToast({ level: "warn", title: "Weekly review not written", body: friendly(r.message) });
    pushToast({ level: "info", title: "Weekly review written", body: "Open Calls › Digests to read it." });
    dataChanged();
  }
  return { run, running };
}
