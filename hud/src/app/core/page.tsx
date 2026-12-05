"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The Holo Core now lives on the home page; keep old /core/ links working. */
export default function CoreRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/"); }, [router]);
  return null;
}
