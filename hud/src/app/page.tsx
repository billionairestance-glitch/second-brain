"use client";
import { Header } from "@/components/hud/Header";
import { useBrain } from "@/lib/brain/BrainProvider";
import { DensityPanel, EventStream, GaugesPanel, PriorityQueue, SubsystemsPanel } from "@/components/deck/Panels";
import { Command, Orb } from "@/components/deck/Center";
import { CaptureTimeline } from "@/components/deck/Timeline";

export default function CommandDeck() {
  const { error, refetch } = useBrain();
  return (
    <>
      <Header />
      {error && (
        <div className="alert" role="alert" style={{ margin: "14px 28px 0" }}>
          ● MEMORY CORE OFFLINE · {error} <button className="hud-btn" onClick={() => void refetch()} style={{ marginLeft: "auto" }}>RETRY</button>
        </div>
      )}
      <main className="deck">
        <div className="col">
          <SubsystemsPanel index={0} />
          <DensityPanel index={1} />
        </div>
        <div className="col center-col">
          <Orb />
          <Command />
        </div>
        <div className="col">
          <GaugesPanel index={2} />
          <PriorityQueue index={3} />
          <EventStream index={4} />
        </div>
      </main>
      <div className="full">
        <CaptureTimeline index={5} />
      </div>
    </>
  );
}
