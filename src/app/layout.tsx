import type { Metadata } from "next";
import { Chakra_Petch } from "next/font/google";
import { GeistMono } from "geist/font/mono";
import { GeistPixelCircle } from "geist/font/pixel/circle";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

const chakra = Chakra_Petch({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-chakra" });

export const metadata: Metadata = {
  title: "Mirus — Combinatorial Invention Studio",
  description: "Build viable software concepts from proven Technical Primitives.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistPixelCircle.variable} ${chakra.variable}`}>
      <body>{children}</body>
    </html>
  );
}
