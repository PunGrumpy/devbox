import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { actionsHere } from "@devbox/daemon/actions.ts";
import type { Reply } from "@devbox/daemon/actions.ts";
import { readCopy } from "@devbox/daemon/copy.ts";
import { INSTALL_URL } from "@devbox/daemon/install.ts";
import { JOURNAL_BEFORE, opOf, RUNS_NOTHING } from "@devbox/daemon/ops.ts";
import type { Done } from "@devbox/daemon/ops.ts";
import { filesOf, runsDir } from "@devbox/daemon/runs.ts";
import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import { backupPaths } from "@devbox/machine/backup.ts";
import { machineFile } from "@devbox/machine/config.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import { Output } from "@devbox/machine/output.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import {
  byRepo,
  parseSkillsFlag,
  skillsFlagValue,
} from "@devbox/machine/skill-refs.ts";
import type { RepoRefs } from "@devbox/machine/skill-refs.ts";
import {
  addSourceOf,
  removeWordsOf,
  skillsAddArgs,
  skillsRemoveArgs,
} from "@devbox/machine/skills.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { tunnelTokenFile } from "@devbox/machine/tunnel.ts";
import { DAEMON_UNIT, UPDATES_UNIT } from "@devbox/machine/unit-names.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, ManagedRuntime, Option, Result } from "effect";
import { constVoid } from "effect/Function";

import { cleanReader } from "../../src/clean/reader.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { makeMachine, SELF } from "../support/host.ts";
import type { FakeMachine } from "../support/host.ts";
import { machineLayer } from "../support/run.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const NASTY = [
  " ",
  "\n",
  "\r",
  "\t",
  "\0",
  "'",
  '"',
  "`id`",
  "$(id)",
  ["$", "{HOME}"].join(""),
  "$HOME",
  ";id",
  "; id;",
  "|id",
  "&& id",
  "&id&",
  "\nid\n",
  "' id '",
  "'; id; '",
  "\\",
  "\\\n",
  "#",
  "*",
  "?",
  "[a-z]",
  "{a,b}",
  "~",
  "!",
  "%h",
  "<x",
  "(id)",
  "-",
  "--",
  "-oProxyCommand=id",
  " -oProxyCommand=id",
  "--root=x",
  "--tunnel",
  "-v",
  "=",
  ",",
  ",,",
  "@",
  "/",
  "../",
  "../decoy",
  "/../../decoy",
  ":",
  ".",
  "..",
  "none",
  "pick",
  "\u00A0",
  "\u2028",
  "\u0430",
  "\u0661",
  "\u2212v",
  "é",
] as const;

const OPTIONS = ["-", "--", "-v", "-rf", "-oProxyCommand=id"] as const;

const KEYS: readonly string[] = [
  `made-up-key${"A".repeat(32)}`,
  `-made_up-key${"B".repeat(31)}`,
  "made-up'; id; '",
];

const HUBS = [
  null,
  "https://hub.example.com",
  "https://hub.example.com",
  "https://hub.example.com:8443",
  "https://hub.example.com/'; id; '",
] as const;

const isPassedOn = (word: string) => !word.includes("'");

const GOOD = {
  name: ["edge-8", "a", "7", "edge.local", "Edge-8.example.com", "x-"],
  user: ["pun", "_svc", "ops.team-2", "root"],
  host: ["edge-8", "edge-8.example.com", "100.64.0.7", "fd7a:115c::7", "none"],
  port: ["22", "2222", "1", "65535", "022"],
  jump: ["", "bastion", "ops@bastion.example.com:2222", "a,b@c,d:1,e_f@g"],
  join: ["made-up-join-code-0123456789", "-made_up-join-code", "-".repeat(16)],
  token: ["bWFkZS11cA==", "-made_up/token+", "x"],
  url: ["https://edge-8.example.com", "https://a.b", "https://x-1.y-2.z"],
  unit: ["nginx.service", "a@b.service", "x_1:y.service", "getty@tty1.service"],
  lines: ["1", "50", "500", "007"],
  from: ["0", "17", "999999999999"],
  snapshot: ["1a2b3c4d", "00000007", "ffffffff", "0"],
  id: ["claudeAgent_work", "codex_0f1e2d3c", "a-", "Z9"],
  driver: ["claudeAgent", "codex"],
  title: ["Work", "งานประจำ", "a 👩‍💻 b", "$(id); `x`", "-rf"],
  color: ["#2563eb", "#FFFFFF"],
} as const;

