import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { runDaemon } from "@devbox/daemon/main.ts";
import { AGENTS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import { ROOT_OPS, WORKSPACE_ENTRY } from "@devbox/machine/signed.ts";
import { TOOLS } from "@devbox/machine/tool-list.ts";
import { Console, Effect } from "effect";

import { Role } from "../src/hub/roles.ts";
import { SIGNED_IN } from "./support/callers.ts";
import { makeMachine } from "./support/host.ts";
import { KNOWN_MACHINE, received, workerHub } from "./support/hubs.ts";
import { memoryKv } from "./support/kv.ts";
import { capture, daemonLayer, devbox } from "./support/run.ts";
import { BOTH_TOKENS } from "./support/tokens.ts";

const ROOT = path.join(import.meta.dir, "../../..");

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf-8");

const filesIn = (...globs: readonly string[]) =>
  globs.flatMap((glob) =>
    [...new Bun.Glob(glob).scanSync(ROOT)].filter(
      (file) => !file.includes("node_modules")
    )
  );

const PAGES = ["README.md", ...filesIn("docs/*.md")].toSorted();

const SOURCES = filesIn(
  "packages/*/src/**/*.ts",
  "apps/hub/{components,lib}/**/*.{ts,tsx}",
  "apps/hub/next.config.ts",
  "*.sh",
  "scripts/*.sh"
)
  .map(read)
  .join("\n");

const foundIn = (wrong: (text: string) => readonly string[]) =>
  PAGES.flatMap((page) =>
    [...new Set(wrong(read(page)))].map((each) => `${page}: ${each}`)
  );

const codeOf = (text: string) => {
  const blocks = [...text.matchAll(/^ *```.*\n(?<code>[\s\S]*?)^ *```$/gmu)];

  const spans = text
    .replaceAll(/^ *```[\s\S]*?^ *```$/gmu, "")
    .matchAll(/`(?<code>[^`\n]+)`/gu);

  return [
    ...blocks.flatMap((block) => (block.groups?.code ?? "").split("\n")),
    ...[...spans].map((span) => span.groups?.code ?? ""),
  ];
};

const rowsOf = (page: string, heading: string) => {
  const lines = read(page).split("\n");

  const rows = lines.flatMap((line, index) => {
    if (!new RegExp(`^\\| ${heading} +\\|`, "u").test(line)) {
      return [];
    }

    const below = lines.slice(index + 2);
    const end = below.findIndex((each) => !each.startsWith("|"));

    return below.slice(0, end === -1 ? undefined : end);
  });

  expect(rows, `${page} has a table of ${heading}`).not.toBeEmpty();

  return rows.map((line) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) =>
        cell
          .replaceAll(/\[(?<text>[^[\]]+)\]\([^()]+\)/gu, "$<text>")
          .replaceAll("`", "")
          .trim()
      )
  );
};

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
  const { out } = await devbox({}, [...named, "--help"]);

  return out;
};

const PROGRAMS = { devbox: devboxHelp, devboxd: daemonHelp } as const;

type Program = keyof typeof PROGRAMS;

