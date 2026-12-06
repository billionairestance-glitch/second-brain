import type { Metadata } from "next";

export const metadata: Metadata = { title: "Second Brain · Library" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
