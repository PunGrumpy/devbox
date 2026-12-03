import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AGENTS,
  APPS,
  commandFor,
  INSTALL_URL,
  TEMPLATES,
  templateOf,
  TOOLS,
} from "@/lib/recipe";
import type {
  Access,
  AgentId,
  AppId,
  Recipe,
  RecipeHub,
  ToolId,
} from "@/lib/recipe";

const KEY = "-pub-key-123";
const CODE = "code-abc_123";
const URL = "https://hub.example.com";

const JOIN: RecipeHub = { key: KEY, join: { code: CODE, url: URL } };
const TRUST: RecipeHub = { key: KEY, join: null };

const PASTE: Access = { kind: "paste" };

const ssh = (fields: Partial<Extract<Access, { kind: "ssh" }>> = {}) =>
  ({
    host: "edge-7",
    identity: null,
    jump: null,
    kind: "ssh",
    port: 22,
    user: "pun",
    ...fields,
  }) satisfies Access;

const recipe = (fields: Partial<Recipe> = {}) => {
  const value: Recipe = {
    access: PASTE,
    agents: ["claude", "codex"],
    apps: [],
    hub: JOIN,
    name: "edge-7",
    tools: [],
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

stub("ssh", PRINT_WORDS);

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

const sshWords = (command: string) => {
  const words = wordsOf(command);

  return { options: words.slice(0, -1), remote: words.at(-1) ?? "" };
};

const upWords = (input: Recipe) => {
  const command = built(input);

  return wordsOf(
    input.access.kind === "ssh" ? sshWords(command).remote : command
  );
};

const toolsWord = (tools: readonly ToolId[]) => {
  const words = upWords(recipe({ tools }));

  return words[words.indexOf("--tools") + 1];
};

describe("commandFor on the machine", () => {
  test("installs devbox, names the machine, and joins the hub with its code", () => {
    expect(built(recipe())).toBe(
      `curl -fsSL ${INSTALL_URL} | sh -s -- up --name edge-7 --agents claude,codex --apps none --tools none --spoke --trust=${KEY} --hub-url ${URL} --join=${CODE}`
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

const ACCESSES: readonly Access[] = [
  PASTE,
  ssh(),
  ssh({ port: 2222 }),
  ssh({ jump: "bastion.example.com" }),
  ssh({ jump: "ops@bastion.example.com:2200,edge-1" }),
  ssh({ identity: "~/.ssh/id_ed25519" }),
  ssh({
    identity: "/home/pun/.ssh/edge",
    jump: "bastion",
    port: 2022,
    user: "_admin",
  }),
];

const expectedUp = ({ agents, apps, hub, name, tools }: Recipe) => [
  "up",
  "--name",
  name,
  "--agents",
  agents.length === 0 ? "none" : agents.join(","),
  "--apps",
  apps.length === 0 ? "none" : apps.join(","),
  "--tools",
  tools.length === 0 ? "none" : tools.join(","),
  "--spoke",
  `--trust=${hub.key}`,
  ...(hub.join === null
    ? []
    : ["--hub-url", hub.join.url, `--join=${hub.join.code}`]),
];

const expectedSsh = (access: Extract<Access, { kind: "ssh" }>) => [
  ...(access.port === 22 ? [] : ["-p", String(access.port)]),
  ...(access.jump === null ? [] : ["-J", access.jump]),
  ...(access.identity === null
    ? []
    : ["-i", access.identity.replace(/^~/u, process.env.HOME ?? "")]),
  "-t",
  `${access.user}@${access.host}`,
];

describe("commandFor, every combination", () => {
  for (const access of ACCESSES) {
    for (const agents of AGENT_SETS) {
      for (const apps of APP_SETS) {
        for (const tools of TOOL_SETS) {
          for (const hub of [JOIN, TRUST]) {
            const input = recipe({ access, agents, apps, hub, tools });

            test(
              JSON.stringify({
                access,
                agents,
                apps,
                tools,
                join: hub.join !== null,
              }),
              () => {
                const command = built(input);

                if (access.kind === "ssh") {
                  const { options, remote } = sshWords(command);
                  expect(options).toEqual(expectedSsh(access));
                  expect(wordsOf(remote)).toEqual(expectedUp(input));
                } else {
                  expect(wordsOf(command)).toEqual(expectedUp(input));
                }
              }
            );
          }
        }
      }
    }
  }
});

describe("templateOf", () => {
  test("names the template whose choices these are, in any order", () => {
    for (const template of TEMPLATES) {
      expect(templateOf(template.spec)?.id).toBe(template.id);
      expect(
        templateOf({
          agents: template.spec.agents.toReversed(),
          apps: template.spec.apps.toReversed(),
          tools: template.spec.tools.toReversed(),
        })?.id
      ).toBe(template.id);
    }
  });

  test("is null for choices of your own: one more, one fewer, or another list", () => {
    expect(
      templateOf({ agents: ["claude", "codex"], apps: [], tools: ["go"] })
    ).toBeNull();
    expect(
      templateOf({
        agents: ["claude"],
        apps: ["agent-browser"],
        tools: ["node"],
      })
    ).toBeNull();
    expect(
      templateOf({
        agents: ["claude", "codex"],
        apps: ["agent-browser", "rex"],
        tools: ["node"],
      })
    ).toBeNull();
  });

  test("no two templates are the same choices, so the page can always name one", () => {
    expect(TEMPLATES.map((template) => templateOf(template.spec)?.id)).toEqual(
      TEMPLATES.map((template) => template.id)
    );
  });
});

const refused = (input: Recipe) => {
  const result = commandFor(input);

  return result.ok ? [] : Object.keys(result.problems).toSorted();
};

describe("commandFor refuses what could carry an ssh option or a shell word", () => {
  test.each([
    ["host", ssh({ host: "-oProxyCommand=touch /tmp/x" })],
    ["host", ssh({ host: "edge-7 -oProxyCommand=x" })],
    ["host", ssh({ host: "edge-7'; touch /tmp/x; '" })],
    ["host", ssh({ host: "" })],
    ["user", ssh({ user: "-lroot" })],
    ["user", ssh({ user: "pun x" })],
    ["user", ssh({ user: "$(id)" })],
    ["user", ssh({ user: "" })],
    ["port", ssh({ port: 0 })],
    ["port", ssh({ port: 65_536 })],
    ["port", ssh({ port: Number.NaN })],
    ["port", ssh({ port: 22.5 })],
    ["jump", ssh({ jump: "-oProxyCommand=x" })],
    ["jump", ssh({ jump: "bastion,-x" })],
    ["jump", ssh({ jump: "bastion host" })],
    ["jump", ssh({ jump: "[::1]" })],
    ["jump", ssh({ jump: "bastion:0" })],
    ["jump", ssh({ jump: "ops@bastion.example.com:65536" })],
    ["identity", ssh({ identity: "-oProxyCommand=x" })],
    ["identity", ssh({ identity: "~/my key" })],
    ["identity", ssh({ identity: "~/.ssh/`id`" })],
  ] as const)("%s %j", (field, access) => {
    expect(refused(recipe({ access }))).toEqual([field]);
  });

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

  test("names every field that is wrong at once", () => {
    expect(
      refused(recipe({ access: ssh({ host: "-x", user: "-y" }), name: "" }))
    ).toEqual(["host", "name", "user"]);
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

describe("commandFor never builds a command that runs something else", () => {
  const random = seeded(7);

  const text = () =>
    Array.from({ length: 1 + Math.floor(random() * 8) }, () =>
      HOSTILE.charAt(Math.floor(random() * HOSTILE.length))
    ).join("");

  test("for any accepted input, ssh and devbox get exactly the words meant", () => {
    let accepted = 0;

    const FIELDS = ["host", "identity", "jump", "name", "user"] as const;

    for (let round = 0; round < 500; round += 1) {
      const field = FIELDS[round % FIELDS.length] ?? "host";
      const value = text();

      const input = recipe({
        access: ssh(field === "name" ? {} : { [field]: value }),
        name: field === "name" ? value : "edge-7",
      });

      if (commandFor(input).ok && input.access.kind === "ssh") {
        accepted += 1;
        const { options, remote } = sshWords(built(input));
        expect(options).toEqual(expectedSsh(input.access));
        expect(wordsOf(remote)).toEqual(expectedUp(input));
      }
    }

    expect(accepted).toBeGreaterThan(0);
  });
});

describe("no secret in the command", () => {
  test("ssh asks for a password itself, so the command carries none and no way to pass one", () => {
    const command = built(
      recipe({ access: ssh({ identity: "~/.ssh/id_ed25519" }) })
    );

    expect(command).not.toMatch(/sshpass|password|PasswordAuthentication/iu);
    expect(Object.keys(ssh())).not.toContain("password");
  });
});
