import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { runDaemon } from "@devbox/daemon/main.ts";
import { ROOT_OPS } from "@devbox/machine/signed.ts";
import { Console, Effect } from "effect";

import { runCli } from "../src/cli.ts";
import { KNOWN_REFUSALS, lost, SPOKE_ACTIONS } from "../src/hub/act.ts";
import type { SpokeAction } from "../src/hub/act.ts";
import { makeMachine } from "./support/host.ts";
import { capture, daemonLayer, layerFor } from "./support/run.ts";

const ROOT = path.join(import.meta.dir, "../../..");
const HUB = path.join(ROOT, "packages/cli/src/hub");

const ACTIONS = Object.keys(SPOKE_ACTIONS).filter(
  (action): action is SpokeAction => Object.hasOwn(SPOKE_ACTIONS, action)
);

const OF_A_MACHINE = [
  ...KNOWN_REFUSALS.flatMap(({ say }) =>
    ACTIONS.map((action) => say("edge-7", action))
  ),
  ...ACTIONS.flatMap((action) => [
    SPOKE_ACTIONS[action].failed("edge-7"),
    lost(action, "edge-7 did not answer"),
  ]),
];

const IN_A_TERMINAL = new Set([
  "cloudflare-command.ts",
  "cloudflare-oauth.ts",
  "cloudflare-signin.ts",
  "secrets.ts",
]);

const TO_AN_AGENT = new Set(["mcp-tools.ts", "mcp.ts"]);

const COMMENT = /^ *(?:\/\*|\*|\/\/).*$/gmu;

const TO_A_MACHINE = /(?:refused?|#end)\((?:\w+, )?(?:426|\d{4}), "[^"]*"/gu;

const TEXT =
  /'(?<single>[^'\n]*)'|"(?<double>(?:[^"\\\n]|\\.)*)"|`(?<template>(?:[^`\\]|\\.)*)`/gu;

const isSentence = (text: string) =>
  /^(?:[A-Z]|\$\{).* /u.test(text) && /[.!?]$/u.test(text);

const IN_THE_SOURCE = [...new Bun.Glob("*.ts").scanSync(HUB)]
  .filter((file) => !IN_A_TERMINAL.has(file) && !TO_AN_AGENT.has(file))
  .flatMap((file) => [
    ...readFileSync(path.join(HUB, file), "utf-8")
      .replaceAll(COMMENT, "")
      .replaceAll(TO_A_MACHINE, "")
      .matchAll(TEXT),
  ])
  .flatMap(({ groups }) => {
    const text = groups?.single ?? groups?.double ?? groups?.template ?? "";

    return isSentence(text) ? [text] : [];
  });

const SAID = [...new Set([...OF_A_MACHINE, ...IN_THE_SOURCE])];

const those = (wrong: RegExp) => SAID.filter((text) => wrong.test(text));

const LAYERS = {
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
} as const;

type Program = keyof typeof LAYERS;

const printedBy = async (program: Program, words: readonly string[]) => {
  const said: string[] = [];

  const keep = (...args: readonly unknown[]) => {
    said.push(args.join(" "));
  };

  await Effect.runPromise(
    LAYERS[program](words).pipe(
      Effect.provideService(Console.Console, {
        ...console,
        error: keep,
        log: keep,
      })
    )
  );

  return stripVTControlCharacters(said.join("\n"));
};

const below = async (program: Program, named: readonly string[]) => {
  const help = await printedBy(program, [...named, "--help"]);
  const [, subcommands = ""] = help.split("SUBCOMMANDS\n");

  return [...subcommands.matchAll(/^ {2}(?<name>\S+)/gmu)];
};

const namedIn: (
  program: Program,
  words: readonly string[],
  named?: readonly string[]
) => Promise<readonly string[]> = async (program, words, named = []) => {
  const [word = "", ...rest] = words;
  const names = await below(program, named);

  return names.some(({ groups }) => groups?.name === word)
    ? await namedIn(program, rest, [...named, word])
    : named;
};

const isValue = (before = "") =>
  before.startsWith("--") && !before.includes("=");

const flagsAfter = (words: readonly string[]) => {
  const end = words.findIndex(
    (word, at) => !word.startsWith("--") && !isValue(words[at - 1])
  );

  return end === -1 ? words : words.slice(0, end);
};

const halfCommandsIn = async (text: string) => {
  const found = [...text.matchAll(/\b(?<program>devboxd?) (?<rest>.*)/gu)];

  const refused = await Promise.all(
    found.map(async ({ groups }) => {
      const program = groups?.program === "devboxd" ? "devboxd" : "devbox";

      const words = (groups?.rest ?? "")
        .split(" ")
        .map((word) => word.replace(/[.,;:]$/u, ""));

      const named = await namedIn(program, words);

      if (named.length === 0) {
        return [];
      }

      const command = [...named, ...flagsAfter(words.slice(named.length))];
      const printed = await printedBy(program, command);

      return printed.includes("USAGE") ? [text] : [];
    })
  );

  return refused.flat();
};

describe("what the hub says when it refuses or fails", () => {
  test("is read here, from every machine's refusal and from the source", () => {
    expect(KNOWN_REFUSALS.length).toBeGreaterThan(60);
    expect(IN_THE_SOURCE.length).toBeGreaterThan(150);
    expect(IN_THE_SOURCE).toContain("The hub does not read that much.");
  });

  test("names a command only when it runs as it stands", async () => {
    const half = await Promise.all(
      those(/\bdevboxd? [a-z]/u).map(halfCommandsIn)
    );

    expect(half.flat()).toEqual([]);
  });

  test("would be found out for half a command", async () => {
    const texts = [
      "Root on edge-7 allows it with devboxd enroll --ops.",
      "Root on edge-7 allows the rest with devboxd enroll --ops workspace.",
      "Root on edge-7 trusts it with devboxd enroll --trust.",
    ];

    const half = await Promise.all(texts.map(halfCommandsIn));

    expect(half.flat()).toEqual(texts);
    expect(await halfCommandsIn("Run devbox up there. Then look.")).toEqual([]);
  });

  test("names no script or lone flag where a command belongs", () => {
    expect(those(/\w\.sh\b|(?:^|\s)--[a-z]/u)).toEqual([]);
  });

  test("names only docs there are", () => {
    const named = SAID.flatMap(
      (text) => text.match(/\bdocs\/[\w.-]+\.md/gu) ?? []
    );

    expect(named).not.toBeEmpty();
    expect(
      [...new Set(named)].filter((file) => !existsSync(path.join(ROOT, file)))
    ).toEqual([]);
  });

  test("has no word of how the hub and a machine talk", () => {
    expect(
      those(/\b(?:spokes?|(?:web)?sockets?|frames?|challenges?|nonces?)\b/iu)
    ).toEqual([]);
  });

  test("says what an op does, and not its raw name", () => {
    const hyphened = ROOT_OPS.filter((op) => op.includes("-")).join("|");
    const actions = ACTIONS.join("|");

    expect(
      those(
        new RegExp(
          `(?<![\\w-])(?:${hyphened}|backup-memory)(?![\\w-])|\\b(?:allow|do|than|takes|for) (?:${actions})\\b`,
          "u"
        )
      )
    ).toEqual([]);
  });
});