const REFS = [
  "acme/skills",
  "acme/skills@grill-me",
  "Acme/Skills@two",
  "a/b",
  "a/_.b@0",
  "vercel/turborepo",
  "9-lives/x@y-",
  ...OLD_SKILL_IDS.map(({ id }) => id),
] as const;

const RECORDED: readonly (readonly [string, ...string[]])[] = [
  ["--name", "edge-7"],
  ["--name=edge-7"],
  ["--agents", "claude"],
  ["--agents=claude,codex"],
  ["--apps", "t3"],
  ["--apps=none"],
  ["--tools", "go"],
  ["--tools=none"],
  ["--skills", "acme/old"],
  ["--skills="],
  ["--spoke"],
  ["--rex"],
  ["--trust=-made-up"],
  ["--hub-url", "https://hub.example.com"],
  ["--tunnel"],
  ["--public-url", "https://old.example.com"],
  ["--public-url=https://old.example.com"],
  ["--port", "3773"],
];

const CHOSEN = ["--agents", "--apps", "--tools", "--skills"] as const;
const PUBLISHED = ["--tunnel", "--public-url"] as const;

interface Sent {
  readonly fields: Fields;
  readonly isWhole: boolean;
}

interface Flagged {
  readonly do: "record";
  readonly flags: readonly number[];
}

interface Install extends Sent {
  readonly do: "install";
  readonly hub: number;
  readonly key: number;
}

interface Up extends Sent {
  readonly do: "apply" | "restore" | "tunnel";
}

type AccountSent = Fields & {
  readonly id?: string;
  readonly driver?: string;
  readonly color?: string;
};

interface Copy extends Sent {
  readonly do: "copy";
  /** The one account it names. */
  readonly account: AccountSent;
}

interface Root extends Sent {
  readonly do: "restart" | "journal";
}

interface Log extends Sent {
  readonly do: "log";
  readonly after: string | null;
}

interface Bare {
  readonly do: "untunnel" | "end";
}

type Around = Flagged | Bare;

type Started = Copy | Install | Up;

type Read = Log | Root;

type Asking = Started | Read;

type Step = Around | Asking;

const spoiled = (random: Random, value: string, others: readonly string[]) => {
  const nasty = random.pick(random.chance(0.3) ? OPTIONS : NASTY);
  const at = random.int(value.length + 1);
  const parts = value.split(/(?<=[@/,:.])/u);
  const part = random.int(parts.length);

  const within = parts.with(part, `${nasty}${parts[part] ?? ""}`).join("");

  const ways = [
    `${value.slice(0, at)}${nasty}${value.slice(at)}`,
    within,
    within,
    within,
    `${nasty}${value}`,
    `${value}${nasty}`,
    nasty,
    "",
    others[random.int(others.length)] ?? "",
    value.repeat(1 + random.int(300)).slice(0, 4000),
  ] as const;

  return random.pick(ways);
};

const sent = (random: Random, fields: AccountSent) => {
  if (random.chance(0.5)) {
    return { fields, isWhole: true } satisfies Sent;
  }

  const names = Object.keys(fields);
  const others = Object.values(fields);
  const bad = new Set([names[random.int(names.length)]]);

  if (random.chance(0.3)) {
    bad.add(names[random.int(names.length)]);
  }

  return {
    fields: Object.fromEntries(
      Object.entries(fields).map(([name, value]) => [
        name,
        bad.has(name) ? spoiled(random, value, others) : value,
      ])
    ),
    isWhole: false,
  } satisfies Sent;
};

const someOf = (random: Random, all: readonly string[]) => {
  const some = all.filter(() => random.chance(2 / all.length));

  return some.length === 0 ? "none" : some.join(random.pick([",", ", "]));
};

const without = (random: Random, chance: number, fields: AccountSent) =>
  random.chance(chance) ? {} : fields;

const chosen = (random: Random) => ({
  agents: someOf(random, AGENT_IDS),
  apps: someOf(random, APP_IDS),
  tools: someOf(random, TOOL_IDS),
  ...without(random, 0.3, { skills: someOf(random, REFS) }),
});

