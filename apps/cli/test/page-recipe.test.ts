import { describe, expect, test } from "bun:test";

import { Result } from "effect";

import {
  AGENTS as PAGE_AGENTS,
  APPS as PAGE_APPS,
  commandFor,
  DEFAULT_AGENTS,
  INSTALL_URL,
} from "../../hub/lib/recipe.ts";
import { AGENTS, parseAgentsFlag } from "../src/machine/agents.ts";
import { APPS } from "../src/machine/app-list.ts";
import { parseAppsFlag } from "../src/machine/apps.ts";

const README = await Bun.file(
  new URL("../../../README.md", import.meta.url)
).text();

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

  test("installs from the URL the README gives", () => {
    expect(README).toContain(INSTALL_URL);
  });

  test("builds --agents and --apps that devbox up accepts", () => {
    const built = commandFor({
      access: { kind: "paste" },
      agents: ["codex", "grok"],
      apps: ["herdr", "orca"],
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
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
  });
});
