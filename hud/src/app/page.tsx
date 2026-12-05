"use client";
import { Header } from "@/components/hud/Header";
import { useBrain } from "@/lib/brain/BrainProvider";
import { DensityPanel, GaugesPanel, PriorityQueue } from "@/components/deck/Panels";
import { HoloCore } from "@/components/core/HoloCore";
import { CaptureTimeline } from "@/components/deck/Timeline";

/** Home: the Command Deck and the Holo Core in one page. */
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
        <HoloCore left={<><PriorityQueue index={0} /><GaugesPanel index={1} /><DensityPanel index={2} /></>} />
      </main>
      <div className="full">
        <CaptureTimeline index={3} />
      </div>
    </>
  );
}