const KINDS = [
  "record",
  "install",
  "install",
  "install",
  "apply",
  "apply",
  "copy",
  "copy",
  "tunnel",
  "untunnel",
  "restore",
  "restart",
  "journal",
  "log",
  "end",
  "end",
  "end",
] as const satisfies readonly Step["do"][];

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  record: (random) => ({
    do: "record",
    flags: RECORDED.flatMap((_, i) => (random.chance(0.3) ? [i] : [])),
  }),
  install: (random) => ({
    do: "install",
    hub: random.int(HUBS.length),
    key: random.int(KEYS.length),
    ...sent(random, {
      name: random.pick(GOOD.name),
      user: random.pick(GOOD.user),
      host: random.pick(GOOD.host),
      port: random.pick(GOOD.port),
      ...without(random, 0.4, { jump: random.pick(GOOD.jump) }),
      ...without(random, 0.5, { join: random.pick(GOOD.join) }),
      ...chosen(random),
    }),
  }),
  apply: (random) => ({ do: "apply", ...sent(random, chosen(random)) }),
  copy: (random) => {
    const lists = sent(random, chosen(random));

    const account = sent(random, {
      id: random.pick(GOOD.id),
      driver: random.pick(GOOD.driver),
      name: random.pick(GOOD.title),
      ...without(random, 0.4, { color: random.pick(GOOD.color) }),
    });

    return {
      do: "copy",
      account: account.fields,
      fields: lists.fields,
      isWhole: lists.isWhole && account.isWhole,
    };
  },
  tunnel: (random) => ({
    do: "tunnel",
    ...sent(random, {
      token: random.pick(GOOD.token),
      url: random.pick(GOOD.url),
    }),
  }),
  untunnel: () => ({ do: "untunnel" }),
  restore: (random) => ({
    do: "restore",
    ...sent(random, { snapshot: random.pick(GOOD.snapshot) }),
  }),
  restart: (random) => ({
    do: "restart",
    ...sent(random, {
      unit: random.chance(0.8)
        ? random.pick(GOOD.unit)
        : random.pick([DAEMON_UNIT, UPDATES_UNIT]),
    }),
  }),
  journal: (random) => ({
    do: "journal",
    ...sent(random, {
      unit: random.pick(GOOD.unit),
      lines: random.pick(GOOD.lines),
    }),
  }),
  log: (random) => ({
    do: "log",
    after: random.chance(0.6) ? null : random.pick(NASTY),
    ...sent(random, { from: random.pick(GOOD.from) }),
  }),
  end: () => ({ do: "end" }),
};

const PLAIN = /^[A-Za-z0-9_+=.,:@/-]*$/u;

const isWord = (word: string) =>
  word !== "" && !word.startsWith("-") && PLAIN.test(word);

interface Parsed {
  readonly options: readonly (readonly [string, string])[];
  readonly rest: readonly string[];
}

const split = (arg: string) => {
  const [name = "", ...value] = arg.split("=");

  return arg.startsWith("--")
    ? ([name, value.join("=")] as const)
    : ([arg.slice(0, 2), arg.slice(2)] as const);
};

const parsed: (
  args: readonly string[],
  takeValue: readonly string[],
  mostRest?: number
) => Parsed = (args, takeValue, mostRest = Number.POSITIVE_INFINITY) => {
  const [arg, next = "", ...more] = args;

  if (arg === undefined || arg === "--" || mostRest === 0) {
    return { options: [], rest: arg === "--" ? args.slice(1) : args };
  }

  if (!arg.startsWith("-") || arg === "-") {
    const { options, rest } = parsed(args.slice(1), takeValue, mostRest - 1);

    return { options, rest: [arg, ...rest] };
  }

  const [name, attached] = split(arg);
  const isTaking = attached === "" && takeValue.includes(name);

  const { options, rest } = parsed(
    isTaking ? more : args.slice(1),
    takeValue,
    mostRest
  );

  return {
    options: [[name, isTaking ? next : attached] as const, ...options],
    rest,
  };
};

type Json = string | readonly Json[] | { readonly [key: string]: Json } | null;

const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);

const holds = (...checks: readonly boolean[]) => checks.every(Boolean);

const SSH_VALUED = "B b c D E e F I i J L l m O o P p Q R S W w"
  .split(" ")
  .map((letter) => `-${letter}`);

