import { Database } from "bun:sqlite";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { hubJoinFile, tokenFor } from "@devbox/daemon/dial.ts";
import { flagValue } from "@devbox/daemon/leave.ts";
import { presentAgents } from "@devbox/machine/agents.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { SOURCED_BY_DEVBOX } from "@devbox/machine/dotfiles-here.ts";
import { OWED_T3, readOwed } from "@devbox/machine/owed.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Effect, Option } from "effect";

import { postStart } from "../../src/machine/setup.ts";
import { lockHere } from "../../src/machine/skill-lock.ts";
import { write } from "../support/files.ts";
import { makeMachine, ok } from "../support/host.ts";
import type { FakeMachine } from "../support/host.ts";
import { dashedHubKey } from "../support/keys.ts";
import { devboxInTrouble, runWith } from "../support/run.ts";
import type { Trouble } from "../support/run.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const KEYS = [publicKeyOf(dashedHubKey()), "A".repeat(43)] as const;

const MACHINES = ["user", "user", "system", "none"] as const;

const OWN = [
  "claude",
  "herdr",
  "agents",
  "shell",
  "skill",
  "tool",
  "unit",
] as const;

const OWN_APPS = ["browser", "rex"] as const;

type Own = (typeof OWN)[number] | (typeof OWN_APPS)[number];

const AGENTS = ["claude", "codex", "devin"] as const;

const APPS = [
  "t3",
  "rex",
  "herdr",
  "orca",
  "agent-browser",
  "board",
  "capy",
] as const;

const TOOLS = ["node", "python", "go"] as const;

const SKILLS = [
  "acme/skills",
  "acme/skills@one",
  "acme/skills@two",
  "edge/kit@edge-kit",
] as const;

const SUPERVISORS = ["auto", "system", "user", "detached"] as const;

type Runs = (typeof MACHINES)[number];

type Supervisor = (typeof SUPERVISORS)[number];

const BASE_DIRS = ["in data", "in data", "own"] as const;

const RUNS_UNDER: Readonly<
  Record<Runs, readonly [Supervisor, ...Supervisor[]]>
> = {
  user: ["auto", "auto", "user", "detached"],
  system: ["auto", "auto", "auto", "system", "user", "detached"],
  none: ["auto", "detached"],
};

const PASTED = {
  "--agents": AGENTS,
  "--apps": APPS,
  "--tools": TOOLS,
  "--skills": SKILLS,
} as const;

type Pasted = keyof typeof PASTED;

const PASTED_FLAGS = ["--agents", "--apps", "--tools", "--skills"] as const;

/** The flags of one `devbox up`. A list that is null is left to what the machine saved. */
export interface Flags {
  readonly agents: readonly string[] | null;
  readonly apps: readonly string[] | null;
  readonly tools: readonly string[] | null;
  readonly skills: readonly string[] | null;
  readonly name: string;
  readonly supervisor: Supervisor;
  readonly hub: boolean;
  readonly spoke: {
    readonly trust: readonly string[];
    readonly hub: string | null;
  } | null;
  readonly publicUrl: boolean;
  /** Whether `--data` is another directory than the one the machine began with. */
  readonly moved: boolean;
  /** Null leaves `--base-dir` out, so T3 Code's data stays where it was or follows `--data`. */
  readonly baseDir: (typeof BASE_DIRS)[number] | null;
}

export type Step =
  | {
      readonly do: "machine";
      readonly runs: Runs;
      /** Whether `--data` is a directory other than `$HOME`. */
      readonly persist: boolean;
      /** Whether agent sessions are open in its T3 Code whenever that runs. */
      readonly sessions: boolean;
    }
  | { readonly do: "own"; readonly what: Own }
  | {
      readonly do: "up";
      readonly flags: Flags;
      readonly trouble: Trouble | null;
    }
  | { readonly do: "elsewhere"; readonly hub: string }
  | { readonly do: "paste"; readonly flag: Pasted; readonly names: string }
  | { readonly do: "release" }
  | { readonly do: "code" }
  | { readonly do: "reboot" }
  | { readonly do: "login" };

const some = (random: Random, from: readonly string[]) =>
  from.filter(() => random.chance(0.4));

const listOf = (random: Random, from: readonly string[], named: boolean) =>
  !named && random.chance(0.3) ? null : some(random, from);

const spokeOf = (random: Random) =>
  random.chance(0.5)
    ? {
        trust: some(random, KEYS),
        hub: random.pick([null, null, "one", "two"]),
      }
    : null;

const fewOf = (random: Random) =>
  ({
    agents: random.chance(0.8) ? ["claude"] : [],
    apps: some(random, APPS.slice(1)),
    tools: [],
    skills: [],
    name: "edge-7",
    supervisor: "auto",
    hub: random.chance(0.3),
    spoke: random.chance(0.3) ? { trust: some(random, KEYS), hub: null } : null,
    publicUrl: false,
    moved: false,
    baseDir: null,
  }) satisfies Flags;

