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

const FOLD_BEFORE_PAINT = `try{if(localStorage.getItem("devbox.side")==="folded")document.querySelector(".shell").dataset.side="folded"}catch{}`;

const RootLayout = ({ children }: PropsWithChildren) => (
  <html className={`${sans.variable} ${mono.variable}`} lang="en">
    <body>
      {children}
      <script type="module">{FOLD_BEFORE_PAINT}</script>
      {process.env.NODE_ENV === "development" ? <DataToggle /> : null}
    </body>
  </html>
);

export default RootLayout;
