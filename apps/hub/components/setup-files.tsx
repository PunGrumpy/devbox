"use client";

import { Dotfiles } from "@/components/dotfiles";
import { TabContext } from "@/lib/files-tab";
import type { Machine } from "@/lib/machines";
import type { Route } from "@/lib/route";

import type { Setup } from "../../../packages/machine/src/setup";

interface SetupFilesProps {
  machines: readonly Machine[];
  now: number;
  route: Extract<Route, { kind: "dotfiles" }>;
  setup: Setup;
}

/** The files of a setup, with their versions and the machines that have them. */
export const SetupFiles = ({ setup, ...props }: SetupFilesProps) => (
  <TabContext value={setup}>
    <Dotfiles {...props} />
  </TabContext>
);