const manyOf = (random: Random, named: boolean) =>
  ({
    agents: listOf(random, AGENTS, named),
    apps: random.chance(0.6)
      ? ["t3", ...some(random, APPS.slice(1))]
      : listOf(random, APPS, named),
    tools: listOf(random, TOOLS, named),
    skills: listOf(random, SKILLS, named),
    name: random.pick(["edge-7", "edge-8"]),
    supervisor: random.chance(0.6) ? "auto" : random.pick(SUPERVISORS),
    hub: random.chance(0.3),
    spoke: spokeOf(random),
    publicUrl: random.chance(0.2),
    moved: false,
    baseDir: null,
  }) satisfies Flags;

const flagsOf = (
  random: Random,
  { few, moves }: { readonly few: boolean; readonly moves: boolean },
  named: boolean
) => {
  const flags = few ? fewOf(random) : manyOf(random, named);

  return moves
    ? ({
        ...flags,
        moved: random.chance(0.5),
        baseDir: random.pick([null, ...BASE_DIRS]),
      } satisfies Flags)
    : flags;
};

const troubleOf = (random: Random, few: boolean) => {
  if (random.chance(0.35)) {
    return null;
  }

  const kill = random.chance(0.6);

  return {
    how: kill ? "kill" : "fail",
    at: 1 + random.int(random.pick(few ? [30, 60] : [50, kill ? 170 : 210])),
    half: random.chance(0.3),
  } satisfies Trouble;
};

const between = (random: Random) =>
  (random.chance(0.3)
    ? [{ do: random.pick(["release", "code", "reboot", "login"]) }]
    : []) satisfies readonly Step[];

const VERSIONS = ["0.2.0", "0.3.0", "0.4.0", "0.5.0", "0.6.0"];

const TREES = ["a", "b", "c", "d", "e"].map((letter) => letter.repeat(40));

const HUBS: ReadonlyMap<string, string> = new Map([
  ["one", "https://one.example.com"],
  ["two", "https://two.example.com"],
]);

const PUBLIC_URL = "https://edge.example.com";

const T3S = [
  "system:devbox.service",
  "user:devbox.service",
  "user:t3code.service",
];

const DETACHED = "detached";

interface World {
  readonly runs: Runs;
  readonly persist: boolean;
  readonly sessions: boolean;
  readonly own: readonly Own[];
  readonly releases: number;
  readonly codes: number;
  readonly login: boolean;
}

const FIRST: World = {
  runs: "user",
  persist: false,
  sessions: false,
  own: [],
  releases: 0,
  codes: 0,
  login: false,
};

const NO_FLAGS: readonly string[] = [];

const ONE_SESSION = (() => {
  const db = new Database(":memory:");
  db.run(
    "CREATE TABLE orchestration_v2_projection_provider_sessions (status TEXT)"
  );
  db.run(
    "INSERT INTO orchestration_v2_projection_provider_sessions VALUES ('ready')"
  );

  const bytes = db.serialize();
  db.close();

  return bytes;
})();

const NAMES = /"(?:added|before)": \[[^\]]*\]/gu;

const withoutNames = (at: string, text: string) =>
  at.endsWith("/installed-skills.json") ? text.replaceAll(NAMES, "") : text;

const textOf = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : "";

const ownFiles: Readonly<Record<Own, Readonly<Record<string, string>>>> = {
  browser: {
    ".local/bin/agent-browser": "my own agent-browser\n",
    ".agent-browser/browsers/chrome-1/chrome": "my own chrome\n",
  },
  claude: { ".local/bin/claude": "my own claude\n" },
  herdr: { ".local/bin/herdr": "my own herdr\n" },
  agents: {
    ".agents/notes.md": "my own notes\n",
    ".agents/skills/mine/SKILL.md": "# mine\n",
  },
  rex: { ".local/bin/rex": "my own rex\n" },
  shell: {
    ".zshrc": `${SOURCED_BY_DEVBOX}\nsource "/old/checkout/zshrc"\nexport MINE=1\n`,
  },
  skill: { ".claude/skills/mine/SKILL.md": "# mine\n" },
  tool: { ".config/mise/conf.d/mine.toml": '[tools]\nuv = "0.9"\n' },
  unit: {
    ".config/systemd/user/mine.service": "[Service]\nExecStart=/bin/mine\n",
    ".config/systemd/user/t3code.service.d/mine.conf": "[Service]\nNice=5\n",
  },
};

class Played {
  readonly m: FakeMachine;
  readonly first: string;
  readonly second: string;
  readonly ownBaseDir: string;
  data: string;
  readonly checkout: string;
  world: World;
  readonly startedFrom = new Map<string, string>();
  twoT3s = false;
  servesToSetUp: { setup: boolean; data: string; baseDir: string }[] = [];
  timesT3Ended = 0;

