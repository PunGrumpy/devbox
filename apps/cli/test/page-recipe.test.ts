import { describe, expect, test } from "bun:test";

import { Result } from "effect";

import {
  AGENTS as PAGE_AGENTS,
  APPS as PAGE_APPS,
  commandFor,
  DEFAULT_AGENTS,
  INSTALL_URL,
  TEMPLATES,
  TOOLS as PAGE_TOOLS,
} from "../../hub/lib/recipe.ts";
import { AGENTS } from "../src/machine/agent-list.ts";
import { parseAgentsFlag } from "../src/machine/agents.ts";
import { APPS } from "../src/machine/app-list.ts";
import { parseAppsFlag } from "../src/machine/apps.ts";
import { TOOLS } from "../src/machine/tool-list.ts";
import { parseToolsFlag } from "../src/machine/tools.ts";

const README = await Bun.file(
  new URL("../../../README.md", import.meta.url)
).text();

const known = (ids: readonly string[], list: readonly { id: string }[]) =>
  ids.every((id) => list.some((entry) => entry.id === id));

const flagAfter = (command: string, flag: string) =>
  command.split(" ")[command.split(" ").indexOf(flag) + 1] ?? "";

describe("the hub page's Add a machine", () => {
  test("offers the agents devbox up installs, with the same defaults", () => {
    expect(PAGE_AGENTS.map((agent) => agent.id)).toEqual(
      AGENTS.map((agent) => agent.id)
    );
    expect(DEFAULT_AGENTS).toEqual(
      AGENTS.filter((agent) => agent.byDefault).map((agent) => agent.id)
    );
  });

  test("offers the apps devbox up sets up", () => {
    expect(PAGE_APPS.map((app) => app.id)).toEqual(APPS.map((app) => app.id));
  });

  test("offers the tools devbox up installs", () => {
    expect(PAGE_TOOLS.map((tool) => tool.id)).toEqual(
      TOOLS.map((tool) => tool.id)
    );
  });

  test("every template names only agents, apps and tools devbox up knows", () => {
    for (const { spec } of TEMPLATES) {
      expect(known(spec.agents, AGENTS)).toBe(true);
      expect(known(spec.apps, APPS)).toBe(true);
      expect(known(spec.tools, TOOLS)).toBe(true);
    }
  });

  test("installs from the URL the README gives", () => {
    expect(README).toContain(INSTALL_URL);
  });

  test("builds --agents, --apps and --tools that devbox up accepts", () => {
    const built = commandFor({
      access: { kind: "paste" },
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
      access: { kind: "paste" },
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
