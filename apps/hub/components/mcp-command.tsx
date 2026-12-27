"use client";

import { useSyncExternalStore } from "react";

import { Command } from "@/components/command";
import { mcpCommand } from "@/lib/integrations";

const subscribeNever = () => () => null;
const originNow = () => window.location.origin;
const originOnServer = () => "";

/** The command that adds this hub to Claude Code, by the address the page is open at. */
export const McpCommand = () => {
  const origin = useSyncExternalStore(
    subscribeNever,
    originNow,
    originOnServer
  );

  return <Command text={mcpCommand(origin)} />;
};
