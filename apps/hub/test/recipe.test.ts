import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { z } from "zod";

import { TOO_LONG, WITHOUT_ROOT } from "@/lib/host";
import { OPS } from "@/lib/provision";
import {
  AGENTS,
  APPS,
  commandFor,
  INSTALL_URL,
  rootCommand,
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
    ops: ["project", "deploy"],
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
const PRINT_WORDS = String.raw`printf '%s\0' "$@" "in DEVBOX_JOIN: $DEVBOX_JOIN"`;

const stub = (name: string, body: string) => {
  const file = path.join(stubs, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
};

stub("curl", `cat <<'EOF'\n${PRINT_WORDS}\nEOF`);

afterAll(() => {
  rmSync(stubs, { force: true, recursive: true });
});

const upWords = (input: Recipe) => {
  const ran = { exitCode: -1, words: [""] };

  beforeAll(() => {
    const { exitCode, stdout } = Bun.spawnSync(["sh", "-c", built(input)], {
      env: { HOME: process.env.HOME, PATH: `${stubs}:/usr/bin:/bin` },
    });

    ran.exitCode = exitCode;
    ran.words = stdout.toString().split("\0").slice(0, -1);
  });

  return () => {
    expect(ran.exitCode).toBe(0);

    return ran.words;
  };
};

const wordAfter = (flag: string, words: readonly string[]) =>
  words[words.indexOf(flag) + 1];

describe("commandFor on the machine", () => {
  const dashedCode = upWords(
    recipe({ hub: { join: { code: "-made-up-code", url: URL }, key: KEY } })
  );

  const trusting = upWords(recipe({ hub: TRUST }));
  const noAgents = upWords(recipe({ agents: [] }));
  const noTools = upWords(recipe({ tools: [] }));
  const twoTools = upWords(recipe({ tools: ["node", "uv"] }));
  const noSkills = upWords(recipe({ skills: [] }));

  const twoSkills = upWords(
    recipe({ skills: refsOf(["vercel/turborepo", "acme/skills@grill-me"]) })
  );

  test("installs devbox, names the machine, and joins the hub with its code", () => {
    expect(built(recipe())).toBe(
      `curl -fsSL ${INSTALL_URL} | DEVBOX_JOIN=${CODE} sh -s -- up --name edge-7 --agents claude,codex --apps none --tools none --skills none --spoke --trust=${KEY} --hub-url ${URL} --ops project,deploy,workspace`
    );
  });

  test("the code goes in the environment, which no process list shows, whatever it starts with", () => {
    const words = dashedCode();

    expect(words.at(-1)).toBe("in DEVBOX_JOIN: -made-up-code");
    expect(
      words.slice(0, -1).filter((word) => word.includes("made-up-code"))
    ).toEqual([]);
  });

  test("on a hub without Cloudflare, it trusts the hub's key and joins nothing", () => {
    expect(trusting()).toEqual([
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
      "in DEVBOX_JOIN: ",
    ]);
  });

  test("always says which agents, so devbox never stops to ask", () => {
    expect(noAgents()).toContain("none");
  });

  test("always says which tools, so the page's choice wins over what the machine had", () => {
    expect(wordAfter("--tools", noTools())).toBe("none");
    expect(wordAfter("--tools", twoTools())).toBe("node,uv");
  });

  test("always says which skills, so a new machine gets exactly the ones ticked", () => {
    expect(wordAfter("--skills", noSkills())).toBe("none");
    expect(wordAfter("--skills", twoSkills())).toBe(
      "vercel/turborepo,acme/skills@grill-me"
    );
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

const expectedUp = ({
  agents,
  apps,
  hub,
  name,
  ops,
  skills,
  tools,
}: Recipe) => [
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
    : ["--hub-url", hub.join.url, "--ops", [...ops, "workspace"].join(",")]),
  `in DEVBOX_JOIN: ${hub.join?.code ?? ""}`,
];

describe("commandFor, every combination", () => {
  for (const agents of AGENT_SETS) {
    for (const apps of APP_SETS) {
      for (const tools of TOOL_SETS) {
        for (const skills of SKILL_SETS) {
          for (const hub of [JOIN, TRUST]) {
            const input = recipe({ agents, apps, hub, skills, tools });
            const words = upWords(input);

            test(
              JSON.stringify({
                agents,
                apps,
                tools,
                skills,
                join: hub.join !== null,
              }),
              () => {
                expect(words()).toEqual(expectedUp(input));
              }
            );
          }
        }
      }
    }
  }
});

const devboxUp = z
  .object({ most: z.number(), ops: z.array(z.string()), says: z.string() })
  .parse(
    await new Response(
      Bun.spawn([
        process.execPath,
        path.join(import.meta.dir, "hub-side", "without-root.ts"),
      ]).stdout
    ).json()
  );

describe("the page's words and ops for devboxd", () => {
  test("say what a hub misses without it as devbox up does", () => {
    expect(WITHOUT_ROOT).toBe(devboxUp.says);
  });

  test("say how long a report the hub reads, as the hub measures it", () => {
    expect(TOO_LONG).toBe(
      `longer than the ${devboxUp.most / 1024} KiB the hub reads`
    );
  });

  test("are ops that devbox up takes in --ops, whichever are ticked", () => {
    const [, ops = ""] =
      rootCommand(
        CODE,
        OPS.map(({ op }) => op)
      )?.split(" --ops ") ?? [];

    expect(ops.split(",").filter((op) => !devboxUp.ops.includes(op))).toEqual(
      []
    );
  });
});

describe("rootCommand", () => {
  test("installs the newest devbox, and adds root and its ops to the flags the machine has", () => {
    expect(rootCommand(CODE, ["project"])).toBe(
      `curl -fsSL ${INSTALL_URL} | DEVBOX_JOIN=${CODE} sh -s -- up --root --ops project,workspace`
    );
    expect(rootCommand(CODE, [])).toEndWith(" up --root --ops workspace");
  });

  test.each(["", "a code", "code;id", "$(id)"])(
    "refuses the code %j",
    (code) => {
      expect(rootCommand(code, [])).toBeNull();
    }
  );

  test.each(["", "a op", "op;id", "$(id)"])("refuses the op %j", (op) => {
    expect(rootCommand(CODE, ["project", op])).toBeNull();
  });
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

  test("an op", () => {
    expect(refused(recipe({ ops: ["project", "op;id"] }))).toEqual(["hub"]);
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
  const accepted = Array.from({ length: 300 }, () =>
    recipe({ name: hostile() })
  )
    .filter((input) => commandFor(input).ok)
    .map((input) => ({ input, words: upWords(input) }));

  test("for any accepted name, devbox gets exactly the words meant", () => {
    expect(accepted.length).toBeGreaterThan(0);

    for (const { input, words } of accepted) {
      expect(words()).toEqual(expectedUp(input));
    }
  });

  test("any accepted host, user or jump is one word that no shell or ssh reads as more", () => {
    const FIELDS = ["host", "jump", "user"] as const;

    const taken = Array.from({ length: 600 }, (_, round) => ({
      field: FIELDS[round % FIELDS.length] ?? "host",
      value: hostile(),
    })).filter(
      ({ field, value }) =>
        refusedTarget(target({ [field]: value })).length === 0
    );

    expect(taken.length).toBeGreaterThan(0);

    for (const { value } of taken) {
      expect(value).toMatch(/^\w[\w.:@,-]*$/u);
    }
  });
});
