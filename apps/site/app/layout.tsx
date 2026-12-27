import "./globals.css";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { PropsWithChildren } from "react";

import { DEFINITION } from "@/lib/content";

const sans = localFont({
  display: "block",
  preload: false,
  src: "./fonts/geist.woff2",
  variable: "--font-geist-sans",
  weight: "400 600",
});

const mono = localFont({
  adjustFontFallback: false,
  display: "block",
  preload: false,
  src: "./fonts/geist-mono.woff2",
  variable: "--font-geist-mono",
  weight: "400",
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
  description: DEFINITION,
  title: "devbox: projects and coding agents on machines you own",
};

const RootLayout = ({ children }: PropsWithChildren) => (
  <html className={`${sans.variable} ${mono.variable}`} lang="en">
    <body className="bg-page text-fg">{children}</body>
  </html>
);

export default RootLayout;
