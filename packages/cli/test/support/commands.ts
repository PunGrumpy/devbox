import { stripVTControlCharacters } from "node:util";

import { runDaemon } from "@devbox/daemon/main.ts";
import { Console, Effect } from "effect";

import { makeMachine } from "./host.ts";
import { capture, daemonLayer, devbox } from "./run.ts";

const helps = new Map<string, Promise<string>>();

const daemonHelp = async (named: readonly string[]) => {
  const said: string[] = [];

  await Effect.runPromise(
    runDaemon([...named, "--help"]).pipe(
      Effect.provideService(Console.Console, {
        ...console,
        log: (...args: readonly unknown[]) => {
          said.push(args.join(" "));
        },
      }),
      Effect.provide(daemonLayer(makeMachine(), capture().output))
    )
  );

  return stripVTControlCharacters(said.join("\n"));
};

const devboxHelp = async (named: readonly string[]) => {
  const machine = makeMachine();

  const { out } = await devbox({ HOME: machine.home }, [...named, "--help"], {
    machine,
  });

  return out;
};

const PROGRAMS = { devbox: devboxHelp, devboxd: daemonHelp } as const;

export type Program = keyof typeof PROGRAMS;

/** What `--help` says of one command of devbox or devboxd. */
export const helpOf = async (program: Program, named: readonly string[]) => {
  const key = [program, ...named].join(" ");
  const asked = helps.get(key) ?? PROGRAMS[program](named);

  helps.set(key, asked);

  return await asked;
};

const subcommandsIn = (help: string) =>
  [
    ...(help.split("SUBCOMMANDS\n")[1] ?? "").matchAll(/^ {2}(?<name>\S+)/gmu),
  ].map((match) => match.groups?.name ?? "");

interface Named {
  readonly named: readonly string[];
  readonly unknown: string | null;
}

const commandIn: (
  program: Program,
  words: readonly string[],
  named?: readonly string[]
) => Promise<Named> = async (program, words, named = []) => {
  const [word = "", ...rest] = words;
  const below = subcommandsIn(await helpOf(program, named));

  if (below.includes(word)) {
    return await commandIn(program, rest, [...named, word]);
  }

  return {
    named,
    unknown: below.length > 0 && /^[a-z]/u.test(word) ? word : null,
  };
};

const GLOBAL_FLAGS = new Set(["--help", "--version"]);

const takes = (help: string, flag: string) =>
  GLOBAL_FLAGS.has(flag) ||
  new RegExp(`^ +${flag.replace("--no-", "--(?:no-)?")}\\b`, "mu").test(help);

/** The subcommands and flags among `words` that the program does not have. */
export const wrongWith = async (program: Program, words: readonly string[]) => {
  const { named, unknown } = await commandIn(program, words);

  if (unknown !== null) {
    return [`${[program, ...named].join(" ")} has no ${unknown}`];
  }

  const help = await helpOf(program, named);

  return words.flatMap((word) => {
    const flag = /^\[?(?<flag>--[a-z][a-z0-9-]*)/u.exec(word)?.groups?.flag;

    return flag === undefined || takes(help, flag)
      ? []
      : [`${[program, ...named].join(" ")} takes no ${flag}`];
  });
};

const PROGRAM_NAMES = ["devbox", "devboxd"] as const;

const startsACommand = (before: readonly string[]) => {
  const last = before.at(-1) ?? "";

  return (
    last === "" ||
    ["&&", "sudo"].includes(last) ||
    before.at(-2)?.endsWith("ssh") === true ||
    /^(?:--preserve-env|DEVBOX_JOIN)=/u.test(last)
  );
};

/** Each run of devbox or devboxd in a line of shell. */
export const commandsOf = (line: string) => {
  const words = line.trim().split(/\s+/u);

  return PROGRAM_NAMES.flatMap((program) => {
    const at = words.findIndex(
      (word, index) =>
        word.split("/").at(-1) === program &&
        startsACommand(words.slice(0, index))
    );

    const after = words.slice(at + 1);
    const end = after.findIndex((word) => /^(?:[|&#<]|\S+;$)/u.test(word));

    return at === -1
      ? []
      : [{ program, words: after.slice(0, end === -1 ? undefined : end) }];
  });
};
