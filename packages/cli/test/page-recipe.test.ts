import { describe, expect, test } from "bun:test";

import { AGENTS } from "@devbox/machine/agent-list.ts";
import { DEFAULT_AGENTS, parseAgentsFlag } from "@devbox/machine/agents.ts";
import { APPS } from "@devbox/machine/app-list.ts";
import { defaultApps, parseAppsFlag } from "@devbox/machine/apps.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import {
  normalizeRefs,
  oldIdsOf,
  parseSkillsFlag,
  refsOfOldId,
} from "@devbox/machine/skill-refs.ts";
import { NO_SKILLS } from "@devbox/machine/skills.ts";
import { TOOLS } from "@devbox/machine/tool-list.ts";
import { DEFAULT_TOOLS, parseToolsFlag } from "@devbox/machine/tools.ts";
import { Option, Result } from "effect";

import {
  AGENTS as PAGE_AGENTS,
  APPS as PAGE_APPS,
  commandFor,
  DEFAULTS,
  INSTALL_URL,
  SKILLS as PAGE_SKILLS,
  TOOLS as PAGE_TOOLS,
} from "../../../apps/hub/lib/recipe.ts";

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
      apps: [...defaultApps(false)],
      tools: [...DEFAULT_TOOLS],
      skills: [...Option.getOrThrow(oldIdsOf(NO_SKILLS))],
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

  test("offers the ids devbox up took before refs, each with its name and the skills devbox up reads it as", () => {
    expect(
      PAGE_SKILLS.map(({ id, name, skills }) => ({ id, name, skills }))
    ).toEqual(
      OLD_SKILL_IDS.map(({ id, name, skills }) => ({ id, name, skills }))
    );
  });

  test("installs from the URL the README gives", () => {
    expect(README).toContain(INSTALL_URL);
  });

  test("builds --agents, --apps, --tools and --skills that devbox up accepts", () => {
    const built = commandFor({
      agents: ["codex", "grok"],
      apps: ["herdr", "orca"],
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
      tools: ["node", "uv"],
      skills: ["tstack", "emil"],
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
    expect(
      Result.getOrThrow(parseSkillsFlag(flagAfter(built.command, "--skills")))
    ).toMatchObject({
      _tag: "Set",
      refs: normalizeRefs([...refsOfOldId("tstack"), ...refsOfOldId("emil")]),
    });
  });

  test("a recipe with no tools says none, which devbox up reads as no tools", () => {
    const built = commandFor({
      agents: [],
      apps: [],
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
      tools: [],
      skills: [],
    });

    if (!built.ok) {
      throw new Error("the recipe was refused");
    }

    expect(
      Result.getOrThrow(parseToolsFlag(flagAfter(built.command, "--tools")))
    ).toMatchObject({ _tag: "Set", ids: [] });
  });
});
