"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AgentsPage } from "@/components/agents/AgentsPage";
import { Loading } from "@/components/ui/ui";

export default function Page() {
  return <Suspense fallback={<main className="page pg"><Loading /></main>}><FromLink /></Suspense>;
}
/** ?id=<agent> opens a record, ?dept=<department> opens a department, ?approvals=1 opens what is waiting. Following another link while here starts the page again. */
function FromLink() {
  const q = useSearchParams();
  return <AgentsPage key={q.toString()} agent={q.get("id")} dept={q.get("dept")} approvals={q.has("approvals")} />;
}
