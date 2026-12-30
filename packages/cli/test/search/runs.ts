import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { actionsHere } from "@devbox/daemon/actions.ts";
import type { Action, Reply } from "@devbox/daemon/actions.ts";
import { stillTrusted } from "@devbox/daemon/leave.ts";
import { filesOf, runsDir, runsIn, runState } from "@devbox/daemon/runs.ts";
import type { Host } from "@devbox/machine/host.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import { tunnelTokenFile } from "@devbox/machine/tunnel.ts";
import { Effect, Option, Schema } from "effect";
import type { FileSystem } from "effect";

import { cleanReader } from "../../src/clean/reader.ts";
import { runCli } from "../../src/cli.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { recordFile } from "../support/files.ts";
import { makeMachine, SELF } from "../support/host.ts";
import type { FakeMachine } from "../support/host.ts";
import { readJson } from "../support/json.ts";
import { capture, devbox, layerFor } from "../support/run.ts";
import { keyFrom } from "./keys.ts";
import { launch } from "./process.ts";
import type { FakeClock, Launched, Launching } from "./process.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HUB = "https://hub.example.com";
const PUBLIC = "https://t3-edge-7.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";
const JOIN_CODE = "made-up-join-code-0123456789";

const TUNNEL_TOKEN = Buffer.from(
  JSON.stringify({ a: "made-up", t: "made-up", s: "made-up" })
).toString("base64");

const START = Date.parse("2026-12-02T10:00:00.000Z");
const HOUR_MS = 3_600_000;
const KEPT = 20;
const SHOWN = 5;

const KEYS = [publicKeyOf(keyFrom(1)), publicKeyOf(keyFrom(2))] as const;

const ASKS = [
  "update",
  "update",
  "apply",
  "tunnel",
  "untunnel",
  "install",
  "leave",
  "leave",
] as const satisfies readonly Do[];

type Asks = (typeof ASKS)[number];

const FIELDS: Readonly<Record<Asks, Fields>> = {
  update: {},
  apply: { agents: "none", apps: "none", tools: "none" },
  tunnel: { token: TUNNEL_TOKEN, url: PUBLIC },
  untunnel: {},
  install: {
    name: "edge-8",
    user: "dev",
    host: "edge-8.example.com",
    port: "22",
    agents: "none",
    apps: "none",
    tools: "none",
  },
  leave: {},
};

interface Request {
  readonly hub: number;
  readonly what: Asks;
}

/** How a process stops short: killed, cut off by the socket that asked, or by a disk with no room. */
interface Stop {
  readonly how: "killed" | "cut off" | "no space";
  readonly at: number;
}

type Step =
  | ({ readonly do: "ask"; readonly stop: Stop | null } & Request)
  | {
      readonly do: "ask twice";
      readonly first: Request;
      readonly second: Request;
      readonly after: number;
    }
  | {
      readonly do: "run works";
      readonly stop: Stop | null;
    }
  | {
      readonly do: "run ends";
      readonly code: number;
      /** How far a report that reads the runs is when the run ends. */
      readonly read: number;
    }
  | { readonly do: "run is killed" }
  | { readonly do: "spoke restarts" }
  | { readonly do: "machine reboots" }
  | { readonly do: "clock moves"; readonly ms: number }
  | { readonly do: "runs before"; readonly count: number }
  | { readonly do: "record is spoiled" }
  | { readonly do: "update by hand"; readonly on: number }
  | { readonly do: "goes on by hand"; readonly on: number }
  | {
      readonly do: "leave by hand";
      readonly hub: number;
      readonly stop: Stop | null;
    }
  | {
      readonly do: "up by hand";
      readonly hub: number;
      readonly stop: Stop | null;
    };

const requestOf = (random: Random) =>
  ({ hub: random.int(2), what: random.pick(ASKS) }) satisfies Request;

const ON_HAND = 3;
const MOST_WRITES = 6;

const stopOf = (random: Random, most: number, chance: number) => {
  if (!random.chance(chance)) {
    return null;
  }

  const how = random.pick(["killed", "cut off", "no space"] as const);

  return {
    how,
    at: random.int(how === "no space" ? MOST_WRITES : most),
  } satisfies Stop;
};

