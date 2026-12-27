"use client";

import { useSyncExternalStore } from "react";

import { Command } from "@/components/command";
import { mcpCommand } from "@/lib/integrations";

const subscribeNever = () => () => null;
const originNow = () => window.location.origin;
const originOnServer = () => "";

export const McpCommand = () => {
  const origin = useSyncExternalStore(
    subscribeNever,
    originNow,
    originOnServer
  );

  return <Command text={mcpCommand(origin)} />;
};
