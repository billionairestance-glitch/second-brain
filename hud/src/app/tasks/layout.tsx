import type { Metadata } from "next";

export const metadata: Metadata = { title: "Second Brain · Tasks & projects" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
