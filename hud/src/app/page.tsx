"use client";
import { Header } from "@/components/hud/Header";
import { useBrain } from "@/lib/brain/BrainProvider";
import { HoloCore } from "@/components/core/HoloCore";
import { RecentlyAdded } from "@/components/home/RecentlyAdded";
import { NextCallCard, TodaysTasks } from "@/components/home/HomeTop";
import { ProjectGantt } from "@/components/home/ProjectGantt";

/** Home, top to bottom: the relation map (Holo Core), next call + today's tasks, project timeline (Gantt), recently added. */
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
        <HoloCore />
        <div className="home-top">
          <NextCallCard />
          <TodaysTasks />
        </div>
      </main>
      <div className="full">
        <ProjectGantt index={2} />
        <RecentlyAdded index={3} />
      </div>
    </>
  );
}
