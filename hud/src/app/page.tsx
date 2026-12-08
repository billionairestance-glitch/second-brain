"use client";
import { useBrain } from "@/lib/brain/BrainProvider";
import { HoloCore } from "@/components/core/HoloCore";
import { RecentlyAdded } from "@/components/home/RecentlyAdded";
import { NextCallCard, QuickCommands, TodaysTasks } from "@/components/home/HomeTop";
import { ProjectGantt } from "@/components/home/ProjectGantt";

/** Deck, top to bottom: the relation map, quick commands, next call + today's tasks, project timeline (Gantt), recently added. */
export default function Home() {
  const { error, refetch } = useBrain();
  return (
    <main>
      {error && (
        <div className="alert" role="alert" style={{ margin: "18px 22px 0" }}>
          ● Can’t load your data · {error} <button className="hud-btn" onClick={() => void refetch()} style={{ marginLeft: "auto" }}>Retry</button>
        </div>
      )}
      <HoloCore />
      <div className="full">
        <QuickCommands />
        <div className="home-top">
          <NextCallCard />
          <TodaysTasks />
        </div>
        <ProjectGantt index={3} />
        <RecentlyAdded index={4} />
      </div>
    </main>
  );
}
