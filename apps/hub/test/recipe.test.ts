import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AGENTS,
  APPS,
  commandFor,
  INSTALL_URL,
  targetProblems,
  TOOLS,
} from "@/lib/recipe";
import type {
  AgentId,
  AppId,
  Recipe,
  RecipeHub,
  Target,
  ToolId,
} from "@/lib/recipe";
import { refsOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

const KEY = "-pub-key-123";
const CODE = "code-abc_123";
const URL = "https://hub.example.com";

const JOIN: RecipeHub = { key: KEY, join: { code: CODE, url: URL } };
const TRUST: RecipeHub = { key: KEY, join: null };

const recipe = (fields: Partial<Recipe> = {}) => {
  const value: Recipe = {
    agents: ["claude", "codex"],
    apps: [],
    hub: JOIN,
    name: "edge-7",
    skills: [],
    tools: [],
    ...fields,
  };

  return value;
};

const target = (fields: Partial<Target> = {}) => {
  const value: Target = {
    host: "edge-7",
    jump: null,
    name: "edge-7",
    port: 22,
    user: "pun",
    ...fields,
  };

  return value;
};

const built = (input: Recipe) => {
  const result = commandFor(input);

  if (!result.ok) {
    throw new Error(`refused: ${JSON.stringify(result.problems)}`);
  }

  return result.command;
};

const stubs = mkdtempSync(path.join(tmpdir(), "recipe-"));
const PRINT_WORDS = String.raw`printf '%s\0' "$@"`;

const stub = (name: string, body: string) => {
  const file = path.join(stubs, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
};

stub("curl", `cat <<'EOF'\n${PRINT_WORDS}\nEOF`);

afterAll(() => {
  rmSync(stubs, { force: true, recursive: true });
});

const wordsOf = (command: string) => {
  const run = Bun.spawnSync(["sh", "-c", command], {
    env: { HOME: process.env.HOME, PATH: `${stubs}:/usr/bin:/bin` },
  });

  expect(run.exitCode).toBe(0);

  return run.stdout.toString().split("\0").slice(0, -1);
};

const upWords = (input: Recipe) => wordsOf(built(input));

const toolsWord = (tools: readonly ToolId[]) => {
  const words = upWords(recipe({ tools }));

  return words[words.indexOf("--tools") + 1];
};

const skillsWord = (skills: readonly SkillRef[]) => {
  const words = upWords(recipe({ skills }));

  return words[words.indexOf("--skills") + 1];
};

describe("commandFor on the machine", () => {
  test("installs devbox, names the machine, and joins the hub with its code", () => {
    expect(built(recipe())).toBe(
      `curl -fsSL ${INSTALL_URL} | sh -s -- up --name edge-7 --agents claude,codex --apps none --tools none --skills none --spoke --trust=${KEY} --hub-url ${URL} --join=${CODE}`
    );
  });

  test("a code that starts with '-' stays one word with --join, so devbox reads it as the code", () => {
    const words = upWords(
      recipe({ hub: { join: { code: "-made-up-code", url: URL }, key: KEY } })
    );

    expect(words).toContain("--join=-made-up-code");
    expect(words).not.toContain("--join");
  });

  test("on a hub without Cloudflare, it trusts the hub's key and joins nothing", () => {
    expect(upWords(recipe({ hub: TRUST }))).toEqual([
      "up",
      "--name",
      "edge-7",
      "--agents",
      "claude,codex",
      "--apps",
      "none",
      "--tools",
      "none",
      "--skills",
      "none",
      "--spoke",
      `--trust=${KEY}`,
    ]);
  });

  test("always says which agents, so devbox never stops to ask", () => {
    expect(upWords(recipe({ agents: [] }))).toContain("none");
  });

  test("always says which tools, so the page's choice wins over devbox's defaults", () => {
    expect(toolsWord([])).toBe("none");
    expect(toolsWord(["node", "uv"])).toBe("node,uv");
  });

  test("always says which skills, so a new machine gets exactly the ones ticked", () => {
    expect(skillsWord([])).toBe("none");
    expect(
      skillsWord(refsOf(["vercel/turborepo", "acme/skills@grill-me"]))
    ).toBe("vercel/turborepo,acme/skills@grill-me");
  });
});

const AGENT_SETS: readonly (readonly AgentId[])[] = [
  [],
  ["claude"],
  AGENTS.map(({ id }) => id),
];

const APP_SETS: readonly (readonly AppId[])[] = [
  [],
  ["rex"],
  APPS.map(({ id }) => id),
];

const TOOL_SETS: readonly (readonly ToolId[])[] = [
  [],
  TOOLS.map(({ id }) => id),
];

const SKILL_SETS: readonly (readonly SkillRef[])[] = [
  [],
  refsOf(["vercel/turborepo", "acme/skills@grill-me", "acme/skills@one"]),
];

const expectedUp = ({ agents, apps, hub, name, skills, tools }: Recipe) => [
  "up",
  "--name",
  name,
  "--agents",
  agents.length === 0 ? "none" : agents.join(","),
  "--apps",
  apps.length === 0 ? "none" : apps.join(","),
  "--tools",
  tools.length === 0 ? "none" : tools.join(","),
  "--skills",
  skills.length === 0 ? "none" : skills.join(","),
  "--spoke",
  `--trust=${hub.key}`,
  ...(hub.join === null
    ? []
    : ["--hub-url", hub.join.url, `--join=${hub.join.code}`]),
];

describe("commandFor, every combination", () => {
  for (const agents of AGENT_SETS) {
    for (const apps of APP_SETS) {
      for (const tools of TOOL_SETS) {
        for (const skills of SKILL_SETS) {
          for (const hub of [JOIN, TRUST]) {
            const input = recipe({ agents, apps, hub, skills, tools });

            test(
              JSON.stringify({
                agents,
                apps,
                tools,
                skills,
                join: hub.join !== null,
              }),
              () => {
                expect(upWords(input)).toEqual(expectedUp(input));
              }
            );
          }
        }
      }
    }
  }
});

const refused = (input: Recipe) => {
  const result = commandFor(input);

  return result.ok ? [] : Object.keys(result.problems).toSorted();
};

const refusedTarget = (input: Target) =>
  Object.keys(targetProblems(input)).toSorted();

describe("commandFor refuses what could carry a shell word", () => {
  test.each([
    "",
    "-edge",
    "edge 7",
    "edge;id",
    "edge'7",
    "edge_7",
    "a".repeat(64),
  ])("name %j", (name) => {
    expect(refused(recipe({ name }))).toEqual(["name"]);
  });

  test.each([
    { ...JOIN, key: "key'; id; '" },
    { ...TRUST, key: "" },
    { key: KEY, join: { code: "a b", url: URL } },
    { key: KEY, join: { code: CODE, url: "https://hub.example.com/'x" } },
    { key: KEY, join: { code: CODE, url: "ftp://hub.example.com" } },
  ])("hub %j", (hub) => {
    expect(refused(recipe({ hub }))).toEqual(["hub"]);
  });
});

describe("targetProblems refuses what could carry an ssh option or a shell word", () => {
  test("takes a plain target, with or without jump hosts and another port", () => {
    for (const fields of [
      {},
      { port: 2222 },
      { jump: "bastion.example.com" },
      { jump: "ops@bastion.example.com:2200,edge-1" },
      { jump: "bastion", port: 2022, user: "_admin" },
    ]) {
      expect(refusedTarget(target(fields))).toEqual([]);
    }
  });

  test.each([
    ["host", { host: "-oProxyCommand=touch /tmp/x" }],
    ["host", { host: "edge-7 -oProxyCommand=x" }],
    ["host", { host: "edge-7'; touch /tmp/x; '" }],
    ["host", { host: "" }],
    ["user", { user: "-lroot" }],
    ["user", { user: "pun x" }],
    ["user", { user: "$(id)" }],
    ["user", { user: "" }],
    ["port", { port: 0 }],
    ["port", { port: 65_536 }],
    ["port", { port: Number.NaN }],
    ["port", { port: 22.5 }],
    ["jump", { jump: "-oProxyCommand=x" }],
    ["jump", { jump: "bastion,-x" }],
    ["jump", { jump: "bastion host" }],
    ["jump", { jump: "[::1]" }],
    ["jump", { jump: "bastion:0" }],
    ["jump", { jump: "ops@bastion.example.com:65536" }],
    ["jump", { jump: "a,b,c,d,e" }],
    ["name", { name: "edge;id" }],
  ] as const)("%s %j", (field, fields) => {
    expect(refusedTarget(target(fields))).toEqual([field]);
  });

  test("names every field that is wrong at once", () => {
    expect(refusedTarget(target({ host: "-x", name: "", user: "-y" }))).toEqual(
      ["host", "name", "user"]
    );
  });
});

const HOSTILE = "aZ09._-~/@:,=+ '\"`$;|&()<>*?[]{}\\\n#!";

const seeded = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;

    return state / 2_147_483_648;
  };
};

const random = seeded(7);

const hostile = () =>
  Array.from({ length: 1 + Math.floor(random() * 8) }, () =>
    HOSTILE.charAt(Math.floor(random() * HOSTILE.length))
  ).join("");

describe("nothing accepted runs something else", () => {
  test("for any accepted name, devbox gets exactly the words meant", () => {
    let accepted = 0;

    for (let round = 0; round < 300; round += 1) {
      const input = recipe({ name: hostile() });

      if (commandFor(input).ok) {
        accepted += 1;
        expect(upWords(input)).toEqual(expectedUp(input));
      }
    }

    expect(accepted).toBeGreaterThan(0);
  });

  test("any accepted host, user or jump is one word that no shell or ssh reads as more", () => {
    const FIELDS = ["host", "jump", "user"] as const;
    let accepted = 0;

    for (let round = 0; round < 600; round += 1) {
      const field = FIELDS[round % FIELDS.length] ?? "host";
      const value = hostile();

      if (refusedTarget(target({ [field]: value })).length === 0) {
        accepted += 1;
        expect(value).toMatch(/^\w[\w.:@,-]*$/u);
      }
    }

    expect(accepted).toBeGreaterThan(0);
  });
});
