import type { Metadata } from "next";
import { Orbitron, Rajdhani, Share_Tech_Mono } from "next/font/google";
import { Background } from "@/components/hud/Background";
import { Providers } from "@/components/Providers";
import "./globals.css";

const orbitron = Orbitron({ variable: "--font-orbitron", subsets: ["latin"], weight: ["500", "700", "900"] });
const rajdhani = Rajdhani({ variable: "--font-rajdhani", subsets: ["latin"], weight: ["500", "600", "700"] });
const mono = Share_Tech_Mono({ variable: "--font-share-tech-mono", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: "Second Brain · Command Deck",
  description: "Personal knowledge HUD",
  referrer: "no-referrer",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${orbitron.variable} ${rajdhani.variable} ${mono.variable}`}>
      <body>
        <Background />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