const isSshTo = (
  argv: readonly string[],
  { user = "", host = "", port, jump = "" }: Fields
) => {
  const { options, rest } = parsed(argv.slice(1), SSH_VALUED, 2);
  const [destination = "", ...remote] = rest;
  const at = destination.lastIndexOf("@");
  const hops = jump === "" ? [] : [["-J", jump]];

  const asked = [
    ["-T", ""],
    ["-o", "BatchMode=yes"],
    ["-o", "StrictHostKeyChecking=accept-new"],
    ["-o", "ConnectTimeout=20"],
    ["-o", "ServerAliveInterval=30"],
    ["-p", String(Number(port))],
    ...hops,
  ];

  return holds(
    argv[0] === "ssh",
    same(options, asked),
    same([destination.slice(0, at), destination.slice(at + 1)], [user, host]),
    [user, host, ...(jump === "" ? [] : jump.split(","))].every(isWord),
    same(remote, ["sh", "-s"])
  );
};

const listed = (text: string) => {
  const words = text.split(",").map((word) => word.trim());

  return same(words, ["none"]) ? [] : words;
};

const isListOf = (value: string | undefined, text: string | undefined) =>
  value !== undefined &&
  text !== undefined &&
  holds(
    isWord(value),
    same(listed(value).toSorted(), [...new Set(listed(text))].toSorted())
  );

const refsMeant = (text: string) =>
  listed(text).flatMap((word) => {
    const old = OLD_SKILL_IDS.find(({ id }) => id === word);

    return old === undefined
      ? [word.toLowerCase()]
      : old.skills.map((skill) => `${old.repo}@${skill}`.toLowerCase());
  });

const isAddedAndRemoved = (group: RepoRefs, meant: readonly string[]) => {
  const { repo, skills } = addSourceOf(group);
  const words = removeWordsOf(group);
  const name = repo.slice("https://github.com/".length, -".git".length);
  const refs = skills.map((skill) => `${name}@${skill}`);

  const add = [
    "npx",
    "-y",
    "skills",
    "add",
    `https://github.com/${name}.git`,
    ...(skills.length === 0 ? [] : ["--skill", ...skills]),
    "--global",
    "--yes",
    "--copy",
    "--agent",
    "codex",
  ];

  const remove = ["npx", "-y", "skills", "remove", ...words];
  const asked = skills.length === 0 ? [name] : refs;

  return holds(
    /^[^/]+\/[^/]+$/u.test(name),
    [name, ...skills, ...words].every(isWord),
    asked.every((ref) => meant.includes(ref.toLowerCase())),
    words.every((word) => word === name || skills.includes(word)),
    same(skillsAddArgs({ repo, skills }, ["codex"]), add),
    same(skillsRemoveArgs(words), [...remove, "--global", "--yes"])
  );
};

const isSkills = (value: string | undefined, text: string | undefined) => {
  if (value === undefined || text === undefined) {
    return value === text;
  }

  const refs = Result.getOrThrow(parseSkillsFlag(value));
  const meant = refsMeant(text);

  return (
    refs !== "pick" &&
    holds(
      isWord(value),
      refsMeant(value).every((ref) => meant.includes(ref)),
      byRepo(refs).every((group) => isAddedAndRemoved(group, meant))
    )
  );
};

const isChosen = (args: readonly string[], fields: Fields) => {
  const { options, rest } = parsed(args, CHOSEN);
  const names = options.map(([name]) => name);
  const [agents, apps, tools, skills] = options.map(([, value]) => value);

  return holds(
    rest.length === 0,
    same(names, CHOSEN.slice(0, fields.skills === undefined ? 3 : 4)),
    isListOf(agents, fields.agents),
    isListOf(apps, fields.apps),
    isListOf(tools, fields.tools),
    isSkills(skills, fields.skills)
  );
};

const UNSEEN_CODES = [
  [0, 0x1f],
  [0x7f, 0x9f],
  [0x20_28, 0x20_2e],
] as const;

const isSeen = (name: string) =>
  Array.from(name, (char) => char.codePointAt(0) ?? 0).every((code) =>
    UNSEEN_CODES.every(([from, to]) => code < from || code > to)
  );