  constructor(world: World) {
    this.world = world;
    this.m = makeMachine({
      userBus: world.runs !== "none" || world.login,
      systemd: world.runs === "system",
      sudo: world.runs === "system",
      binaries: new Set(["npm", "gh", "zsh"]),
      repos: new Map([
        ["acme/skills", ["one", "two", "three"]],
        ["edge/kit", ["edge-kit"]],
      ]),
    });

    const { m } = this;
    this.checkout = path.join(m.base, "devbox");
    this.first = world.persist ? path.join(m.base, "persist") : m.home;
    this.second = path.join(m.base, "second");
    this.ownBaseDir = path.join(m.base, "t3-own");
    this.data = this.first;
    m.self = ["/opt/bun", path.join(this.checkout, "packages/cli/src/cli.ts")];
    mkdirSync(path.join(this.checkout, "apps/hub/out"), { recursive: true });
    write(
      path.join(m.etc, "passwd"),
      "agent:x:1000:1000::/home:/usr/bin/zsh\n"
    );

    for (const data of [this.first, this.second]) {
      write(path.join(data, ".local/bin/mise"), "");
    }

    if (world.sessions) {
      for (const baseDir of [
        path.join(this.first, ".t3"),
        path.join(this.second, ".t3"),
        this.ownBaseDir,
      ]) {
        const database = path.join(baseDir, "userdata/statev2.sqlite");
        mkdirSync(path.dirname(database), { recursive: true });
        writeFileSync(database, ONE_SESSION);
      }
    }

    write(path.join(m.home, ".capy/dock/credential.json"), "{}");

    for (const what of world.own) {
      for (const [file, text] of Object.entries(ownFiles[what])) {
        write(path.join(m.home, file), text);
      }
    }

    if (world.own.includes("rex")) {
      m.rex.installed = "user";
    }

    if (world.own.includes("unit")) {
      m.units.set("user:mine.service", { active: true, enabled: true });
    }

    m.respond = (argv) => {
      if (argv[0] === "git" && argv[3] === "rev-parse") {
        return ok(`${TREES[this.world.codes] ?? ""}\n`);
      }

      return argv[0] === "/opt/bun" ? ok() : undefined;
    };

    const spent = new Set<string>();

    m.answer = (url, request) => {
      const hub = [...HUBS].find(([, at]) => url === `${at}/api/enroll/take`);

      if (hub === undefined) {
        return;
      }

      if (spent.has(request.body ?? "")) {
        return { status: 403, body: "{}" };
      }

      spent.add(request.body ?? "");

      return {
        status: 200,
        body: JSON.stringify({
          name: "edge",
          token: `made-up-token-${hub[0]}`,
        }),
      };
    };

    this.publish();
    this.watch();
  }

  publish() {
    const version = VERSIONS[this.world.releases] ?? "0.9.0";
    this.m.latest = version;
    this.m.boardLatest = version;
    this.m.capyLatest = version;
  }

  dataIn(text: string) {
    return (
      [this.first, this.second].find((data) =>
        [`--data ${data} `, `${data}/.local/`].some((part) =>
          text.includes(part)
        )
      ) ?? this.data
    );
  }

  sourceOf(key: string, serves = "") {
    const [scope = "", unit = ""] = key.split(":");

    const file =
      scope === "system"
        ? path.join(this.m.etc, "systemd/system", unit)
        : path.join(this.m.home, ".config/systemd/user", unit);

    const unitText =
      serves ||
      [file, path.join(`${file}.d`, "devbox.conf")].map(textOf).join("\n");

    const data = this.dataIn(unitText);
    const modules = path.join(data, ".local/lib/node_modules");

    const program = new Map([
      ["devbox.service", path.join(modules, "t3/package.json")],
      ["t3code.service", path.join(modules, "t3/package.json")],
      [
        "devbox-board.service",
        path.join(modules, "@vercel/board/package.json"),
      ],
      ["capy-dock.service", path.join(this.m.home, ".capy/bin/capy")],
    ]).get(unit);

    if (key === DETACHED) {
      return [
        "",
        "",
        textOf(path.join(modules, "t3/package.json")),
        this.agentsIn(data).join(" "),
      ].join("\n");
    }

    return [
      textOf(file),
      textOf(path.join(`${file}.d`, "devbox.conf")),
      program === undefined ? "" : textOf(program),
      T3S.includes(key) ? this.agentsIn(data).join(" ") : "",
    ].join("\n");
  }

  agentsIn(data: string) {
    return AGENTS.filter((agent) =>
      existsSync(path.join(data, ".local/bin", agent))
    );
  }

  isStale(key: string, now: string) {
    const from = this.startedFrom.get(key);

    if (from === undefined) {
      return false;
    }

    const [was, is] = [from, now].map((text) => {
      const lines = text.split("\n");

      return {
        agents: (lines.at(-1) ?? "").split(" ").filter(Boolean),
        rest: lines.slice(0, -1),
      };
    });

    return (
      was?.rest.join("\n") !== is?.rest.join("\n") ||
      (is?.agents ?? []).some((agent) => was?.agents.includes(agent) !== true)
    );
  }

