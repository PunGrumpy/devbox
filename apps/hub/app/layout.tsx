import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { PropsWithChildren } from "react";

import { DataToggle } from "@/components/data-toggle";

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
  weight: "variable",
});

export const viewport: Viewport = {
  colorScheme: "light dark",
  initialScale: 1,
  themeColor: [
    { color: "#efede9", media: "(prefers-color-scheme: light)" },
    { color: "#131211", media: "(prefers-color-scheme: dark)" },
  ],
  width: "device-width",
};

export const metadata: Metadata = {
  description: "Every machine you own, and the agents, apps and runs on each.",
  robots: { follow: false, index: false },
  title: "devbox hub",
};

const SET_SHELL = `let side="shown";try{if(localStorage.getItem("devbox.side")==="folded")side="folded"}catch{}const shell=document.querySelector(".shell");shell?.setAttribute("data-side",side);if(!/^(#\\/?)?$/.test(location.hash))shell?.setAttribute("data-elsewhere","")`;

const RootLayout = ({ children }: PropsWithChildren) => (
  <html className={`${sans.variable} ${mono.variable}`} lang="en">
    <body>
      {children}
      <script type="module">{SET_SHELL}</script>
      {process.env.NODE_ENV === "development" ? <DataToggle /> : null}
    </body>
  </html>
);

export default RootLayout;
