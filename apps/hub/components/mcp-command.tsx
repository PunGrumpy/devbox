"use client";

import { Command } from "@/components/command";
import { useOrigin } from "@/components/origin";
import { mcpCommand } from "@/lib/integrations";

export const McpCommand = () => <Command text={mcpCommand(useOrigin())} />;