  running() {
    return new Set(
      [...this.m.units].flatMap(([key, { active }]) => (active ? [key] : []))
    );
  }

  serves() {
    return this.m.processes.filter(({ argv }) => argv.includes("serve"));
  }

  started(key: string) {
    this.startedFrom.set(key, this.sourceOf(key));

    if (T3S.includes(key)) {
      this.countT3s();
    }

    if (key.endsWith(":devbox.service")) {
      this.setsUp(
        /^ExecStart=(?<line>.*)$/mu
          .exec(this.sourceOf(key))
          ?.groups?.line?.split(" ") ?? []
      );
    }
  }

  setsUp(argv: readonly string[]) {
    const after = (flag: string) => argv[argv.indexOf(flag) + 1] ?? "";

    this.servesToSetUp.push({
      setup: !argv.includes("--no-setup"),
      data: after("--data"),
      baseDir: after("--base-dir"),
    });
  }

  countT3s() {
    const running = this.running();
    const units = T3S.filter((key) => running.has(key)).length;
    this.twoT3s ||= units + this.serves().length > 1;
  }

  watch() {
    const { host } = this.m;

    this.m.host = {
      ...host,
      run: (argv, options) =>
        Effect.suspend(() => {
          const before = this.running();

          return Effect.tap(host.run(argv, options), () =>
            Effect.sync(() => {
              const words = argv.filter((a) => a !== "sudo" && a !== "-n");
              const scope = words[1] === "--user" ? "user" : "system";

              const restarted =
                words[0] === "systemctl" && words.includes("restart")
                  ? `${scope}:${words.at(-1)}`
                  : "";

              const running = this.running();

              this.timesT3Ended += T3S.filter(
                (key) =>
                  before.has(key) && (key === restarted || !running.has(key))
              ).length;

              for (const key of running) {
                if (!before.has(key) || key === restarted) {
                  this.started(key);
                }
              }
            })
          );
        }),
      spawnDetached: (argv, options) =>
        Effect.tap(host.spawnDetached(argv, options), (pid) =>
          Effect.sync(() => {
            this.startedFrom.set(
              String(pid),
              this.sourceOf(DETACHED, argv.join(" "))
            );
            this.countT3s();
            this.setsUp(argv);
          })
        ),
      stop: (pid) =>
        Effect.suspend(() => {
          this.timesT3Ended += this.serves().some((p) => p.pid === pid) ? 1 : 0;

          return host.stop(pid);
        }),
    };
  }

  async serveSetsUp() {
    const last = this.servesToSetUp.at(-1);
    this.servesToSetUp = [];

    if (last?.setup !== true) {
      return;
    }

    const data = absolutePath(last.data);

    await runWith(
      this.m,
      postStart(
        {
          data,
          port: 3773,
          baseDir: absolutePath(last.baseDir),
          workspace: data,
          host: "0.0.0.0",
          publicUrl: Option.none(),
          setup: true,
        },
        absolutePath(this.m.home)
      )
    );
  }

  async up(flags: Flags, code: number, trouble?: Trouble) {
    this.data = flags.moved ? this.second : this.first;

    const baseDir = {
      "in data": path.join(this.data, ".t3"),
      own: this.ownBaseDir,
    };

    const args = [
      ...argsOf(flags, this.data, code),
      ...(flags.baseDir === null ? [] : ["--base-dir", baseDir[flags.baseDir]]),
    ];

    const tellWhatItAsks: (
      told: Readonly<Record<string, readonly string[]>>
    ) => ReturnType<Played["upWith"]> = async (told) => {
      const ran = await this.upWith(
        [...args, ...Object.values(told).flat()],
        trouble
      );

      const hint = /add (?<flag>--remove|--restart)(?: (?<ids>\S+)$)?/mu.exec(
        ran.err
      )?.groups;

      const serves = /serves (?<baseDir>\S+), so it was not removed/u.exec(
        ran.err
      )?.groups?.baseDir;

      if (serves !== undefined && !("uninstall" in told)) {
        await runWith(
          this.m,
          this.m.host.run([
            path.join(this.data, ".local/bin/t3"),
            "service",
            "uninstall",
            "--base-dir",
            serves,
          ])
        );

        return await tellWhatItAsks({ ...told, uninstall: [] });
      }

      const copies = ran.err.match(/^mkdir -p .*$/gmu);

      if (copies !== null && !("copies" in told)) {
        Bun.spawnSync(["bash", "-c", copies.join("\n")]);

        return await tellWhatItAsks({ ...told, copies: [] });
      }

      const waits = / or --restart installs it$/mu.test(ran.err);

      if (waits && trouble === undefined && !("--restart" in told)) {
        return await tellWhatItAsks({ ...told, "--restart": ["--restart"] });
      }

      return ran.code !== 2 || hint?.flag === undefined || hint.flag in told
        ? ran
        : await tellWhatItAsks({
            ...told,
            [hint.flag]: [hint.flag, hint.ids].filter(
              (word) => word !== undefined
            ),
          });
    };

    return await tellWhatItAsks({});
  }

