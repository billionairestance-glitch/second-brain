"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Drawer, Loading, PageHead, Seg } from "@/components/ui/ui";
import { Icon } from "@/components/hud/Header";
import { ScheduleForm } from "@/components/calls/ScheduleForm";
import { Attention } from "@/components/calls/Attention";
import { CallsView } from "@/components/calls/CallsView";
import { Digests } from "@/components/calls/Digests";
import { useBrain } from "@/lib/brain/BrainProvider";
import { useClients, type Scheduled } from "@/lib/app/data";
import { count } from "@/lib/app/fmt";

type Sub = "calls" | "attention" | "digests";
const SUBS: [Sub, string][] = [["calls", "Calls"], ["attention", "Needs attention"], ["digests", "Digests"]];

/** Sub-view lives in the hash (#digests); a notification's link names it as ?view=. #upcoming opens the calls with the next scheduled one selected. */
function useHashSub(view: string | null): [Sub, boolean, (s: Sub) => void] {
  const [hash, setHash] = useState("");
  useEffect(() => {
    const read = () => setHash(location.hash.slice(1));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const sub = SUBS.find(([k]) => k === (hash || view))?.[0] ?? "calls";
  return [sub, hash === "upcoming", (s) => { history.replaceState(null, "", `#${s}`); setHash(s); }];
}

const UPLOAD = "M12 16V4M7 9l5-5 5 5M4 20h16", CAL = "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4";

export default function CallsPage() {
  return <Suspense fallback={<main className="page pg"><Loading /></main>}><FromLink /></Suspense>;
}
/** Following another link while already here starts the page again with what it points to. */
function FromLink() {
  const q = useSearchParams();
  return <Calls key={q.toString()} view={q.get("view")} note={q.get("note")} slot={q.get("slot")} digest={q.get("digest")} />;
}

function Calls({ view, note, slot, digest }: Record<"view" | "note" | "slot" | "digest", string | null>) {
  const [sub, upcoming, setSub] = useHashSub(view);
  const clients = useClients();
  const [sched, setSched] = useState<{ open: boolean; call: Scheduled | null }>({ open: false, call: null });
  const { snap, dataChanged, pushToast, setCaptureOpen } = useBrain();
  const next = snap?.scheduled.length ?? 0;

  return (
    <>
      <main className="page pg">
        <PageHead title="Calls" sub={snap && `${count(snap.calls.length, "recorded call")}${next ? ` and ${next} coming up` : ""}. Pick a call to see who was there, what it led to and what it is linked to.`}>
          <button className="hud-btn" onClick={() => setCaptureOpen(true)}><Icon d={UPLOAD} size={15} />Add a transcript</button>
          <button className="hud-btn pri" onClick={() => setSched({ open: true, call: null })}><Icon d={CAL} size={15} />Schedule a call</button>
        </PageHead>
        <Seg label="Calls view" value={sub} options={SUBS} onChange={setSub} />
        {sub === "calls" && <CallsView key={String(upcoming)} upcoming={upcoming} start={note ? `n:${note}` : slot ? `s:${slot}` : null} onEdit={(call) => setSched({ open: true, call })} />}
        {sub === "attention" && <Attention focus={note} />}
        {sub === "digests" && <Digests focus={digest} />}
      </main>
      <Drawer open={sched.open} onClose={() => setSched({ open: false, call: null })} title={sched.call ? "Edit scheduled call" : "Schedule a call"}>
        <ScheduleForm call={sched.call} clients={clients.data ?? []} onDone={() => { setSched({ open: false, call: null }); pushToast({ level: "info", title: "Call saved" }); dataChanged(); }} />
      </Drawer>
    </>
  );
}