const helpOf = async (program: Program, named: readonly string[]) => {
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
  /** A word where a subcommand goes that is none. */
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

const wrongWith = async (program: Program, words: readonly string[]) => {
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

const commandsOf = (line: string) => {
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

describe("a command in the docs is one devbox has", () => {
  test.each(PAGES)("%s", async (page) => {
    const wrong = await Promise.all(
      codeOf(read(page))
        .flatMap(commandsOf)
        .map(async ({ program, words }) => await wrongWith(program, words))
    );

    expect(wrong.flat()).toEqual([]);
  });
});

test("the tables of Set up a machine have the flags of devbox up", async () => {
  const help = await helpOf("devbox", ["up"]);

  const flags = [
    ...(help.split("FLAGS\n")[1] ?? "").matchAll(/^ {2}(?<flag>--[a-z-]+)/gmu),
  ].map((match) => match.groups?.flag ?? "");

  const said = rowsOf("docs/machine.md", "Flag").map(([flag = ""]) =>
    flag.replace("--no-", "--")
  );

  expect(said.toSorted()).toEqual(
    flags.filter((flag) => flag !== "--rex").toSorted()
  );
});

const NAME = /\b[A-Z][A-Z\d]*(?:_[A-Z\d]+)+\b/gu;
const SETTING = /^(?:DEVBOX|HUB)_|^GITHUB_CLIENT_|^T3_|^RESTIC_HOST$/u;

/** The names in a block of only `NAME=value` lines, which is a file devbox reads. */
const inEnvFiles = (text: string) =>
  [
    ...text.matchAll(
      /^ *```sh\n(?<lines>(?: *[A-Z][A-Z\d_]*=(?:<[^>]*>|[^\s<])*\n)+) *```$/gmu
    ),
  ]
    .flatMap((match) => (match.groups?.lines ?? "").trim().split("\n"))
    .map((line) => line.trim().split("=")[0] ?? "");

describe("the settings", () => {
  test("one the docs name is one the code has", () => {
    expect(
      foundIn((text) =>
        [
          ...(text.match(NAME) ?? []).filter((name) => SETTING.test(name)),
          ...inEnvFiles(text),
        ].filter((name) => !new RegExp(`\\b${name}\\b`, "u").test(SOURCES))
      )
    ).toEqual([]);
  });

  test("one the Worker reads is in the docs", () => {
    const worker = read("packages/cli/src/hub/worker.ts");

    const [env = ""] =
      worker.split("export interface HubEnv {")[1]?.split("\n}") ?? [];

    const names = [...new Set(env.match(NAME))];
    const docs = PAGES.map(read).join("\n");

    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((name) => !docs.includes(name))).toEqual([
      "HUB_T3_REGISTRY",
    ]);
  });
});

const NOT_OURS = new Set([
  "Authorize",
  "Generate a new client secret",
  "Variables and Secrets",
]);

const LEADS_TO_A_LABEL =
  /\b(?:choose|menu|open|pick|press|select|then|under)(?: the)? $/iu;

const BETWEEN_LABELS = /^(?:,|, and|, or| and| or| >)? $/u;

/** The bold words a person is told to press or open, in the sections about the hub page. */
const labelsIn = (text: string) =>
  text
    .split(/^(?=#+ )/mu)
    .filter((section) => /\b(?:hub|page)\b/iu.test(section))
    .flatMap((section) => section.split("\n"))
    .filter((line) => !/\bon GitHub\b|\bdashboard\b/iu.test(line))
    .flatMap((line) => {
      const parts = line.split("**");
      let isLabel = false;

      return parts.flatMap((part, index) => {
        if (index % 2 === 1) {
          return isLabel ? [part] : [];
        }

        isLabel =
          LEADS_TO_A_LABEL.test(part) ||
          (isLabel && BETWEEN_LABELS.test(part)) ||
          /^ (?:tab|on the hub)\b/u.test(parts[index + 2] ?? "");

        return [];
      });
    });

const isShown = (label: string) => {
  const said = RegExp.escape(label);

  return new RegExp(
    `["\`>]\\s*${said}\\s*["\`<]|\\n\\s+${said}\\s*\\n`,
    "u"
  ).test(SOURCES);
};

test("a label the docs say to press or open is one the hub page shows", () => {
  expect(
    foundIn((text) =>
      labelsIn(text).filter((label) => !NOT_OURS.has(label) && !isShown(label))
    )
  ).toEqual([]);
});

const ROUTE =
  /(?<method>[A-Z]+) (?<route>\/api\/[^\s`?]+)(?<after>` answers 405)?/gu;

const NOT_THERE = "Nothing is here.";

test("the hub on Cloudflare takes each request in the docs", async () => {
  const hub = workerHub(memoryKv(), BOTH_TOKENS, []);

  const requests = PAGES.flatMap((page) =>
    [...read(page).matchAll(ROUTE)].flatMap(({ groups }) =>
      groups?.after === undefined
        ? [{ page, method: groups?.method ?? "", route: groups?.route ?? "" }]
        : []
    )
  );

  const wrong = await Promise.all(
    requests.map(async ({ method, page, route }) => {
      const { reply } = await hub({
        ...received(
          method,
          `https://hub.example.com${route.replaceAll(/<[^<>]+>/gu, KNOWN_MACHINE)}`
        ),
        caller: SIGNED_IN,
      });

      const isTaken =
        reply.status === 405
          ? Object.entries(reply.headers).some(
              ([name, value]) =>
                name === "allow" && value.split(", ").includes(method)
            )
          : !String(reply.body).includes(NOT_THERE);

      return isTaken ? [] : [`${page}: ${method} ${route}`];
    })
  );

  expect(requests.length).toBeGreaterThan(40);
  expect(wrong.flat()).toEqual([]);
});

describe("a table in the docs has what the code has", () => {
  test("the agents", () => {
    expect(
      rowsOf("docs/agents.md", "Agent").map((row) => row.slice(0, 2))
    ).toEqual(AGENTS.map(({ id, name }) => [name, id]));

    for (const [at, { login }] of AGENTS.entries()) {
      expect(rowsOf("docs/agents.md", "Agent")[at]?.at(-1)).toStartWith(login);
    }
  });

  test("the tools", () => {
    expect(rowsOf("docs/agents.md", "Tool")).toEqual(
      TOOLS.map(({ id, mise, name }) => [name, id, mise])
    );
  });

  test("the ids that stand for skills", () => {
    expect(rowsOf("docs/agents.md", "Id")).toEqual(
      OLD_SKILL_IDS.map(({ id, repo, skills }) => [id, repo, skills.join(", ")])
    );
  });

  test("the apps", () => {
    expect(rowsOf("docs/apps.md", "App").map(([, id]) => id)).toEqual([
      ...APP_IDS,
    ]);
  });

  test("the roles", () => {
    expect(rowsOf("docs/hub.md", "Role").map(([role]) => role)).toEqual([
      ...Role.literals,
    ]);
  });

  test("the root ops", () => {
    expect(
      rowsOf("docs/daemon.md", "Op")
        .map(([op = ""]) => op)
        .toSorted()
    ).toEqual([...ROOT_OPS, WORKSPACE_ENTRY].toSorted());
  });
});

test("an op in an --ops list is one devboxd does", () => {
  const ops = new Set<string>([...ROOT_OPS, WORKSPACE_ENTRY]);

  expect(
    foundIn((text) =>
      [...text.matchAll(/--ops (?<list>[a-z-]+(?:,[a-z-]+)*)/gu)]
        .flatMap((match) => (match.groups?.list ?? "").split(","))
        .filter((op) => !ops.has(op))
    )
  ).toEqual([]);
});

describe("a search Develop names is one there is", () => {
  const namesIn = (file: string) =>
    [...read(file).matchAll(/\["(?<name>[a-z-]+)", searching\(/gu)].map(
      (match) => match.groups?.name ?? ""
    );

  const lists = [
    ...read("docs/develop.md").matchAll(/The names are (?<list>[^.]+)\./gu),
  ].map((match) =>
    [...(match.groups?.list ?? "").matchAll(/`(?<name>[^`]+)`/gu)].map(
      (each) => each.groups?.name ?? ""
    )
  );

  test.each([
    [0, "packages/cli/test/search/main.ts"],
    [1, "apps/hub/test/search/main.ts"],
  ] as const)("list %i, of %s", (at, file) => {
    expect(lists[at]).toEqual(namesIn(file));
  });
});