const isCopyOf = (input: string, { account, fields }: Copy) => {
  const { accounts, add } = Result.getOrThrow(readCopy(input));

  const [{ color, driver, id, name } = { driver: "", id: "", name: "" }] =
    accounts;

  return holds(
    accounts.length === 1,
    id === account.id,
    driver === account.driver,
    name === account.name,
    color === account.color,
    isWord(id),
    path.dirname(path.join("/made/up", id)) === "/made/up",
    isWord(driver),
    isSeen(name),
    isListOf(add.agents.join(",") || "none", fields.agents ?? "none"),
    isListOf(add.apps.join(",") || "none", fields.apps ?? "none"),
    isListOf(add.tools.join(",") || "none", fields.tools ?? "none"),
    isSkills(skillsFlagValue(add.skills), fields.skills ?? "none")
  );
};

const NO_CODE = "no code";

const STUBS = `
say() { printf '%s\\0' "$1" "\${DEVBOX_JOIN-${NO_CODE}}" "$(($# - 1))" "\${@:2}"; }
mktemp() { echo made-up-file; }
curl() { say curl "$@"; }
sh() { say sh "$@"; }
rm() { say rm "$@"; }
command_not_found_handle() { say other "$@"; }
eval "$1"
`;

const saidBy = (script: string, cwd: string) => {
  const { exitCode, stdout } = Bun.spawnSync(
    ["/bin/bash", "--noprofile", "--norc", "-c", STUBS, "made-up", script],
    { cwd, env: { PATH: "/made/up", HOME: "/made/up" }, stderr: "ignore" }
  );

  return exitCode === 0 ? stdout.toString().split("\0") : [];
};

const calling = (name: string, code: string, words: readonly string[]) => [
  name,
  code,
  String(words.length),
  ...words,
];

const isScriptFor = (
  script: string,
  { fields, hub, key }: Install,
  cwd: string
) => {
  const { join, name = "" } = fields;
  const said = saidBy(script, cwd);
  const url = join === undefined ? [] : ["--hub-url", HUBS[hub] ?? ""];
  const start = ["made-up-file", "up", "--name", name];
  const end = ["--spoke", `--trust=${KEYS[key] ?? ""}`, ...url];

  const curl = calling("curl", NO_CODE, [
    "-fsSL",
    INSTALL_URL,
    "-o",
    "made-up-file",
  ]);

  const removing = calling("rm", NO_CODE, ["-f", "made-up-file"]);
  const from = curl.length + 3;
  const up = said.slice(from, -removing.length - 1);
  const choices = up.slice(start.length, -end.length);
  const whole = [...start, ...choices, ...end];

  return holds(
    isWord(name),
    PLAIN.test(join ?? ""),
    same(said, [
      ...curl,
      ...calling("sh", join ?? NO_CODE, whole),
      ...removing,
      "",
    ]),
    isChosen(choices, fields)
  );
};

const flagsBut = (flags: readonly number[], gone: readonly string[]) =>
  flags.flatMap((at) => {
    const flag = RECORDED[at] ?? [""];

    return gone.includes(split(flag[0])[0]) ? [] : flag;
  });

const isOrigin = (text: string) => {
  const url = URL.parse(text);

  return holds(
    isWord(text),
    text.startsWith("https://"),
    url?.origin === text,
    url?.port === ""
  );
};

const isService = (unit: string) =>
  holds(isWord(unit), !unit.includes("/"), unit.endsWith(".service"));

const output = Output.make({
  stdout: constVoid,
  stderr: constVoid,
  paint: (_, text) => text,
  stdoutColor: false,
  interactive: false,
  readAnswer: Effect.die("no terminal in a search"),
  pickMany: () => Effect.succeed([]),
});

const world = async () => {
  const m = makeMachine();

  const runtime = ManagedRuntime.make(
    Layer.mergeAll(Layer.succeed(Output, output), machineLayer(m)).pipe(
      Layer.provideMerge(BunServices.layer)
    )
  );

  const actions = await runtime.runPromise(
    Effect.scoped(
      actionsHere({
        cleanReader,
        skillsReader: newSkillsReader(),
        home: m.home,
        who: "spoke",
        untrust: constVoid,
      })
    )
  );

  m.respond = ([command, verb]) =>
    command === "systemctl" || command === "journalctl"
      ? {
          code: 0,
          stderr: "",
          stdout:
            verb === "show"
              ? "ActiveState=active\nSubState=running\nType=simple\n"
              : "",
        }
      : undefined;

  const { dir, env } = backupPaths(m.home);
  mkdirSync(dir, { recursive: true });
  writeFileSync(env, "RESTIC_REPOSITORY=/srv/made-up\n");
  mkdirSync(runsDir(m.home), { recursive: true });
  const decoy = filesOf(runsDir(m.home), "../decoy");
  writeFileSync(decoy.log, "decoy\n");
  writeFileSync(
    decoy.record,
    JSON.stringify({ what: "apply", startedAt: "2026-12-02T10:00:00.000Z" })
  );

  return { m, actions, runtime };
};

