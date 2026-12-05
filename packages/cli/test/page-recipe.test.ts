import { describe, expect, test } from "bun:test";

import { Option, Result } from "effect";

import {
  AGENTS as PAGE_AGENTS,
  APPS as PAGE_APPS,
  commandFor,
  DEFAULTS,
  INSTALL_URL,
  TOOLS as PAGE_TOOLS,
} from "../../../apps/hub/lib/recipe.ts";
import { AGENTS } from "../src/machine/agent-list.ts";
import { DEFAULT_AGENTS, parseAgentsFlag } from "../src/machine/agents.ts";
import { APPS } from "../src/machine/app-list.ts";
import { appsBefore, parseAppsFlag } from "../src/machine/apps.ts";
import { TOOLS } from "../src/machine/tool-list.ts";
import { DEFAULT_TOOLS, parseToolsFlag } from "../src/machine/tools.ts";

const README = await Bun.file(
  new URL("../../../README.md", import.meta.url)
).text();

const flagAfter = (command: string, flag: string) =>
  command.split(" ")[command.split(" ").indexOf(flag) + 1] ?? "";

describe("the hub page's Add a machine", () => {
  test("offers the agents devbox up installs", () => {
    expect(PAGE_AGENTS.map((agent) => agent.id)).toEqual(
      AGENTS.map((agent) => agent.id)
    );
  });

  test("ticks what devbox up gives a machine that names nothing, the defaults a spoke reports as chosen", () => {
    expect(DEFAULTS).toEqual({
      agents: [...DEFAULT_AGENTS],
      apps: [...appsBefore(Option.none(), false)],
      tools: [...DEFAULT_TOOLS],
    });
  });

  test("offers the apps devbox up sets up", () => {
    expect(PAGE_APPS.map((app) => app.id)).toEqual(APPS.map((app) => app.id));
  });

  test("offers the tools devbox up installs", () => {
    expect(PAGE_TOOLS.map((tool) => tool.id)).toEqual(
      TOOLS.map((tool) => tool.id)
    );
  });

  test("installs from the URL the README gives", () => {
    expect(README).toContain(INSTALL_URL);
  });

  test("builds --agents, --apps and --tools that devbox up accepts", () => {
    const built = commandFor({
      agents: ["codex", "grok"],
      apps: ["herdr", "orca"],
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
      tools: ["node", "uv"],
    });

    if (!built.ok) {
      throw new Error("the recipe was refused");
    }

    expect(
      Result.isSuccess(parseAgentsFlag(flagAfter(built.command, "--agents")))
    ).toBe(true);
    expect(
      Result.isSuccess(parseAppsFlag(flagAfter(built.command, "--apps")))
    ).toBe(true);
    expect(
      Result.isSuccess(parseToolsFlag(flagAfter(built.command, "--tools")))
    ).toBe(true);
  });

  test("a recipe with no tools says none, which devbox up reads as no tools", () => {
    const built = commandFor({
      agents: [],
      apps: [],
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
      tools: [],
    });

    if (!built.ok) {
      throw new Error("the recipe was refused");
    }

    expect(
      Result.getOrThrow(parseToolsFlag(flagAfter(built.command, "--tools")))
    ).toMatchObject({ _tag: "Set", ids: [] });
  });
});