const STEPS: Readonly<
  Record<Step["do"] | "leave is cut off", (random: Random) => Step>
> = {
  ask: (random) => ({
    do: "ask",
    ...requestOf(random),
    stop: stopOf(random, 18, 0.4),
  }),
  "leave is cut off": (random) => ({
    do: "ask",
    hub: 0,
    what: "leave",
    stop: { how: "cut off", at: random.int(12) },
  }),
  "ask twice": (random) => ({
    do: "ask twice",
    first: requestOf(random),
    second: requestOf(random),
    after: random.int(16),
  }),
  "run works": (random) => ({
    do: "run works",
    stop: stopOf(random, 110, 0.4),
  }),
  "run ends": (random) => ({
    do: "run ends",
    code: random.pick([0, 0, 1, 137]),
    read: random.int(8),
  }),
  "run is killed": () => ({ do: "run is killed" }),
  "spoke restarts": () => ({ do: "spoke restarts" }),
  "machine reboots": () => ({ do: "machine reboots" }),
  "clock moves": (random) => ({
    do: "clock moves",
    ms: random.pick([1, 1000, HOUR_MS, -1000, -HOUR_MS, -30 * HOUR_MS]),
  }),
  "runs before": (random) => ({
    do: "runs before",
    count: random.pick([4, 19, 20, 24]),
  }),
  "record is spoiled": () => ({ do: "record is spoiled" }),
  "update by hand": (random) => ({
    do: "update by hand",
    on: 1 + random.int(ON_HAND),
  }),
  "goes on by hand": (random) => ({
    do: "goes on by hand",
    on: 1 + random.int(ON_HAND),
  }),
  "leave by hand": (random) => ({
    do: "leave by hand",
    hub: random.int(2),
    stop: stopOf(random, 90, 0.4),
  }),
  "up by hand": (random) => ({
    do: "up by hand",
    hub: random.int(2),
    stop: stopOf(random, 100, 0.3),
  }),
};

const KINDS = [
  "ask",
  "ask",
  "ask",
  "ask",
  "ask",
  "ask",
  "leave is cut off",
  "ask twice",
  "ask twice",
  "run works",
  "run works",
  "run works",
  "run ends",
  "run ends",
  "run ends",
  "run is killed",
  "spoke restarts",
  "spoke restarts",
  "machine reboots",
  "clock moves",
  "clock moves",
  "runs before",
  "record is spoiled",
  "update by hand",
  "goes on by hand",
  "leave by hand",
  "up by hand",
] as const satisfies readonly (keyof typeof STEPS)[];

const Record = Schema.Struct({
  data: Schema.String,
  port: Schema.Number,
  up: Schema.Array(Schema.String),
  url: Schema.optional(Schema.String),
});

const Recorded = Schema.fromJsonString(Record);

interface Flags {
  readonly trust: readonly string[];
  readonly hubUrl: boolean;
}

const flagsIn = (up: readonly string[]) =>
  ({
    trust: up.flatMap((arg) =>
      arg.startsWith("--trust=") ? [arg.slice("--trust=".length)] : []
    ),
    hubUrl: up.includes("--hub-url"),
  }) satisfies Flags;

const restOf = (up: readonly string[]) =>
  up
    .filter(
      (arg, i) =>
        !arg.startsWith("--trust=") &&
        !["--hub-url", "--public-url"].includes(up[i - 1] ?? "") &&
        !["--spoke", "--hub-url", "--tunnel", "--public-url"].includes(arg)
    )
    .join(" ");

const homeEnv = (m: FakeMachine) => ({ HOME: m.home, PATH: "/usr/bin:/bin" });

const readOr = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : "";

const settledBy = (m: FakeMachine) =>
  [recordFile(m), joinFile(m), tunnelTokenFile(m.home)].map(readOr).join("\n");

const joinFile = (m: FakeMachine) =>
  path.join(m.home, ".config", "devbox", "hub-join");