interface Called extends Parsed {
  readonly command: string;
}

const rootedSince = (m: FakeMachine, before: number) =>
  m.calls.slice(before).map(([command = "", ...args]) => {
    const { options, rest } = parsed(args, ["-u", "-n", "-o"]);

    return { command, options, rest } satisfies Called;
  });

/**
 * Whatever values a hub signs, each one a machine takes is one word of the ssh, `devbox up`,
 * `devbox backup restore`, systemctl, journalctl or `npx skills` it goes to, as the hub sent it, and never an option or a
 * second command. What a copy adds goes to `devbox copy` alone, and each account's id is one folder. A shell that reads the script an install sends runs the installer once, with
 * those words. A machine that refuses a request runs nothing, and it refuses no request whose
 * values are all as docs/manage-machines.md asks.
 */
export const fields: Search<Step> = {
  steps: (random) => [
    ...(random.chance(0.8) ? [STEPS.record(random)] : []),
    ...Array.from({ length: 3 + random.int(14) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
  ],

  broken: async (steps) => {
    const { m, actions, runtime } = await world();
    const runs: string[] = [];
    let recorded: readonly number[] | null = null;

    const asks = async (
      name: Do,
      signed: Fields,
      hub: string | null = null,
      key = ""
    ) =>
      await runtime.runPromise(
        actions.get(name)?.({
          key,
          fields: signed,
          hasMore: false,
          via: "socket",
          hubUrl: Option.fromNullOr(hub),
        }) ?? Effect.die(`no action ${name}`)
      );

    const asksRoot = async (name: "journal" | "restart-unit", sending: Sent) =>
      await runtime.runPromise(
        Result.match(opOf(name, sending.fields, RUNS_NOTHING), {
          onFailure: (error) =>
            Effect.succeed({ status: 400, body: { error }, said: error }),
          onSuccess: ({ run }) => run,
        })
      );

    const judged = async (
      isGood: boolean,
      asking: () => Promise<Pick<Reply | Done, "status" | "body">>,
      isRight: () => boolean
    ) => {
      const calls = m.calls.length;
      const isBusy = m.processes.length > 0;
      const { body, status } = await asking();

      if (status === 200 || status === 202) {
        if ("run" in body) {
          runs.push(body.run);
        }

        return isRight()
          ? null
          : "a value a hub sent became another word, an option or a command";
      }

      if (m.calls.length !== calls) {
        return "a refused request ran something";
      }

      return isGood && !isBusy && status !== 409
        ? "a request whose values are all good was refused"
        : null;
    };

    const isUp = (
      gone: readonly string[],
      isRest: (rest: readonly string[]) => boolean
    ) => {
      const argv = m.detached.at(-1)?.argv ?? [];
      const front = [...SELF, "up", ...flagsBut(recorded ?? [], gone)];

      return holds(
        same(argv.slice(0, front.length), front),
        isRest(argv.slice(front.length))
      );
    };

    const isRooted = (before: number, calls: readonly Called[]) =>
      same(
        rootedSince(m, before),
        calls.map(({ command, options, rest }) => ({ command, options, rest }))
      );

    const install = async (step: Install) => {
      const hub = HUBS[step.hub] ?? null;
      const key = KEYS[step.key] ?? "";

      const canJoin =
        step.fields.join === undefined || (hub !== null && isPassedOn(hub));

      return await judged(
        step.isWhole && isPassedOn(key) && canJoin,
        async () => await asks("install", step.fields, hub, key),
        () => {
          const ran = m.detached.at(-1);

          return holds(
            isSshTo(ran?.argv ?? [], step.fields),
            isScriptFor(ran?.input ?? "", step, m.base)
          );
        }
      );
    };

    const apply = async (step: Sent) =>
      await judged(
        step.isWhole,
        async () => await asks("apply", step.fields),
        () => isUp(CHOSEN, (rest) => isChosen(rest, step.fields))
      );

    const copy = async (step: Copy) =>
      await judged(
        step.isWhole,
        async () =>
          await asks("copy", {
            ...step.fields,
            accounts: JSON.stringify([step.account]),
          }),
        () => {
          const ran = m.detached.at(-1);

          return holds(
            same(ran?.argv ?? [], [...SELF, "copy"]),
            isCopyOf(ran?.input ?? "", step)
          );
        }
      );

    const tunnel = async (step: Sent) => {
      const { token = "", url = "" } = step.fields;

      return await judged(
        step.isWhole,
        async () => await asks("tunnel", step.fields),
        () =>
          holds(
            isOrigin(url),
            /^[A-Za-z0-9+/_=-]+$/u.test(token),
            readFileSync(tunnelTokenFile(m.home), "utf-8").trim() === token,
            isUp(PUBLISHED, (rest) =>
              same(rest, ["--tunnel", "--public-url", url])
            )
          )
      );
    };

    const restore = async (step: Sent) =>
      await judged(
        step.isWhole,
        async () =>
          await asks("backup-memory", { act: "restore", ...step.fields }),
        () => {
          const { snapshot = "" } = step.fields;
          const folder = path.join(m.home, `restored-${runs.at(-1)}`);

          return holds(
            isWord(snapshot),
            !existsSync(folder),
            same(m.detached.at(-1)?.argv ?? [], [
              ...SELF,
              "backup",
              "restore",
              folder,
              "--snapshot",
              snapshot,
            ])
          );
        }
      );

    const restart = async (step: Sent) => {
      const { unit = "" } = step.fields;
      const isOwn = unit === DAEMON_UNIT || unit === UPDATES_UNIT;
      const before = m.calls.length;

      return await judged(
        step.isWhole && !isOwn,
        async () => await asksRoot("restart-unit", step),
        () =>
          holds(
            !isOwn,
            isService(unit),
            isRooted(before, [
              {
                command: "systemctl",
                options: [["--property", "ActiveState,SubState,Type"]],
                rest: ["show", unit],
              },
              {
                command: "systemctl",
                options: [],
                rest: ["try-restart", unit],
              },
            ])
          )
      );
    };

    const journal = async (step: Sent) => {
      const { lines, unit = "" } = step.fields;
      const count = Number(lines);
      const before = m.calls.length;

      return await judged(
        step.isWhole,
        async () => await asksRoot("journal", step),
        () =>
          holds(
            isService(unit),
            count >= 1 && count <= 500,
            isRooted(before, [
              {
                command: "journalctl",
                options: [
                  ["-u", unit],
                  ["-n", String(count + JOURNAL_BEFORE)],
                  ["--no-pager", ""],
                  ["-o", "short-iso"],
                ],
                rest: [],
              },
            ])
          )
      );
    };

    const log = async (step: Log) => {
      const run = `${runs.at(-1) ?? ""}${step.after ?? ""}`;

      return await judged(
        step.isWhole && step.after === null && runs.length > 0,
        async () => await asks("log", { ...step.fields, run }),
        () => runs.includes(run)
      );
    };

    const record = (step: Flagged) => {
      recorded = step.flags;
      mkdirSync(path.dirname(machineFile(m.home)), { recursive: true });
      writeFileSync(
        machineFile(m.home),
        JSON.stringify({ data: m.home, up: flagsBut(step.flags, []) })
      );

      return null;
    };

    const play = async (step: Step) => {
      switch (step.do) {
        case "record": {
          return record(step);
        }

        case "install": {
          return await install(step);
        }

        case "apply": {
          return await apply(step);
        }

        case "copy": {
          return await copy(step);
        }

        case "tunnel": {
          return await tunnel(step);
        }

        case "untunnel": {
          return await judged(
            true,
            async () => await asks("untunnel", {}),
            () => isUp(PUBLISHED, (rest) => rest.length === 0)
          );
        }

        case "restore": {
          return await restore(step);
        }

        case "restart": {
          return await restart(step);
        }

        case "journal": {
          return await journal(step);
        }

        case "log": {
          return await log(step);
        }

        case "end": {
          m.processes = [];

          return null;
        }

        default: {
          return step satisfies never;
        }
      }
    };

    try {
      return await firstBroken(steps, play);
    } finally {
      await runtime.dispose();
      rmSync(m.base, { recursive: true, force: true });
    }
  },
};