  saved() {
    return PASTED_FLAGS.flatMap((flag) => {
      const name = flag.slice(2);

      return [
        ...textOf(
          path.join(this.data, ".config/devbox", `${name}.json`)
        ).matchAll(/"(?<id>[^"]+)"/gu),
      ].flatMap(({ groups }) =>
        groups?.id === undefined || groups.id === name
          ? []
          : [`${flag} ${groups.id}`]
      );
    });
  }

  async there() {
    const { value } = await runWith(this.m, presentAgents(this.data));

    const agents = new Set<string>(
      [...value].flatMap(([id, isThere]) => (isThere ? [id] : []))
    );

    return this.saved().filter((each) => {
      const [flag, id = ""] = each.split(" ");

      return flag !== "--agents" || agents.has(id);
    });
  }

  async recorded() {
    const { value } = await runWith(this.m, lastSetUp(this.m.home));

    return Option.isSome(value) ? value.value.up : NO_FLAGS;
  }

  async paste(flag: Pasted, names: string) {
    const { m } = this;
    const had = await this.there();
    const flags = await this.recorded();
    const owed = await runWith(m, readOwed(m.home));
    const running = this.running();
    const ended = this.timesT3Ended;

    const live =
      this.serves().length > 0 || T3S.some((key) => running.has(key));

    await this.upWith([
      ...(flags.length === 0 ? ["--data", this.data, "--name", "edge-7"] : []),
      flag,
      names,
    ]);

    const has = this.saved();

    const gone = had.find(
      (each) => !has.includes(each) && !has.includes(each.split("@")[0] ?? each)
    );

    if (gone !== undefined) {
      return `a pasted line took off ${gone}`;
    }

    const now = await this.recorded();
    const isT3Off = !has.includes("--apps t3");

    const lost = flags.find(
      (each) =>
        !now.includes(each) &&
        !(isT3Off && [PUBLIC_URL, "--public-url"].includes(each))
    );

    if (lost !== undefined) {
      return `a pasted line turned off ${lost.replaceAll(m.base, "")}`;
    }

    const mayEnd = !this.world.sessions || !live || owed.value.has(OWED_T3);

    return !mayEnd && this.timesT3Ended > ended
      ? "a pasted line ended open sessions"
      : null;
  }

  async elsewhere(hub: string) {
    return await this.upWith([
      "--data",
      this.data,
      "--name",
      "edge-7",
      "--spoke",
      "--hub-url",
      HUBS.get(hub) ?? "",
    ]);
  }

  async upWith(flags: readonly string[], trouble?: Trouble) {
    const { m } = this;
    const args = ["up", ...flags];
    const self = { pid: m.pid, argv: [...m.self, ...args] };
    m.processes.push(self);

    const ran = await devboxInTrouble(
      m,
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      args,
      trouble
    );

    m.processes = m.processes.filter((p) => p !== self);
    await this.serveSetsUp();

    return ran;
  }

  async reboot() {
    const { m } = this;
    m.processes = [];
    m.rex.server = null;

    const enabled = [...m.units].filter(([, unit]) => unit.enabled);

    for (const [key, unit] of m.units) {
      m.units.set(key, { ...unit, active: false });
    }

    for (const [key, unit] of enabled) {
      m.units.set(key, { ...unit, active: true });
      this.started(key);
    }

    await this.serveSetsUp();
  }

  snapshot(flags: Flags) {
    const { m } = this;
    const seen = new Map<string, string>();

    const plain = (text: string) =>
      text.replaceAll(m.base, "").replaceAll(/edge-\d-rex/gu, "edge-rex");

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const at = plain(full);

        if (entry.isSymbolicLink()) {
          seen.set(at, `link to ${plain(readlinkSync(full))}`);
        } else if (!entry.isDirectory()) {
          const text = plain(withoutNames(at, readFileSync(full, "utf-8")));

          seen.set(
            at,
            at.endsWith("/mise/config.toml")
              ? text.split("\n").toSorted().join("\n")
              : text
          );
        } else if (at !== "/devbox" && entry.name !== ".devbox-logs") {
          walk(full);

          if (path.basename(dir) === "installs") {
            seen.set(at, "installed");
          }
        }
      }
    };

    walk(m.base);

    for (const [key, { active, enabled }] of m.units) {
      if (active || enabled) {
        const stale =
          active &&
          key !== "user:rex.service" &&
          this.isStale(key, this.sourceOf(key))
            ? ", stale"
            : "";

        seen.set(
          key,
          `${active ? "active" : "stopped"}, ${enabled ? "enabled" : "disabled"}${stale}`
        );
      }
    }

    this.serves().forEach(({ pid, argv }, i) => {
      const stale = this.isStale(
        String(pid),
        this.sourceOf(DETACHED, argv.join(" "))
      );

      seen.set(
        `detached T3 Code ${i + 1}`,
        `${plain(argv.join(" "))}${stale ? ", stale" : ""}`
      );
    });

    for (const [key, values] of m.git) {
      seen.set(`git ${key}`, values.join(","));
    }

    if ([...seen.keys()].some((at) => at.endsWith(":devbox-hub.service"))) {
      seen.set(
        "hub page",
        textOf(path.join(this.checkout, "apps/hub/out/.built"))
      );
    }

    for (const [skill, { source }] of lockHere(m.home) ?? []) {
      seen.set(`skill ${skill}`, source);
    }

    for (const at of seen.keys()) {
      if (mayDiffer(at, flags)) {
        seen.delete(at);
      }
    }

    return seen;
  }

  hasUserUnits() {
    const dir = path.join(this.m.home, ".config/systemd/user");

    return (
      existsSync(dir) &&
      readdirSync(dir).some((name) =>
        /^(?:t3code|devbox\S*)\.service$/u.test(name)
      )
    );
  }

  async misdirects() {
    const { m } = this;

    const unit = [m.home, m.etc]
      .map((root) =>
        textOf(
          path.join(
            root,
            root === m.etc ? "systemd/system" : ".config/systemd/user",
            "devbox-spoke.service"
          )
        )
      )
      .join("");

    const hub = [...HUBS].find(([, url]) => unit.includes(` ${url}`));

    if (hub === undefined) {
      return null;
    }

    const [name, url] = hub;
    const { value } = await runWith(m, tokenFor(url, hubJoinFile(m.home)));

    return Option.exists(value, (text) => text !== `made-up-token-${name}`)
      ? `the spoke sends hub ${name} another hub's token`
      : null;
  }

  lost() {
    return this.world.own
      .flatMap((what) => Object.entries(ownFiles[what]))
      .find(([file, text]) => {
        const now = textOf(path.join(this.m.home, file));

        return file === ".zshrc"
          ? !now.includes("export MINE=1\n")
          : now !== text;
      })?.[0];
  }

  end() {
    rmSync(this.m.base, { force: true, recursive: true });
  }
}