const unitFile = (m: FakeMachine) =>
  path.join(m.home, ".config", "systemd", "user", "devbox-spoke.service");

const SPOKE = "user:devbox-spoke.service";

const saveToken = (m: FakeMachine) => {
  mkdirSync(path.dirname(joinFile(m)), { recursive: true });
  writeFileSync(joinFile(m), JOIN_TOKEN);
};

const FIRST_UP = [
  "up",
  "--name",
  "edge-7",
  "--no-setup",
  "--agents",
  "none",
  "--apps",
  "none",
  "--tools",
  "none",
  "--spoke",
  ...KEYS.map((key) => `--trust=${key}`),
  "--hub-url",
  HUB,
];

interface SetUp {
  readonly files: readonly (readonly [string, string])[];
  readonly base: string;
  readonly units: FakeMachine["units"];
  readonly git: FakeMachine["git"];
}

const setUpOnce = async () => {
  const m = makeMachine({ userBus: true });
  saveToken(m);
  const ran = await devbox(homeEnv(m), FIRST_UP, { machine: m });

  if (ran.code !== 0) {
    throw new Error(`devbox up failed: ${ran.err}`);
  }

  const files = readdirSync(m.base, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);

      return [
        path.relative(m.base, file),
        readFileSync(file, "utf-8"),
      ] as const;
    });

  rmSync(m.base, { recursive: true, force: true });

  return { files, base: m.base, units: m.units, git: m.git } satisfies SetUp;
};

let setUp: Promise<SetUp> | undefined;

const machineSetUp = async () => {
  setUp ??= setUpOnce();
  const { files, base, units, git } = await setUp;

  const m = makeMachine({
    userBus: true,
    linger: true,
    units: structuredClone(units),
    git: structuredClone(git),
  });

  for (const [file, text] of files) {
    mkdirSync(path.dirname(path.join(m.base, file)), { recursive: true });
    writeFileSync(path.join(m.base, file), text.replaceAll(base, m.base));
  }

  return m;
};

interface Spoke {
  readonly actions: ReadonlyMap<string, Action>;
  readonly said: () => string;
  trusted: readonly string[];
}

interface Known {
  readonly id: string;
  readonly what: string;
  code: number | null;
  live: boolean;
  spoiled: boolean;
}

const isWrapper = (argv: readonly string[]) => argv[3] === "devbox-run";

const installed = (argv: readonly string[]) =>
  argv[1] === "install" && argv.includes("--frozen-lockfile")
    ? Effect.succeed(0)
    : undefined;

const idIn = (exit: string) => path.basename(exit).replace(/\.exit$/u, "");

const isId = (name: string) => /^\d{8}T\d{9}Z-[0-9a-f]{6}\.json$/u.test(name);

