import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { PropsWithChildren } from "react";

import { DataToggle } from "@/components/data-toggle";
import { SET_BONES } from "@/lib/bones";
import { ASK_EARLY } from "@/lib/early";
import { SET_SHELL } from "@/lib/first-paint";
import { PAGE_COLOR } from "@/lib/theme";

const sans = Geist({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-sans",
  weight: "variable",
});

const mono = Geist_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-geist-mono",
  weight: "variable",
});

export const viewport: Viewport = {
  colorScheme: "light dark",
  initialScale: 1,
  themeColor: [
    { color: PAGE_COLOR.light, media: "(prefers-color-scheme: light)" },
    { color: PAGE_COLOR.dark, media: "(prefers-color-scheme: dark)" },
  ],
  width: "device-width",
};

export const metadata: Metadata = {
  description: "Every machine you own, and the agents, apps and runs on each.",
  robots: { follow: false, index: false },
};

const RootLayout = ({ children }: PropsWithChildren) => (
  <html
    className={`${sans.variable} ${mono.variable}`}
    lang="en"
    suppressHydrationWarning
  >
    <head>
      <title>devbox hub</title>
      <script type="module">{SET_SHELL}</script>
      <script type="module">{SET_BONES}</script>
      <script type="module">{ASK_EARLY}</script>
    </head>
    <body>
      {children}
      {process.env.NODE_ENV === "development" ? <DataToggle /> : null}
    </body>
  </html>
);

export default RootLayout;