const list = (flag: string, words: readonly string[] | null) =>
  words === null ? [] : [flag, words.join(",") || "none"];

const argsOf = (flags: Flags, data: string, code: number) => {
  const hub = HUBS.get(flags.spoke?.hub ?? "");

  return [
    "--data",
    data,
    "--name",
    flags.name,
    "--supervisor",
    flags.supervisor,
    ...list("--agents", flags.agents),
    ...list("--apps", flags.apps),
    ...list("--tools", flags.tools),
    ...list("--skills", flags.skills),
    flags.hub ? "--hub" : "--no-hub",
    flags.spoke === null ? "--no-spoke" : "--spoke",
    ...(flags.spoke?.trust ?? []).map((key) => `--trust=${key}`),
    ...(hub === undefined
      ? ["--hub-url", "none"]
      : ["--hub-url", hub, "--join", `code-${code}`]),
    "--public-url",
    flags.publicUrl ? PUBLIC_URL : "none",
  ];
};

const mayDiffer = (at: string, flags: Flags) =>
  [
    /\/(?:\.t3|t3-own)\/service\.env$/u.test(at),
    at.includes("/.config/devbox/hub-join") && !at.endsWith("/hub-join"),
    at.endsWith(".tmp"),
    /\/(?:\.t3|t3-own)\//u.test(at) && flags.apps?.includes("t3") !== true,
    at.endsWith("/.config/devbox/skills.json"),
    at.endsWith("/.agents/.skill-lock.json"),
    at.endsWith("/.config/devbox/skills-added") && flags.agents?.length === 0,
    at.endsWith("/.config/devbox/hub-join") &&
      (flags.spoke?.hub ?? null) === null,
    at.startsWith("/home/.capy/dock/"),
    at.startsWith("/home/.capy/dock-install/") &&
      flags.apps?.includes("capy") === true,
    at.includes("/.claude/skills/") &&
      flags.agents?.includes("claude") !== true,
    at.includes("/.agents/skills/") &&
      flags.agents?.some((id) => id !== "claude") !== true,
    /^skill |-skill$/u.test(at) && flags.agents?.length === 0,
  ].some(Boolean);

const LISTS_IN_DATA =
  /^\/home\/\.config\/devbox\/(?:(?:installed-|own-)?(?:agents|apps|tools|skills)\.json|skills-(?:added|left-out\.json)|board-skill|agent-browser-skill)$/u;

interface Past {
  readonly returns: boolean;
  readonly stopped: boolean;
}

const staysBehind = (at: string, flags: Flags, { returns, stopped }: Past) =>
  [
    at.startsWith("/second/") && !flags.moved,
    at.startsWith("/persist/") && flags.moved,
    (at.startsWith("/home/.local/") || LISTS_IN_DATA.test(at)) && flags.moved,
    at.startsWith("/t3-own/") && flags.baseDir !== "own",
    /^\/home\/(?:\.t3|\.claude|\.config\/mise)\//u.test(at) && flags.moved,
    at.includes("/.t3/") && flags.baseDir === "own",
    at === "/home/.agents" && !flags.moved && returns,
    /\/(?:mise\/installs|\.(?:agents|claude)\/skills|\.agents\.devbox-\d+)\//u.test(
      at
    ) && returns,
    /^\/home\/\.agents\.devbox-\d+\//u.test(at) && stopped,
    at.startsWith("skill ") && returns,
  ].some(Boolean);

