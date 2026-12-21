import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { PropsWithChildren } from "react";

import { DEFINITION } from "@/lib/content";

const sans = Geist({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-sans",
  weight: "variable",
});

const mono = Geist_Mono({
  display: "swap",
  preload: false,
  subsets: ["latin"],
  variable: "--font-geist-mono",
  weight: "400",
});

export const viewport: Viewport = {
  colorScheme: "dark",
  initialScale: 1,
  themeColor: "#131211",
  width: "device-width",
};

export const metadata: Metadata = {
  description: DEFINITION,
  title: "devbox: run coding agents on machines you own",
};

const RootLayout = ({ children }: PropsWithChildren) => (
  <html className={`${sans.variable} ${mono.variable}`} lang="en">
    <body className="bg-page text-fg">{children}</body>
  </html>
);

export default RootLayout;
