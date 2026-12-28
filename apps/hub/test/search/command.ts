import { OPS } from "@/lib/provision";
import {
  AGENTS,
  APPS,
  commandFor,
  INSTALL_URL,
  targetProblems,
  TOOLS,
} from "@/lib/recipe";
import type { Recipe, Target } from "@/lib/recipe";
import { refsOf } from "@/lib/skills";

import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";

export const NASTY = [
  " ",
  "\n",
  "\r",
  "\t",
  "\0",
  "'",
  '"',
  "`id`",
  "$(id)",
  "$HOME",
  ";id",
  "|id",
  "&",
  "\\",
  "\\\n",
  "#",
  "*",
  "?",
  "~",
  "!!",
  "<",
  ">",
  "{a,b}",
  "=",
  "%0a",
  "--",
  "-oProxyCommand=id",
  "..",
  "/",
  "@",
  ":",
  ",",
  "\u00A0",
  "\u200B",
  "\u202E",
  "\u2028",
  "İ",
  "ß",
  "名",
  "\uD83D\uDE00",
  "\uD800",
] as const;

const FIELDS = [
  "code",
  "host",
  "jump",
  "key",
  "name",
  "skill",
  "url",
  "user",
] as const;

type Field = (typeof FIELDS)[number];

const [FIRST] = AGENTS;

const TICKS = [
  FIRST.id,
  ...[...AGENTS, ...APPS, ...TOOLS].map(({ id }) => id),
] as const;

const PLAIN = {
  code: "code-1",
  host: "edge-7",
  jump: "pun@edge-1:22",
  key: "pub-key-123",
  name: "edge-7",
  skill: "acme/skills@grill-me",
  url: "https://hub.example.com",
  user: "pun",
} satisfies Record<Field, string>;

type CommandStep =
  | { readonly field: Field; readonly text: string }
  | { readonly tick: string };

const spoiled = (random: Random, text: string) => {
  const at = random.int(text.length + 1);
  const left = random.chance(0.2) ? "" : text.slice(0, at);

  return `${left}${random.pick(NASTY)}${text.slice(at)}`;
};

const step = (random: Random) => {
  if (random.chance(0.4)) {
    return { tick: random.pick(TICKS) } satisfies CommandStep;
  }

  const field = random.pick(FIELDS);

  return { field, text: spoiled(random, PLAIN[field]) } satisfies CommandStep;
};

const typedOf = (steps: readonly CommandStep[]) => {
  const typed: Record<Field, string> = { ...PLAIN };

  for (const each of steps) {
    if ("field" in each) {
      typed[each.field] = each.text;
    }
  }

  return typed;
};

const listed = (ids: readonly string[]) =>
  ids.length === 0 ? "none" : ids.join(",");

const wantedWords = ({
  agents,
  apps,
  hub,
  name,
  ops,
  skills,
  tools,
}: Recipe) => [
  "curl",
  "-fsSL",
  INSTALL_URL,
  "|",
  `DEVBOX_JOIN=${hub.join?.code}`,
  "sh",
  "-s",
  "--",
  "up",
  "--name",
  name,
  "--agents",
  listed(agents),
  "--apps",
  listed(apps),
  "--tools",
  listed(tools),
  "--skills",
  listed(skills),
  "--spoke",
  `--trust=${hub.key}`,
  "--hub-url",
  hub.join?.url,
  "--ops",
  [...ops, "workspace"].join(","),
];

const ONE_WORD = /^[A-Za-z0-9@:/.,_-]+$/u;

const brokenTarget = ({ host, jump, name, user }: Record<Field, string>) => {
  const target = { host, jump, name, user, port: 22 } satisfies Target;
  const words = [host, jump, name, user];

  return Object.keys(targetProblems(target)).length === 0 &&
    !words.every((word) => ONE_WORD.test(word) && !word.startsWith("-"))
    ? "an install names a machine with a word ssh or a shell reads"
    : null;
};

/**
 * The command to paste and the machine to install, from names, keys, codes, addresses and skills
 * that hold what a shell, ssh or the eye could take for something else. Whatever the values, the
 * page either says what is wrong with them or gives a command of exactly the words it means.
 */
export const command: Search<CommandStep> = {
  steps: (random) =>
    Array.from({ length: 1 + random.int(8) }, () => step(random)),
  broken: async (steps) => {
    const typed = typedOf(steps);

    const ticked = new Set(
      steps.flatMap((each) => ("tick" in each ? [each.tick] : []))
    );

    const recipe = {
      agents: AGENTS.flatMap(({ id }) => (ticked.has(id) ? [id] : [])),
      apps: APPS.flatMap(({ id }) => (ticked.has(id) ? [id] : [])),
      hub: { join: { code: typed.code, url: typed.url }, key: typed.key },
      name: typed.name,
      ops: OPS.flatMap(({ op }) => (steps.length % 2 === 0 ? [op] : [])),
      skills: refsOf([typed.skill]),
      tools: TOOLS.flatMap(({ id }) => (ticked.has(id) ? [id] : [])),
    } satisfies Recipe;

    const built = commandFor(recipe);
    const wrongTarget = brokenTarget(typed);

    if (!built.ok || wrongTarget !== null) {
      return await Promise.resolve(wrongTarget);
    }

    const words = built.command.split(" ");

    const means =
      words.join("\n") === wantedWords(recipe).join("\n") &&
      words.every(
        (word) => word === "|" || ONE_WORD.test(word.replace("=", ""))
      );

    return await Promise.resolve(
      means ? null : "the command holds a word the page does not mean"
    );
  },
};
