import { describe, expect, test } from "bun:test";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { runDaemon } from "@devbox/daemon/main.ts";
import { ROOT_OPS } from "@devbox/machine/signed.ts";
import { Console, Effect } from "effect";

import {
  applyCommand,
  enrollCommand,
  enrollToTrust,
  joinCommand,
  leaveCommand,
  trustCommand,
} from "../../../apps/hub/lib/commands.ts";
import { commandFor, rootCommand } from "../../../apps/hub/lib/recipe.ts";
import { runCli } from "../src/cli.ts";
import { commandsOf, wrongWith } from "./support/commands.ts";
import type { Program } from "./support/commands.ts";
import { makeMachine } from "./support/host.ts";
import { capture, daemonLayer, layerFor } from "./support/run.ts";

const KEY = `-${"k".repeat(42)}`;
const CODE = "-made_up_code";
const HUB = { key: KEY, url: "https://hub.example.com" };
const LAPTOP = { name: "edge-7", workspace: { user: "dev" } };

const recipeOf = (ops: readonly string[], join: typeof JOIN | null) => {
  const built = commandFor({
    agents: ["claude", "codex"],
    apps: ["t3"],
    hub: { key: KEY, join },
    name: "edge-7",
    skills: [],
    tools: ["node"],
    ops,
  });

  if (!built.ok) {
    throw new Error("the recipe was refused");
  }

  return built.command;
};

const JOIN = { code: CODE, url: HUB.url };

const COMMANDS = {
  applyCommand: [applyCommand("devbox.json")],
  commandFor: [recipeOf([], null), recipeOf(["journal"], JOIN)],
  enrollCommand: [
    enrollCommand(HUB, { name: "edge-7" }, ROOT_OPS),
    enrollCommand(HUB, LAPTOP, ["journal", "workspace"]),
  ],
  enrollToTrust: [enrollToTrust(HUB, LAPTOP, ["journal"])],
  joinCommand: [
    joinCommand(HUB, { code: CODE, name: "edge-7", ops: [] }),
    joinCommand(HUB, { code: CODE, name: "edge-7", ops: ROOT_OPS }),
  ],
  leaveCommand: [leaveCommand(KEY, null), leaveCommand(KEY, HUB.url)],
  rootCommand: [rootCommand(CODE, ["project"])],
  trustCommand: [trustCommand(KEY)],
} as const satisfies Record<string, readonly (string | null)[]>;

const NOT_OURS = new Set([
  "Command",
  "HUB_KEY_COMMAND",
  "McpCommand",
  "isForCommand",
  "mcpCommand",
  "signInCommand",
  "signOutCommand",
  "STORE_KEY_COMMAND",
  "volumeCommand",
]);

const LIB = path.join(import.meta.dir, "../../../apps/hub");

const sources = await Promise.all(
  [...new Bun.Glob("{lib,components}/*.{ts,tsx}").scanSync(LIB)].map(
    async (file) => await Bun.file(path.join(LIB, file)).text()
  )
);

const PIPED =
  /^curl -fsSL \S+\/(?<script>daemon|install)\.sh \| (?<how>.*?)sh -s -- (?<rest>.*)$/u;

const inFull = (command: string) => {
  const { how = "", rest = "", script } = PIPED.exec(command)?.groups ?? {};

  if (script === undefined) {
    return command;
  }

  return script === "daemon"
    ? `${how}devboxd enroll ${rest}`
    : `${how}devbox ${rest}`;
};

const PROGRAMS = {
  devbox: (words: readonly string[]) => {
    const machine = makeMachine();

    return runCli(words).pipe(
      Effect.provide(
        layerFor({ HOME: machine.home }, capture().output, { machine })
      )
    );
  },
  devboxd: (words: readonly string[]) =>
    runDaemon(words).pipe(
      Effect.provide(daemonLayer(makeMachine({ uid: 0 }), capture().output))
    ),
};

const parseErrorsOf = async (program: Program, words: readonly string[]) => {
  const said: string[] = [];

  const keep = (...args: readonly unknown[]) => {
    said.push(args.join(" "));
  };

  await Effect.runPromise(
    PROGRAMS[program](words).pipe(
      Effect.provideService(Console.Console, {
        ...console,
        error: keep,
        log: keep,
      })
    )
  );

  const text = stripVTControlCharacters(said.join("\n"));

  return text.includes("USAGE") ? [text.split("ERROR\n").at(-1)?.trim()] : [];
};

const refusedBy = async (command: string) => {
  const runs = commandsOf(inFull(command));

  if (runs.length === 0) {
    return ["runs neither devbox nor devboxd"];
  }

  const said = await Promise.all(
    runs.map(async ({ program, words }) => {
      const args = words.map((word) => word.replace(/;$/u, ""));

      return [
        ...(await wrongWith(program, args)),
        ...(await parseErrorsOf(program, args)),
      ];
    })
  );

  return said.flat();
};

const shown = Object.entries(COMMANDS).flatMap(([name, commands]) =>
  commands.map((command, at) => [`${name} ${at + 1}`, command ?? ""] as const)
);

describe("a command the hub's page gives to copy", () => {
  test.each(shown)(
    "%s is one the real parser takes as shown",
    async (_, command) => {
      expect(await refusedBy(command)).toEqual([]);
    }
  );

  test.each(shown)("%s is one line of shell", (_, command) => {
    expect(command).not.toMatch(/[\n']/u);
  });

  test("is in this test, whichever part of the page writes it", () => {
    const named = sources.flatMap((text) =>
      [
        ...text.matchAll(
          /^export const (?<name>(?:\w*(?:Command|_COMMAND)|enrollToTrust|commandFor)) =/gmu
        ),
      ].map((match) => match.groups?.name ?? "")
    );

    expect(named.filter((name) => !NOT_OURS.has(name)).toSorted()).toEqual(
      Object.keys(COMMANDS).toSorted()
    );
  });

  test("written out in a component is one devbox has", async () => {
    const written = sources.flatMap((text) =>
      [...text.matchAll(/(?:command|text)="(?<command>devboxd? [^"]+)"/gu)].map(
        (match) => match.groups?.command ?? ""
      )
    );

    expect(written).not.toBeEmpty();
    const refused = await Promise.all([...new Set(written)].map(refusedBy));
    expect(refused.flat()).toEqual([]);
  });

  test("would be found out for half a command and for a flag devbox lacks", async () => {
    expect(await refusedBy("sudo devboxd enroll --ops workspace")).toEqual([
      "Missing required flag: --hub",
    ]);
    expect(await refusedBy("devbox up --spokes")).toContain(
      "devbox up takes no --spokes"
    );
    expect(await refusedBy("devbox backups run")).toContain(
      "devbox has no backups"
    );
  });
});
