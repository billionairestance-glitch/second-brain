"use client";
import { Header } from "@/components/hud/Header";
import { useBrain } from "@/lib/brain/BrainProvider";
import { DensityPanel, GaugesPanel } from "@/components/deck/Panels";
import { HoloCore } from "@/components/core/HoloCore";
import { CaptureTimeline } from "@/components/deck/Timeline";
import { NextCallCard, TodaysTasks } from "@/components/home/HomeTop";

/** Home, top to bottom: next call, today's tasks, the knowledge graph (Holo Core), recently added. */
export default function Home() {
  const { error, refetch } = useBrain();
  return (
    <>
      <Header />
      {error && (
        <div className="alert" role="alert" style={{ margin: "14px 28px 0" }}>
          ● MEMORY CORE OFFLINE · {error} <button className="hud-btn" onClick={() => void refetch()} style={{ marginLeft: "auto" }}>RETRY</button>
        </div>
      )}
      <main>
        <div className="home-top">
          <NextCallCard />
          <TodaysTasks />
        </div>
        <HoloCore left={<><GaugesPanel index={2} /><DensityPanel index={3} /></>} />
      </main>
      <div className="full">
        <CaptureTimeline index={4} />
      </div>
    </>
  );
}