const beganAt = (id: string) => {
  const [day = "", time = ""] = id.split(/[TZ]/u);

  return (
    Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`) +
    Number(time.slice(0, 2)) * HOUR_MS +
    Number(time.slice(2, 4)) * 60_000 +
    Number(time.slice(4))
  );
};

const byNewest = (a: { readonly id: string }, b: { readonly id: string }) =>
  a.id < b.id ? 1 : -1;

const runIn = (reply: Reply) => ("run" in reply.body ? reply.body.run : null);

const world = async () => {
  const m = await machineSetUp();
  const clock: FakeClock = { ms: START };
  const dir = runsDir(m.home);
  const known = new Map<string, Known>();
  const hubs = KEYS.map(() => ({ recorded: true, answered: true }));
  let hubUrl = true;
  let spoke: Spoke | null = null;
  let hand: Launched<number> | null = null;
  let past = 0;

  const machineName = restOf(
    readJson(Record, readFileSync(recordFile(m), "utf-8")).up
  );

  const reading = async <A>(
    effect: Effect.Effect<A, never, FileSystem.FileSystem | Host>
  ) =>
    await Effect.runPromise(
      effect.pipe(
        Effect.provide(layerFor(homeEnv(m), capture().output, { machine: m }))
      )
    );

  const trustedInUnit = () =>
    existsSync(unitFile(m))
      ? [
          ...readFileSync(unitFile(m), "utf-8").matchAll(
            /--trust=(?<key>[\w-]+)/gu
          ),
        ].map((found) => found.groups?.key ?? "")
      : [];

  const trustAtStart = async () =>
    await reading(stillTrusted(m.home, trustedInUnit()));

  const boot = async () => {
    const unit = m.units.get(SPOKE);

    if (
      unit?.active !== true ||
      !existsSync(unitFile(m)) ||
      !readFileSync(unitFile(m), "utf-8").includes("ExecStart=")
    ) {
      spoke = null;

      return;
    }

    const said = capture();

    const next: Spoke = {
      actions: new Map(),
      trusted: await trustAtStart(),
      said: () => said.err.join(""),
    };

    spoke = {
      ...next,
      actions: await Effect.runPromise(
        actionsHere({
          cleanReader,
          skillsReader: newSkillsReader(),
          home: m.home,
          who: "spoke",
          untrust: (key) => {
            if (spoke !== null) {
              spoke.trusted = spoke.trusted.filter((k) => k !== key);
            }
          },
        }).pipe(
          Effect.scoped,
          Effect.provide(layerFor(homeEnv(m), said.output, { machine: m }))
        )
      ),
    };
  };

  const services = () => layerFor(homeEnv(m), capture().output, { machine: m });

  const launching = (stop: Stop | null) => ({
    clock,
    machine: m,
    failAt: stop?.how === "no space" ? stop.at + 1 : undefined,
    ran: async (argv: readonly string[]) => {
      const said = argv.join(" ");

      if (
        said.startsWith("systemctl --user") &&
        said.includes("devbox-spoke.service") &&
        (argv[2] === "restart" || argv[2] === "disable")
      ) {
        await boot();
      }
    },
  });

  const started = (args: readonly string[], stop: Stop | null) => {
    const options: Launching = {
      ...launching(stop),
      run: (argv) =>
        argv.slice(0, SELF.length).join(" ") === SELF.join(" ")
          ? Effect.promise(async () => {
              const inner = started(argv.slice(SELF.length), null);

              return (await inner.end()) ?? 1;
            })
          : installed(argv),
    };

    return launch(options, runCli(args), services());
  };

  const command = async (args: readonly string[], stop: Stop | null) => {
    const running = started(args, stop);

    if (
      stop !== null &&
      stop.how !== "no space" &&
      !(await running.on(stop.at))
    ) {
      await running.kill();

      return 137;
    }

    return (await running.end()) ?? 1;
  };

  const live = () => m.processes.filter(({ argv }) => isWrapper(argv));

  const recordedNow = () =>
    Option.map(
      Schema.decodeUnknownOption(Recorded)(readOr(recordFile(m))),
      ({ up, url }) => ({
        rest: restOf(up),
        flags: flagsIn(up),
        published:
          url !== undefined ||
          ["--tunnel", "--public-url"].some((flag) => up.includes(flag)),
      })
    );

  const settle = () => {
    const flags = Option.getOrNull(recordedNow())?.flags;

    if (flags === undefined) {
      return;
    }

    for (const [i, hub] of hubs.entries()) {
      hub.recorded = flags.trust.includes(KEYS[i] ?? "");
    }

    ({ hubUrl } = flags);
  };

  const learn = (what: string) => {
    for (const { argv } of live()) {
      const id = idIn(argv[4] ?? "");

      if (!known.has(id)) {
        known.set(id, { id, what, code: null, live: true, spoiled: false });
        writeFileSync(filesOf(dir, id).log, "");
        m.cgroups.set(SPOKE, [
          ...(m.cgroups.get(SPOKE) ?? []),
          ...live().map(({ pid }) => pid),
        ]);
      }
    }

    for (const name of existsSync(dir) ? readdirSync(dir) : []) {
      const id = name.replace(/\.json$/u, "");

      if (isId(name) && !known.has(id)) {
        known.set(id, { id, what, code: null, live: false, spoiled: false });
        writeFileSync(filesOf(dir, id).log, "");
      }
    }
  };

  const wrongFiles = (pruned: boolean) => {
    const files = new Set(existsSync(dir) ? readdirSync(dir) : []);

    for (const [rank, run] of [...known.values()]
      .toSorted(byNewest)
      .entries()) {
      const kept = files.has(`${run.id}.json`) && files.has(`${run.id}.log`);

      if (run.live && !kept) {
        return "a run that is going lost its files";
      }

      if (rank < KEPT && !kept) {
        return "one of the newest 20 runs lost its files";
      }

      if (rank >= KEPT && !run.live && pruned && kept) {
        return "a run older than the newest 20 kept its files";
      }

      if (rank >= KEPT && !kept) {
        known.delete(run.id);
      }
    }

    return null;
  };

  const wrongRun = async (run: Known) => {
    if (run.spoiled || !existsSync(filesOf(dir, run.id).record)) {
      return null;
    }

    const state = Option.getOrNull(await reading(runState(dir, run.id)));
    const ended = run.code === 0 ? "ok" : "failed";

    if (state?.status !== (run.live ? "running" : ended)) {
      const how = run.live ? "is going" : `ended with ${run.code}`;

      return `a run that ${how} reads as ${state?.status}`;
    }

    return state.code === run.code &&
      (state.endedAt === null) === (run.code === null)
      ? null
      : "a run does not say how it ended";
  };

  const wrongState = async () => {
    const whys = await Promise.all(
      [...known.values()].toSorted(byNewest).slice(0, KEPT).map(wrongRun)
    );

    const why = whys.find((each) => each !== null);

    if (why !== undefined) {
      return why;
    }

    const shown = await reading(runsIn(dir));

    const meant = [...known.values()]
      .toSorted(byNewest)
      .slice(0, SHOWN)
      .filter(({ spoiled }) => !spoiled);

    return shown.map(({ id }) => id).join(" ") ===
      meant.map(({ id }) => id).join(" ")
      ? null
      : "the report does not list the newest runs";
  };

  const wrongRecord = () => {
    const recorded = Option.getOrNull(recordedNow());

    if (recorded === null) {
      return "machine.json is not whole";
    }

    if (recorded.rest !== machineName) {
      return "machine.json lost a flag that no hub names";
    }

    if (recorded.published) {
      return "machine.json gives a machine without T3 Code a public address";
    }

    const meant: Flags = {
      hubUrl,
      trust: KEYS.filter((_, i) => hubs[i]?.recorded === true),
    };

    if (isDeepStrictEqual(recorded.flags, meant)) {
      return null;
    }

    return recorded.flags.trust.some((key) => !meant.trust.includes(key))
      ? "machine.json trusts a hub this machine left"
      : "machine.json lost what was recorded";
  };

  const wrongTrust = async () => {
    const next = await trustAtStart();

    for (const [i, hub] of hubs.entries()) {
      const key = KEYS[i] ?? "";

      if (!hub.answered && spoke?.trusted.includes(key) === true) {
        return "a spoke answers a hub this machine left";
      }

      if (!hub.recorded && next.includes(key)) {
        return "a spoke that starts again trusts a hub this machine left";
      }

      if (
        hub.recorded &&
        trustedInUnit().includes(key) &&
        !next.includes(key)
      ) {
        return "a spoke that starts again no longer trusts a hub this machine kept";
      }
    }

    return null;
  };

  const wrongSecrets = () => {
    if (hubUrl && !existsSync(joinFile(m))) {
      return "the join token of a hub this machine reports to is gone";
    }

    const told = [
      spoke?.said() ?? "",
      ...(existsSync(dir) ? readdirSync(dir) : []).flatMap((name) =>
        name.endsWith(".json")
          ? [readFileSync(path.join(dir, name), "utf-8")]
          : []
      ),
    ].join("\n");

    return told.includes(JOIN_CODE) || told.includes(TUNNEL_TOKEN)
      ? "a secret is in a run's record or in what the spoke says"
      : null;
  };

  const wrong = async (pruned = false) => {
    if (live().length > 1) {
      return "two runs go at once";
    }

    const why = wrongFiles(pruned) ?? (await wrongState()) ?? wrongRecord();

    return why ?? wrongSecrets() ?? (await wrongTrust());
  };

  const asking = ({ hub, what }: Request, stop: Stop | null) => {
    const key = KEYS[hub] ?? "";
    const action = spoke?.actions.get(what);

    if (action === undefined || spoke?.trusted.includes(key) !== true) {
      return null;
    }

    clock.ms += 1;

    return launch(
      launching(stop),
      action({
        key,
        fields:
          what === "install" && hub === 0
            ? { ...FIELDS[what], join: JOIN_CODE }
            : FIELDS[what],
        hasMore: false,
        via: hub === 0 ? "socket" : "http",
        hubUrl: Option.some(HUB),
      }),
      services()
    );
  };

  const leftHub = (hub: number) => {
    const left = hubs[hub];

    if (left !== undefined) {
      left.recorded = false;
      left.answered = false;
      hubUrl &&= hub !== 0;
    }
  };

  const wrongReply = (
    { hub, what }: Request,
    reply: Reply | null,
    wasBusy: boolean,
    before: string
  ) => {
    if (reply === null) {
      return `${what} threw`;
    }

    if (wasBusy && reply.status !== 409) {
      return `took ${what} while a run went`;
    }

    const took = reply.status === 200 || reply.status === 202;

    if (!wasBusy && !took) {
      return `refused ${what} with ${reply.status} while no run went`;
    }

    if (what === "leave" && took) {
      leftHub(hub);

      if (hub === 0 && existsSync(joinFile(m))) {
        return "a leave kept the hub's join token";
      }
    }

    if (wasBusy && settledBy(m) !== before) {
      return `${what} got 409 and changed what this machine holds`;
    }

    if (took && what !== "leave" && runIn(reply) === null) {
      return `${what} named no run`;
    }

    return null;
  };

  const scripts = () =>
    existsSync(dir)
      ? readdirSync(dir).filter((name) => name.includes(".log.in")).length
      : 0;

  const noteLeft = ({ hub, what }: Request) => {
    const flags = Option.getOrNull(recordedNow())?.flags;

    if (
      what === "leave" &&
      hubs[hub]?.recorded === true &&
      flags?.trust.includes(KEYS[hub] ?? "") === false
    ) {
      leftHub(hub);
    }
  };

  const askWhole = async (
    request: Request,
    running: Launched<Reply>,
    roomy: boolean
  ) => {
    const wasBusy = live().length > 0;
    const before = settledBy(m);
    const scriptsBefore = scripts();
    const reply = await running.end();
    learn(request.what);

    if (!roomy && (reply === null || reply.status >= 300)) {
      noteLeft(request);

      return await wrong();
    }

    const why = wrongReply(request, reply, wasBusy, before);

    return roomy && scripts() > scriptsBefore
      ? "an install left its script on the disk"
      : (why ?? (await wrong(roomy && reply?.status === 202)));
  };

  const ask = async (request: Request, stop: Stop | null) => {
    const running = asking(request, stop);

    if (running === null) {
      return null;
    }

    if (stop === null || stop.how === "no space") {
      return await askWhole(request, running, stop === null);
    }

    const ended = await running.on(stop.at);

    if (stop.how === "cut off" && request.hub === 0) {
      await running.interrupt();
    } else if (ended) {
      await running.end();
    } else {
      await running.kill();
      spoke = null;
    }

    learn(request.what);
    noteLeft(request);

    if (spoke === null) {
      await boot();
    }

    return await wrong();
  };

  const askTwice = async ({
    first,
    second,
    after,
  }: Extract<Step, { readonly do: "ask twice" }>) => {
    const wasBusy = live().length > 0;
    const a = asking(first, null);

    if (a === null) {
      return null;
    }

    await a.on(after);
    const b = asking(second, null);
    const other = b === null ? null : await b.end();
    const one = await a.end();
    learn(first.what);

    for (const [request, reply] of [
      [first, one],
      [second, other],
    ] as const) {
      if (request.what === "leave" && reply !== null && reply.status < 300) {
        leftHub(request.hub);
      }
    }

    const replies = [one, other].filter((reply) => reply !== null);
    const taken = replies.filter(({ status }) => status === 202).length;

    if (!wasBusy && replies.every(({ status }) => status === 409)) {
      return "refused two requests that came together while no run went";
    }

    if (taken > (wasBusy ? 0 : 1)) {
      return wasBusy
        ? "took a request while a run went"
        : "took two requests that came together";
    }

    return await wrong();
  };

  const finish = (code: number | null) => {
    const [run] = live();
    const at = known.get(idIn(run?.argv[4] ?? ""));

    if (run === undefined || at === undefined) {
      return;
    }

    m.processes = m.processes.filter(({ pid }) => pid !== run.pid);
    at.live = false;
    at.code = code;

    if (code !== null) {
      writeFileSync(
        filesOf(dir, at.id).exit,
        `${JSON.stringify({ code, endedAt: "2026-12-02T10:20:00Z" })}\n`
      );
    }
  };

  const endsWhileRead = async (code: number, read: number) => {
    const id = idIn(live()[0]?.argv[4] ?? "");
    const report = launch(launching(null), runsIn(dir), services());
    await report.on(read);
    finish(code);
    const listed = await report.end();
    const told = listed?.find((run) => run.id === id);

    return told?.status === "failed" && code === 0
      ? "a report calls a run that ended with 0 failed"
      : await wrong();
  };

  const reboot = async () => {
    finish(null);
    await hand?.kill();
    m.processes = [];
    hand = null;

    for (const [key, unit] of m.units) {
      m.units.set(key, { ...unit, active: unit.enabled });
    }

    await boot();
  };

  const works = async (stop: Stop | null) => {
    const [run] = live();
    const argv = m.detached.find(({ pid }) => pid === run?.pid)?.argv ?? [];

    if (run === undefined) {
      return null;
    }

    if (argv[0] === "ssh") {
      finish(0);

      return await wrong();
    }

    const args = argv.slice(SELF.length);
    const code = await command(args, stop);

    if (!live().some(({ pid }) => pid === run.pid)) {
      return "a restart of the spoke ended the run it started";
    }

    if (code !== 0 && stop === null) {
      return `${known.get(idIn(run.argv[4] ?? ""))?.what} failed with nothing in its way`;
    }

    finish(code);
    const why = await wrong();
    settle();

    return why ?? (code === 0 ? wrongUnit() : null);
  };

  const wrongUnit = () => {
    const meant = KEYS.filter((_, i) => hubs[i]?.recorded === true);

    if (meant.length === 0 && existsSync(unitFile(m))) {
      return "devbox up ended well and keeps a spoke no hub is left for";
    }

    return trustedInUnit().join(" ") === meant.join(" ")
      ? null
      : "devbox up ended well and the spoke's unit trusts other keys";
  };

  const leaveByHand = async (hub: number, stop: Stop | null) => {
    const wasBusy = live().length > 0;
    const before = settledBy(m);

    const code = await command(
      [
        "leave",
        `--trust=${KEYS[hub]}`,
        ...(hub === 0 ? ["--hub-url", HUB] : []),
      ],
      stop
    );

    if (wasBusy) {
      return code === 0 || settledBy(m) !== before
        ? "devbox leave left a hub while a run went"
        : await wrong();
    }

    if (code !== 0 && stop === null) {
      return "a devbox leave that nothing stands in the way of failed";
    }

    const flags = Option.getOrNull(recordedNow())?.flags;
    const at = hubs[hub];

    if (at !== undefined && flags?.trust.includes(KEYS[hub] ?? "") === false) {
      at.recorded = false;
      hubUrl &&= hub !== 0 || flags.hubUrl;
    }

    if (code !== 0) {
      return await wrong();
    }

    leftHub(hub);

    if (hub === 0 && existsSync(joinFile(m))) {
      return "devbox leave kept the hub's join token";
    }

    return trustedInUnit().includes(KEYS[hub] ?? "")
      ? "devbox leave ended well and the spoke's unit trusts the hub"
      : await wrong();
  };

  const upByHand = async (hub: number, stop: Stop | null) => {
    const recorded = Option.getOrNull(recordedNow());

    if (recorded === null || live().length > 0) {
      return null;
    }

    if (hub === 0) {
      saveToken(m);
    }

    const { flags } = recorded;
    const key = KEYS[hub] ?? "";

    const trust = KEYS.filter(
      (each) => each === key || flags.trust.includes(each)
    );

    const code = await command(
      [
        "up",
        ...machineName.split(" "),
        "--spoke",
        ...trust.map((each) => `--trust=${each}`),
        ...(hub === 0 || flags.hubUrl ? ["--hub-url", HUB] : []),
      ],
      stop
    );

    settle();
    const at = hubs[hub];

    if (at !== undefined && at.recorded) {
      at.answered = true;
    }

    return (await wrong()) ?? (code === 0 ? wrongUnit() : null);
  };

  const goOnByHand = async (on: number) => {
    if (hand !== null && (await hand.on(on))) {
      hand = null;
    }

    return await wrong();
  };

  const runsBefore = (count: number) => {
    mkdirSync(dir, { recursive: true });

    const oldest = Math.min(
      clock.ms,
      ...[...known.values()].map(({ id }) => beganAt(id))
    );

    for (let i = 1; i <= count; i += 1) {
      past += 1;
      const startedAt = new Date(oldest - i * 1000).toISOString();
      const id = `${startedAt.replaceAll(/[-:.]/gu, "")}-${String(past).padStart(6, "0")}`;
      const at = filesOf(dir, id);
      writeFileSync(at.record, JSON.stringify({ startedAt, what: "update" }));
      writeFileSync(at.log, "");
      writeFileSync(
        at.exit,
        JSON.stringify({ code: 0, endedAt: "2026-12-02T09:00:00Z" })
      );
      known.set(id, {
        id,
        what: "update",
        code: 0,
        live: false,
        spoiled: false,
      });
    }

    return null;
  };

  const play = async (step: Step) => {
    switch (step.do) {
      case "ask": {
        return await ask(step, step.stop);
      }

      case "ask twice": {
        return await askTwice(step);
      }

      case "run works": {
        return await works(step.stop);
      }

      case "run ends": {
        return await endsWhileRead(step.code, step.read);
      }

      case "run is killed": {
        finish(null);

        return await wrong();
      }

      case "spoke restarts": {
        await boot();

        return await wrong();
      }

      case "machine reboots": {
        await reboot();

        return await wrong();
      }

      case "clock moves": {
        clock.ms += step.ms;

        return null;
      }

      case "runs before": {
        return runsBefore(step.count);
      }

      case "record is spoiled": {
        const [run] = live();
        const at = known.get(idIn(run?.argv[4] ?? ""));

        if (at !== undefined) {
          at.spoiled = true;
          writeFileSync(filesOf(dir, at.id).record, "{");
        }

        return null;
      }

      case "update by hand": {
        hand ??= started(["update"], null);

        return await goOnByHand(step.on);
      }

      case "goes on by hand": {
        return await goOnByHand(step.on);
      }

      case "leave by hand": {
        return await leaveByHand(step.hub, step.stop);
      }

      case "up by hand": {
        return await upByHand(step.hub, step.stop);
      }

      default: {
        return step satisfies never;
      }
    }
  };

  await boot();

  return {
    play,
    end: () => {
      rmSync(m.base, { recursive: true, force: true });
    },
  };
};

/**
 * One run a hub asked for goes at a time, whatever restarts, dies, or is asked together, and every
 * other request finds the machine free. A run that is going keeps its files, and so do the newest
 * 20. A run says how it ended, and one that died saying nothing failed. machine.json always holds
 * every flag whole, and a hub the machine left is in none of them and trusted by no spoke. The
 * machine has no T3 Code, so a tunnel it is asked for is not recorded, nor is a public address.
 */
export const runs: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 3 + random.int(18) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),

  broken: async (steps) => {
    const { play, end } = await world();

    try {
      return await firstBroken(steps, play);
    } finally {
      end();
    }
  },
};