const nodeMayStay = (flags: Flags) =>
  ["board", "agent-browser"].some((app) => flags.apps?.includes(app) === true);

const differs = (
  got: ReadonlyMap<string, string>,
  want: ReadonlyMap<string, string>,
  flags: Flags,
  past: Past
) => {
  const about = (at: string) =>
    nodeMayStay(flags) &&
    /(?:installs\/node|mise\/config\.toml|installed-tools\.json)$/u.test(at);

  for (const [at, text] of got) {
    if (staysBehind(at, flags, past)) {
      continue;
    }

    if (!about(at) && !want.has(at)) {
      return `left over: ${at.replace("/persist/", "/home/")}`;
    }

    if (!about(at) && want.get(at) !== text) {
      return `differs: ${at.replace("/persist/", "/home/")}${text.includes("stale") ? " is stale" : ""}`;
    }
  }

  const missing = [...want.keys()].find(
    (at) => !got.has(at) && !about(at) && !staysBehind(at, flags, past)
  );

  return missing === undefined ? null : `missing: ${missing}`;
};

const firstLine = (err: string, base: string) =>
  err
    .split("\n")
    .findLast((line) => line.trim() !== "")
    ?.replaceAll(base, "")
    .replaceAll(/\d+/gu, "0")
    .slice(0, 160) ?? "";

const settled = async (played: Played, flags: Flags, code: number) => {
  const ran = await played.up(flags, code);

  if (ran.code !== 0) {
    return { why: firstLine(ran.err, played.m.base) };
  }

  return { seen: played.snapshot(flags) };
};

const unbroken = async (world: World, flags: Flags) => {
  const played = new Played(world);

  try {
    return await settled(played, flags, 0);
  } finally {
    played.end();
  }
};

const alone = (() => {
  const known = new Map<string, ReturnType<typeof unbroken>>();

  return async (world: World, flags: Flags) => {
    const key = JSON.stringify([world, flags]);
    const found = known.get(key) ?? unbroken(world, flags);

    if (known.size > 500) {
      known.clear();
    }

    known.set(key, found);

    return await found;
  };
})();

const named = (flags: Flags, moved: boolean) =>
  ({
    ...flags,
    supervisor:
      moved && flags.supervisor === "auto" ? "system" : flags.supervisor,
    baseDir: flags.baseDir ?? "in data",
    agents: flags.agents ?? [],
    apps: flags.apps ?? [],
    tools: flags.tools ?? [],
    skills: flags.skills ?? [],
  }) satisfies Flags;

const trusting = (flags: Flags, recorded: readonly string[]) =>
  ({
    ...flags,
    spoke:
      flags.spoke === null
        ? null
        : {
            ...flags.spoke,
            trust: [
              ...new Set([
                ...recorded.flatMap((_, i) => {
                  const key = flagValue(recorded, "--trust", i);

                  return key === undefined ? [] : [key.value];
                }),
                ...flags.spoke.trust,
              ]),
            ],
          },
  }) satisfies Flags;

const falls = async (
  played: Played,
  asked: Flags,
  { moved, ...past }: Past & { readonly moved: boolean },
  code: number
) => {
  const flags = trusting(named(asked, moved), await played.recorded());
  const want = await alone(played.world, flags);

  if ("why" in want) {
    return `alone it fails: ${want.why}`;
  }

  const got = await settled(played, flags, code);

  if ("why" in got) {
    return `the next run failed: ${got.why}`;
  }

  if (played.twoT3s) {
    return "two T3 Codes ran at once";
  }

  const lost = played.lost();

  if (lost !== undefined) {
    return `lost the person's own ${lost}`;
  }

  const differ = differs(got.seen, want.seen, flags, past);

  if (differ !== null) {
    return differ;
  }

  const again = await played.up(flags, code);

  if (again.code !== 0 || !again.err.includes("No changes.")) {
    return `a second run does not say No changes: ${
      again.err.split("\n").find((line) => /[✓✔]/u.test(line)) ?? ""
    }`.replaceAll(played.m.base, "");
  }

  const after = differs(played.snapshot(flags), got.seen, flags, past);

  return after === null ? null : `a second run changed the machine, ${after}`;
};

