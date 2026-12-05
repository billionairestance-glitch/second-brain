import type { Metadata } from "next";

export const metadata: Metadata = { title: "Second Brain · Ask" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
