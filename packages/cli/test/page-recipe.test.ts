import { describe, expect, test } from "bun:test";

import { AGENTS } from "@devbox/machine/agent-list.ts";
import { DEFAULT_AGENTS, parseAgentsFlag } from "@devbox/machine/agents.ts";
import { APPS } from "@devbox/machine/app-list.ts";
import {
  defaultApps,
  normalizeApps,
  parseAppsFlag,
} from "@devbox/machine/apps.ts";
import { skillRefOf } from "@devbox/machine/fields.ts";
import {
  normalizeRefs,
  parseSkillsFlag,
  refText,
} from "@devbox/machine/skill-refs.ts";
import { NO_SKILLS } from "@devbox/machine/skills.ts";
import { TOOLS } from "@devbox/machine/tool-list.ts";
import {
  DEFAULT_TOOLS,
  normalizeTools,
  parseToolsFlag,
} from "@devbox/machine/tools.ts";
import { Result } from "effect";

import {
  AGENTS as PAGE_AGENTS,
  APPS as PAGE_APPS,
  commandFor,
  DEFAULTS,
  INSTALL_URL,
  TOOLS as PAGE_TOOLS,
} from "../../../apps/hub/lib/recipe.ts";
import {
  refsOf,
  skillRefOf as pageSkillRefOf,
} from "../../../apps/hub/lib/skills.ts";
import { REFUSED_SKILLS } from "./support/skills.ts";

const GOOD_REFS = [
  "vercel/turborepo",
  "vercel/turborepo@turborepo",
  "Vercel-Labs/agent-skills@react-best-practices",
  "a/b",
  "acme/.github",
  "acme/_skills",
  "acme/skills.v2@one-2",
  `${"a".repeat(39)}/${"s".repeat(100)}@${"k".repeat(64)}`,
] as const;

const README = await Bun.file(
  new URL("../../../README.md", import.meta.url)
).text();

const flagAfter = (command: string, flag: string) =>
  command.split(" ")[command.split(" ").indexOf(flag) + 1] ?? "";

describe("the hub page's New machine", () => {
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
      skills: refsOf(NO_SKILLS.map(refText)),
    });
  });

  test("ticks no app, so its command names none and devbox up sets up none", () => {
    expect(DEFAULTS.apps).toEqual([]);

    const built = commandFor({
      ...DEFAULTS,
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
      ops: [],
    });

    if (!built.ok) {
      throw new Error("the recipe was refused");
    }

    expect(flagAfter(built.command, "--apps")).toBe("none");
    expect(
      Result.getOrThrow(parseAppsFlag(flagAfter(built.command, "--apps")))
    ).toEqual(normalizeApps([]));
  });

  test("offers the apps devbox up sets up", () => {
    expect(PAGE_APPS.map((app) => app.id)).toEqual(APPS.map((app) => app.id));
  });

  test("offers the tools devbox up installs", () => {
    expect(PAGE_TOOLS.map((tool) => tool.id)).toEqual(
      TOOLS.map((tool) => tool.id)
    );
  });

  test("takes as a skill exactly the refs devbox up takes, and refuses what it refuses", () => {
    for (const word of [...GOOD_REFS, ...REFUSED_SKILLS]) {
      expect({ word, page: pageSkillRefOf(word) !== null }).toEqual({
        word,
        page: Result.isSuccess(skillRefOf(word)),
      });
    }

    expect(GOOD_REFS.filter((word) => pageSkillRefOf(word) === null)).toEqual(
      []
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
      ops: [],
      tools: ["node", "uv"],
      skills: refsOf(["vercel/turborepo", "acme/skills@grill-me"]),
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
    ).toEqual(
      normalizeRefs([
        { repo: "vercel/turborepo", skill: null },
        { repo: "acme/skills", skill: "grill-me" },
      ])
    );
  });

  test("a recipe with no tools says none, which devbox up reads as no tools", () => {
    const built = commandFor({
      agents: [],
      apps: [],
      hub: { join: null, key: "made-up-key" },
      name: "edge-7",
      ops: [],
      tools: [],
      skills: [],
    });

    if (!built.ok) {
      throw new Error("the recipe was refused");
    }

    expect(
      Result.getOrThrow(parseToolsFlag(flagAfter(built.command, "--tools")))
    ).toEqual(normalizeTools([]));
  });
});