/**
 * Whatever a machine went through, the next `devbox up` with nothing going wrong leaves it as that
 * run alone leaves a machine that has only what the person put there, and the run after it changes
 * nothing. Only one T3 Code runs at a time, what the person put there stays, and the spoke never
 * sends a hub the join token of another. A line somebody pastes, told nothing more, takes off
 * nothing the machine chose, turns off no flag, and ends no session that is open.
 *
 * A run that was killed while it moved T3 Code, with the next one going to a third place, may stop
 * and name the `t3 service uninstall` to run, and one that moves the machine may print what to copy
 * first. The search runs either, and `devbox up` again. A `--data` or `--base-dir` the machine left
 * keeps what `staysBehind` names, and one it is back in also has the tools mise and the skills
 * Claude Code had there the last time, and an `.agents` that was in the way. A move out of `$HOME`
 * that stopped before it was recorded leaves `~/.agents` the link it became, and after any run that
 * stopped half way an `.agents` that was in the way may be kept beside it.
 *
 * `mayDiffer` leaves out what docs/apps.md and docs/agents.md say stays or depends on what the
 * machine chose before: T3 Code's own files once it is dropped, the network choice T3 keeps, the
 * skills dropped since, Capy's own state, a join token no flag asks for, and the `.tmp` a killed
 * write leaves. An agent CLI that left is no reason to restart T3 Code. `auto` keeps the scope a
 * machine was moved to, or got while `sudo` failed, so there the last run names its scope.
 */
export const up: Search<Step> = {
  steps: (random) => {
    const many = 1 + random.int(3);
    const runs = random.pick(MACHINES);

    const few = random.chance(0.3);
    const how = { few, moves: random.chance(0.4) };

    const goes = {
      ...flagsOf(random, how, true),
      supervisor: random.pick(RUNS_UNDER[runs]),
    } satisfies Flags;

    const own = OWN.flatMap((what) =>
      random.chance(0.15) ? [{ what, do: "own" } as const] : []
    );

    const plain: readonly Step[] = [
      {
        runs,
        do: "machine",
        persist: random.chance(0.3),
        sessions: random.chance(0.4),
      },
      ...own,
      ...Array.from({ length: many }, (_, i) => [
        {
          do: "up",
          flags:
            i > 0 && random.chance(0.3) ? goes : flagsOf(random, how, false),
          trouble: troubleOf(random, few),
        } as const,
        ...between(random),
      ]).flat(),
    ];

    const end = {
      do: "up",
      flags: goes,
      trouble: troubleOf(random, few),
    } satisfies Step;

    const ownApps = OWN_APPS.flatMap((what) =>
      random.chance(0.15) ? [{ what, do: "own" } as const] : []
    );

    const elsewhere = random.chance(0.2)
      ? [{ do: "elsewhere", hub: random.pick(["one", "two"]) } as const]
      : [];

    const flag = random.pick(PASTED_FLAGS);

    const pasted = random.chance(0.4)
      ? [
          {
            flag,
            do: "paste",
            names: some(random, [...PASTED[flag]]).join(",") || "none",
          } as const,
        ]
      : [];

    return [...plain, ...ownApps, ...elsewhere, ...pasted, end];
  },

  broken: async (steps) => {
    const last = steps.findLast((step) => step.do === "up");

    if (last === undefined) {
      return null;
    }

    const machine = steps.findLast((step) => step.do === "machine");

    const world = {
      ...FIRST,
      runs: machine?.runs ?? FIRST.runs,
      persist: machine?.persist ?? FIRST.persist,
      sessions: machine?.sessions ?? FIRST.sessions,
      own: steps.flatMap((step) => (step.do === "own" ? [step.what] : [])),
    } satisfies World;

    const played = new Played(world);
    let code = 0;

    const play = async (step: Step) => {
      const { m } = played;

      switch (step.do) {
        case "up": {
          code += 1;

          const { err } = await played.up(
            step.flags,
            code,
            step.trouble ?? undefined
          );

          if (!err.includes("joined the hub at")) {
            code += 1;
          }

          return await played.misdirects();
        }

        case "elsewhere": {
          await played.elsewhere(step.hub);

          return await played.misdirects();
        }

        case "paste": {
          return await played.paste(step.flag, step.names);
        }

        case "release": {
          played.world = {
            ...played.world,
            releases: played.world.releases + 1,
          };
          played.publish();

          return null;
        }

        case "code": {
          played.world = { ...played.world, codes: played.world.codes + 1 };

          return null;
        }

        case "login": {
          if (played.world.runs === "none") {
            m.userBus = true;
            played.world = { ...played.world, login: true };
          }

          return null;
        }

        case "reboot": {
          await played.reboot();

          return null;
        }

        case "machine":
        case "own": {
          return null;
        }

        default: {
          return step satisfies never;
        }
      }
    };

    try {
      return (
        (await firstBroken(steps, play)) ??
        (await falls(
          played,
          last.flags,
          {
            moved: world.runs === "system" && played.hasUserUnits(),
            returns: steps.some(
              (step) =>
                step.do === "up" && step.flags.moved !== last.flags.moved
            ),
            stopped: steps.some(
              (step) => step.do === "up" && step.trouble !== null
            ),
          },
          code
        ))
      );
    } finally {
      played.end();
    }
  },
};
