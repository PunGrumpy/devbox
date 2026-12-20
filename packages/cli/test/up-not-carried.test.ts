import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Ran } from "@devbox/machine/host.ts";
import { Schema } from "effect";
import { constVoid } from "effect/Function";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, withT3 } from "./support/run.ts";

const KEY = "eN47Xx9wEgNy7CJFc9o3REKX-XBSbhtNPy5WCk-LSD8";
const HUB = "https://hub.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";
const OLD = "1".repeat(40);
const NEW = "2".repeat(40);

const ok = (stdout = "") => ({ stdout, code: 0, stderr: "" }) satisfies Ran;

type Scope = "user" | "system";

const spokeMachine = (scope: Scope) => {
  const m = makeMachine(
    scope === "user" ? { userBus: true } : { systemd: true, sudo: true }
  );

  const code = { tree: OLD };

  m.respond = (argv) =>
    argv[0] === "git" && argv[3] === "rev-parse" && argv[4] === "HEAD:packages"
      ? ok(`${code.tree}\n`)
      : undefined;

  const join = path.join(m.home, ".config", "devbox", "hub-join");
  mkdirSync(path.dirname(join), { recursive: true });
  writeFileSync(join, `${JOIN_TOKEN}\n`);

  return { m, code };
};

const CARRIED_DIR = path.join("etc", "devbox");

const filesUnder = (root: string) =>
  readdirSync(root, { recursive: true, encoding: "utf-8" }).flatMap((file) => {
    const at = path.join(root, file);

    return file.startsWith(CARRIED_DIR) || !statSync(at).isFile()
      ? []
      : [[file, readFileSync(at, "utf-8")] as const];
  });

const Run = Schema.Struct({
  code: Schema.Number,
  files: Schema.Record(Schema.String, Schema.String),
  calls: Schema.Array(Schema.String),
  said: Schema.Array(Schema.String),
});

const Pinned = Schema.Struct({
  user: Schema.Struct({ first: Run, second: Run }),
  system: Schema.Struct({ first: Run, second: Run }),
});

const ELAPSED = / \[[\d.]+m?s\]$/u;

const seen = (m: FakeMachine, from: number, said: string) => {
  const anon = (text: string) => text.replaceAll(m.base, "<base>");

  return {
    files: Object.fromEntries(
      filesUnder(m.base)
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([file, text]) => [file, anon(text)])
    ),
    calls: m.calls.slice(from).map((argv) => anon(argv.join(" "))),
    said: said
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => anon(line).replace(ELAPSED, "")),
  };
};

const up = async (m: FakeMachine, args: readonly string[]) => {
  const from = m.calls.length;

  const ran = await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    { machine: m }
  );

  const run: typeof Run.Type = { code: ran.code, ...seen(m, from, ran.err) };

  return run;
};

const FLAGS = [
  "--spoke",
  `--trust=${KEY}`,
  "--hub-url",
  HUB,
  "--agents",
  "none",
  "--tools",
  "none",
  "--skills",
  "none",
  "--no-setup",
];

const twice = async (scope: Scope, carried: (m: FakeMachine) => void) => {
  const { m, code } = spokeMachine(scope);
  carried(m);
  const first = await up(m, FLAGS);
  code.tree = NEW;
  const second = await up(m, FLAGS);

  return { first, second };
};

const PINNED_FILE = path.join(
  import.meta.dir,
  "fixtures",
  "up-not-carried.json"
);

const CASES = {
  "with no /etc/devbox/workspace": constVoid,
  "with an /etc/devbox/workspace it cannot read": (m: FakeMachine) => {
    mkdirSync(path.join(m.etc, "devbox", "workspace"), { recursive: true });
  },
  "with an /etc/devbox/workspace that names another user": (m: FakeMachine) => {
    mkdirSync(path.join(m.etc, "devbox"), { recursive: true });
    writeFileSync(path.join(m.etc, "devbox", "workspace"), "someone-else\n");
  },
};

describe("devbox up on a spoke machine that devboxd does not carry", () => {
  for (const scope of ["user", "system"] as const) {
    for (const [name, carried] of Object.entries(CASES)) {
      test(`gives ${scope} units, the plan and the record byte for byte as before D4d, ${name}`, async () => {
        const pinned = readJson(Pinned, readFileSync(PINNED_FILE, "utf-8"));

        expect(await twice(scope, carried)).toEqual(pinned[scope]);
      });
    }
  }
});
