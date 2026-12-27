import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import type { Carried } from "@devbox/daemon/answer.ts";
import { dropTrust, heldJoin, isFrom } from "@devbox/daemon/join.ts";
import { readSettings, runDaemon } from "@devbox/daemon/main.ts";
import type { Host } from "@devbox/machine/host.ts";
import {
  KEY_HEADER,
  publicKeyOf,
  ROOT_OPS,
  SIGNATURE_HEADER,
  signRequest,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Option, Schema } from "effect";
import type { FileSystem } from "effect";

import { makeMachine } from "../support/host.ts";
import { readJson } from "../support/json.ts";
import { capture, daemonLayer } from "../support/run.ts";
import { keyFrom } from "./keys.ts";
import { launch } from "./process.ts";
import type { FakeClock, Launched } from "./process.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HUBS = ["https://hub.example.com", "https://other.example.com"] as const;
const PRIVATE = [keyFrom(1), keyFrom(2), keyFrom(3)] as const;
const KEYS = PRIVATE.map(publicKeyOf);
const START = Date.parse("2026-12-02T10:00:00.000Z");
const UNIT = "system:devboxd.service";
const APP = "app.service";
const RUN_ID = "20261202T100000000Z-abcdef";

const SECRETS = [
  "made-up-tunnel-token-0123456789",
  "made-up-install-code-9876",
];

const ASKS = [
  "restart-unit",
  "journal",
  "updates",
  "reboot",
  "update",
  "tunnel",
  "install",
  "log",
] as const satisfies readonly Do[];

type Asks = (typeof ASKS)[number];

const FIELDS: Readonly<Record<Asks, Fields>> = {
  "restart-unit": { unit: APP },
  journal: { unit: APP, lines: "5" },
  updates: {},
  reboot: {},
  update: {},
  tunnel: { token: SECRETS[0], url: "https://t3-edge-7.example.com" },
  install: { name: "edge-8", join: SECRETS[1] },
  log: { run: RUN_ID },
};

/**
 * What the flags of one `devboxd enroll` say, and the code it is given, if any. No keys is
 * `--trust none`, and null is no `--trust` at all, and so for the ops.
 */
interface Flags {
  readonly hub: number;
  readonly keys: readonly number[] | null;
  readonly ops: readonly string[] | null;
  readonly coded: boolean;
}

/** Where a process stops: it waits to be let on, it is killed, or the disk has no more room. */
interface Stop {
  readonly how: "waits" | "killed" | "no space";
  readonly at: number;
}

type Step =
  | {
      readonly do: "enroll";
      readonly flags: Flags;
      readonly stop: Stop | null;
    }
  | { readonly do: "enroll goes on"; readonly on: number }
  | { readonly do: "enroll is killed" }
  | { readonly do: "enroll again" }
  | { readonly do: "leave"; readonly key: number; readonly stop: Stop | null }
  | { readonly do: "leave goes on"; readonly on: number }
  | { readonly do: "ask"; readonly key: number; readonly what: Asks }
  | { readonly do: "log breaks"; readonly with: "a link" | "a file" }
  | { readonly do: "log is mended" }
  | { readonly do: "devboxd restarts" }
  | { readonly do: "devboxd is killed" }
  | { readonly do: "clock moves"; readonly ms: number };

const stopOf = (random: Random, most: number) =>
  random.chance(0.6)
    ? ({
        how: random.pick(["waits", "waits", "killed", "no space"]),
        at: random.int(most),
      } satisfies Stop)
    : null;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  enroll: (random) => ({
    do: "enroll",
    flags: {
      hub: random.int(HUBS.length),
      keys: random.chance(0.15)
        ? []
        : KEYS.flatMap((_, i) => (random.chance(0.6) ? [i] : [])),
      ops: [...ROOT_OPS, WORKSPACE_ENTRY].filter(() => random.chance(0.6)),
      coded: random.chance(0.7),
    },
    stop: stopOf(random, 45),
  }),
  "enroll goes on": (random) => ({
    do: "enroll goes on",
    on: 1 + random.int(30),
  }),
  "enroll is killed": () => ({ do: "enroll is killed" }),
  "enroll again": () => ({ do: "enroll again" }),
  leave: (random) => ({
    do: "leave",
    key: random.int(KEYS.length),
    stop: stopOf(random, 12),
  }),
  "leave goes on": (random) => ({
    do: "leave goes on",
    on: 1 + random.int(10),
  }),
  ask: (random) => ({
    do: "ask",
    key: random.int(KEYS.length),
    what: random.pick(ASKS),
  }),
  "log breaks": (random) => ({
    do: "log breaks",
    with: random.pick(["a link", "a file"]),
  }),
  "log is mended": () => ({ do: "log is mended" }),
  "devboxd restarts": () => ({ do: "devboxd restarts" }),
  "devboxd is killed": () => ({ do: "devboxd is killed" }),
  "clock moves": (random) => ({
    do: "clock moves",
    ms: random.pick([1, 1000, 61_000, 3_600_000, -1000, -61_000, -3_600_000]),
  }),
};

/** The same step, whose enroll leaves out `--trust` or `--ops` now and then. */
const sayingLess = (step: Step, random: Random): Step =>
  step.do === "enroll"
    ? {
        ...step,
        flags: {
          ...step.flags,
          keys: random.chance(0.3) ? null : step.flags.keys,
          ops: random.chance(0.3) ? null : step.flags.ops,
        },
      }
    : step;

const KINDS = [
  "enroll",
  "enroll",
  "enroll",
  "enroll goes on",
  "enroll goes on",
  "enroll is killed",
  "enroll again",
  "enroll again",
  "leave",
  "leave",
  "leave",
  "leave",
  "leave goes on",
  "leave goes on",
  "ask",
  "ask",
  "ask",
  "ask",
  "log breaks",
  "log is mended",
  "devboxd restarts",
  "devboxd is killed",
  "clock moves",
] as const satisfies readonly Step["do"][];

const Body = Schema.Struct({ code: Schema.String });

const LogLine = Schema.fromJsonString(
  Schema.Struct({
    at: Schema.String,
    op: Schema.String,
    key: Schema.String,
    event: Schema.String,
  })
);

const readLine = Schema.decodeUnknownOption(LogLine);

interface Settings {
  readonly hub: string;
  readonly keys: ReadonlySet<string>;
  readonly ops: ReadonlySet<string>;
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && a.isSubsetOf(b);

const same = (a: Settings | null, b: Settings | null) => {
  if (a === null || b === null) {
    return a === b;
  }

  return a.hub === b.hub && sameSet(a.keys, b.keys) && sameSet(a.ops, b.ops);
};

const without = (settings: Settings, key: string) =>
  ({
    ...settings,
    keys: new Set([...settings.keys].filter((each) => each !== key)),
  }) satisfies Settings;

interface Enrolling {
  readonly flags: Flags;
  readonly hub: string;
  /** What `daemon.json` was meant to hold each time that changed while this one ran. */
  readonly over: (Settings | null)[];
  readonly code: string | null;
  readonly began: number;
  readonly process: Launched<number>;
}

interface Leaving {
  readonly key: string;
  readonly began: number;
  readonly process: Launched<Up>;
}

interface Devboxd {
  readonly answer: ReturnType<typeof answerer>;
  readonly loaded: Settings;
  trusted: ReadonlySet<string>;
  readonly token: string | null;
}

const keysNamed = ({ keys }: Flags) => keys?.map((i) => KEYS[i] ?? "") ?? null;

const kept = (named: readonly string[] | null, held: ReadonlySet<string>) =>
  named === null ? held : new Set(named);

const settingsFrom = ({ flags, hub, over }: Enrolling) =>
  over.map((before) => {
    const held = before?.hub === hub ? before : null;

    return {
      hub,
      keys: kept(keysNamed(flags), held?.keys ?? new Set()),
      ops: kept(flags.ops, held?.ops ?? new Set()),
    } satisfies Settings;
  });

const flag = (name: string, said: readonly string[] | null) =>
  said === null ? [] : [name, said.length === 0 ? "none" : said.join(",")];

const RUNS = new Set(["journalctl", "systemd-run"]);

const statusOf = (up: Up | null) =>
  up !== null && "status" in up ? up.status : 0;

const world = () => {
  const m = makeMachine({ uid: 0, systemd: true });
  const { respond } = m;
  const etc = path.join(m.base, "etc", "devbox");
  const state = path.join(m.base, "var", "lib", "devbox");
  const joinFile = path.join(state, "hub-join");
  const log = actionLogFile(m.base);
  const clock: FakeClock = { ms: START };
  const codes = new Map<string, string>();
  const tokens = new Map<string, { hub: string; code: string }>();
  const forwarded: string[] = [];
  const leftAt = new Map<string, number>();
  const goneAt = new Map<string, number>();
  const namedAt = new Map<string, number>();
  let tick = 0;
  let made = 0;
  let meant: Settings | null = null;
  let devboxd: Devboxd | null = null;
  let enrolling: Enrolling | null = null;
  let leaving: Leaving | null = null;
  let last: Enrolling | null = null;
  let finished = true;
  let unsure = false;
  let broken = false;
  let unlogged: string | null = null;

  m.self = [path.join(m.base, "usr", "local", "bin", "devboxd")];
  m.units.set(`system:${APP}`, { active: true, enabled: true });

  m.answer = (url, { body }) => {
    const hub = url.replace(/\/api\/enroll\/take$/u, "");
    const { code } = readJson(Body, body ?? "{}");

    if (codes.get(code) !== hub) {
      return { status: 403, body: "" };
    }

    codes.delete(code);
    made += 1;
    const token = `made-up-join-token-${String(made).padStart(6, "0")}`;
    tokens.set(token, { hub, code });

    return { status: 200, body: JSON.stringify({ name: "edge-7", token }) };
  };

  const lines = () =>
    existsSync(log) && !broken
      ? readFileSync(log, "utf-8").split("\n").slice(0, -1)
      : [];

  const seen = (op: string) => {
    const line = Option.getOrNull(readLine(lines().at(-1)));

    if (line?.event !== "asked" || line.op !== op) {
      unlogged ??= op;
    }
  };

  const services = (code: string | null = null) =>
    daemonLayer(
      m,
      capture().output,
      code === null ? {} : { DEVBOX_JOIN: code }
    );

  const reading = async <A>(
    effect: Effect.Effect<A, never, FileSystem.FileSystem | Host>
  ) => await Effect.runPromise(effect.pipe(Effect.provide(services())));

  const onDisk = async () => {
    const read = await reading(readSettings(etc).pipe(Effect.option));

    return Option.match(read, {
      onNone: () => null,
      onSome: ({ hubUrl, trust, ops, workspaceAllowed }) =>
        ({
          hub: hubUrl,
          keys: new Set(trust),
          ops: new Set([
            ...ops,
            ...(workspaceAllowed ? [WORKSPACE_ENTRY] : []),
          ]),
        }) satisfies Settings,
    });
  };

  const tokenNow = () =>
    existsSync(joinFile) ? readFileSync(joinFile, "utf-8") : null;

  const boot = async () => {
    const settings = m.units.get(UNIT)?.active === true ? await onDisk() : null;

    if (settings === null) {
      devboxd = null;

      return;
    }

    const held = await reading(heldJoin({ etc, state }));

    const workspace: Carried = {
      user: "dev",
      allowed: settings.ops.has(WORKSPACE_ENTRY),
      hubUrl: settings.hub,
      link: {
        status: Effect.die("no report is made here"),
        pushed: Effect.never,
        forward: ({ body }) =>
          Effect.sync(() => {
            forwarded.push(body);

            return {
              kind: "answered",
              status: 202,
              body: JSON.stringify({ asked: true, run: RUN_ID }),
            } as const;
          }),
      },
    };

    devboxd = {
      loaded: settings,
      trusted: settings.keys,
      token: Option.getOrNull(
        Option.filter(held.token, () => isFrom(held, settings.hub))
      ),
      answer: answerer({
        log,
        workspace,
        trust: [...settings.keys],
        ops: ROOT_OPS.filter((op) => settings.ops.has(op)),
        untrust: (key) => dropTrust({ etc, state }, key),
      }),
    };
  };

  const launching = (stop: Stop | null) => ({
    clock,
    machine: m,
    asleep: true,
    failAt: stop?.how === "no space" ? stop.at + 1 : undefined,
    ran: async ([command, verb, unit]: readonly string[]) => {
      if (
        command === "systemctl" &&
        unit === "devboxd.service" &&
        (verb === "start" || verb === "restart")
      ) {
        const why = await leaveEnds();
        unlogged ??= why;
        await boot();
      }
    },
  });

  const wrongSecrets = () => {
    const text = lines().join("\n");

    return [...SECRETS, ...tokens.keys(), ...tokensCodes()].some((secret) =>
      text.includes(secret)
    )
      ? "a secret is in the action log"
      : null;
  };

  const tokensCodes = () => [
    ...codes.keys(),
    ...[...tokens.values()].map(({ code }) => code),
  ];

  const allowed = (key: string) =>
    (namedAt.get(key) ?? 0) > (leftAt.get(key) ?? 0);

  const wrongSettings = async ({
    wrote = enrolling,
    dropped = leaving,
  }: {
    readonly wrote?: Enrolling | null;
    readonly dropped?: Leaving | null;
  } = {}) => {
    const now = await onDisk();

    const could = [
      ...(meant === null ? [] : [meant]),
      ...(wrote === null ? [] : settingsFrom(wrote)),
    ].flatMap((each) => [
      each,
      ...(dropped === null ? [] : [without(each, dropped.key)]),
    ]);

    if (!same(now, meant)) {
      const became = could.find((each) => same(each, now));

      if (became === undefined) {
        return "daemon.json does not say what was asked of it";
      }

      meant = became;
      enrolling?.over.push(became);
    }

    return now !== null && [...now.keys].some((key) => !allowed(key))
      ? "daemon.json trusts a key again that left"
      : null;
  };

  const signed = async (key: number, what: Do, fields: Fields) => {
    const [first] = PRIVATE;

    if (devboxd === null) {
      return null;
    }

    const challenged = await launch(
      launching(null),
      devboxd.answer({ id: "c", ask: "challenge" }),
      services()
    ).end();

    const nonce =
      challenged !== null && "nonce" in challenged ? challenged.nonce : "";

    const { body, headers } = signRequest(
      PRIVATE[key] ?? first,
      new Date(clock.ms),
      nonce,
      what,
      fields
    );

    return {
      body,
      id: "d",
      ask: "do",
      key: headers[KEY_HEADER],
      signature: headers[SIGNATURE_HEADER],
    } as const;
  };

  const watchRuns = (what: Asks) => {
    unlogged = null;

    m.respond = (argv) => {
      const [command = "", verb] = argv;

      if (RUNS.has(command) || (command === "systemctl" && verb !== "show")) {
        seen(what);
      }

      return respond(argv);
    };
  };

  const wrongLog = (before: number) => {
    if (unlogged !== null) {
      return "an op ran before its line was in the log";
    }

    const events = lines()
      .slice(before)
      .map((line) => Option.getOrNull(readLine(line))?.event);

    return events.join(" ") === "asked answered"
      ? wrongSecrets()
      : "the log does not say what was asked and how it went";
  };

  const ask = async (key: number, what: Asks) => {
    const down = await signed(key, what, FIELDS[what]);

    if (down === null || devboxd === null) {
      return null;
    }

    const { trusted, loaded, answer } = devboxd;
    const ran = m.calls.length + forwarded.length;
    const before = lines().length;
    watchRuns(what);
    const up = await launch(launching(null), answer(down), services()).end();
    m.respond = respond;
    const status = statusOf(up);
    const did = m.calls.length + forwarded.length - ran;
    const refused = status === 403 && did === 0;

    if (!trusted.has(KEYS[key] ?? "")) {
      return refused ? null : "devboxd answered a key it does not trust";
    }

    if (what === "log") {
      return did === 1 ? null : "devboxd did not forward a read";
    }

    const op = ROOT_OPS.some((each) => each === what) ? what : WORKSPACE_ENTRY;

    if (!loaded.ops.has(op)) {
      return refused ? null : "devboxd did an op daemon.json does not allow";
    }

    if (broken) {
      return status === 500 && did === 0
        ? null
        : "devboxd ran an op it could not log";
    }

    return wrongLog(before);
  };

  const probe: (from?: number) => Promise<string | null> = async (from = 0) => {
    const key = KEYS[from];

    if (devboxd === null || key === undefined) {
      return null;
    }

    const why = devboxd.trusted.has(key) ? null : await ask(from, "log");

    return why ?? (await probe(from + 1));
  };

  const isLeftBy = (settings: Settings, began: number) =>
    meant?.hub === settings.hub &&
    sameSet(meant.ops, settings.ops) &&
    [...settings.keys].every(
      (key) => meant?.keys.has(key) === true || (goneAt.get(key) ?? 0) >= began
    );

  const wrongEnrolled = (one: Enrolling) => {
    const settings = settingsFrom(one).find((each) =>
      isLeftBy(each, one.began)
    );

    if (meant === null || settings === undefined) {
      return "an enroll that ended well left other settings than it was given";
    }

    const emptied = meant.keys.size === 0 && settings.keys.size > 0;

    if (!emptied && tokens.get(tokenNow() ?? "")?.hub !== meant.hub) {
      return "an enroll that ended well left no token from its hub";
    }

    if (devboxd === null || (!emptied && devboxd.token !== tokenNow())) {
      return "an enroll that ended well left devboxd without its new token";
    }

    return same(meant, { ...devboxd.loaded, keys: devboxd.trusted })
      ? null
      : "an enroll that ended well left devboxd on other settings";
  };

  const enrollEnds = async (one: Enrolling, code: number | null) => {
    if (enrolling === one) {
      enrolling = null;
    }

    finished = code === 0;
    unsure = code === 0 ? false : unsure || one.code !== null;
    const why = await wrongSettings({ wrote: one });

    if (why !== null || code !== 0) {
      return why;
    }

    return wrongEnrolled(one);
  };

  const codeFor = (hub: string) => {
    made += 1;
    const code = `made-up-join-code-${String(made).padStart(6, "0")}`;
    codes.set(code, hub);

    return code;
  };

  const enroll = (flags: Flags, code: string | null, stop: Stop | null) => {
    const hub = HUBS[flags.hub] ?? HUBS[0];
    const keys = keysNamed(flags);
    tick += 1;

    for (const key of keys ?? []) {
      namedAt.set(key, tick);
    }

    const one: Enrolling = {
      flags,
      code,
      began: tick,
      hub,
      over: [meant],
      process: launch(
        launching(stop),
        runDaemon([
          "enroll",
          "--hub",
          hub,
          ...(keys?.length === 0 ? ["--trust", "none"] : []),
          ...(keys?.map((key) => `--trust=${key}`) ?? []),
          ...flag("--ops", flags.ops),
          "--etc",
          etc,
          "--state",
          state,
        ]),
        services(code)
      ),
    };

    enrolling = one;
    last = one;
    finished = false;

    return one;
  };

  const goOn = async (one: Enrolling, on: number) =>
    (await one.process.on(on))
      ? await enrollEnds(one, await one.process.end())
      : await wrongSettings();

  const killEnroll = async () => {
    const one = enrolling;

    if (one === null) {
      return null;
    }

    await one.process.kill();
    enrolling = null;
    unsure ||= one.code !== null;

    return await wrongSettings({ wrote: one });
  };

  const joins = (hub: string, code: string | null) => {
    const held = tokens.get(tokenNow() ?? "");

    if (code === null) {
      return held?.hub === hub && !unsure;
    }

    return codes.has(code) || (held?.code === code && held.hub === hub);
  };

  const enrollWhole = async (flags: Flags, code: string | null) => {
    const free = !broken && leaving === null;
    const could = joins(HUBS[flags.hub] ?? HUBS[0], code);
    const one = enroll(flags, code, null);
    const ended = await one.process.end();
    const why = await enrollEnds(one, ended);

    const failed = free && could && ended !== 0;

    return (
      why ??
      (failed ? "an enroll that nothing stands in the way of failed" : null)
    );
  };

  const again = async () => {
    if (last === null || finished) {
      return null;
    }

    const killed = await killEnroll();
    const left = await leaveEnds();
    mend();

    if (killed !== null || left !== null) {
      return killed ?? left;
    }

    const { flags, code } = last;
    const hub = HUBS[flags.hub] ?? HUBS[0];

    return await enrollWhole(flags, joins(hub, code) ? code : codeFor(hub));
  };

  const leaveEnded = async (one: Leaving, up: Up | null) => {
    leaving = null;
    const status = statusOf(up);

    if (status !== 200) {
      return await wrongSettings({ dropped: one });
    }

    tick += 1;
    leftAt.set(one.key, one.began);
    goneAt.set(one.key, tick);
    const why = await wrongSettings({ dropped: one });

    if (devboxd !== null && meant !== null) {
      devboxd.trusted = without(meant, one.key).keys;
    }

    return why ?? (await probe()) ?? wrongSecrets();
  };

  const leaveEnds = async () => {
    const one = leaving;

    return one === null ? null : await leaveEnded(one, await one.process.end());
  };

  const wrongLeft = (token: string | null, before: Settings | null) => {
    const from = tokens.get(token ?? "")?.hub;

    if (broken) {
      return "devboxd took a leave it could not log";
    }

    if (from !== before?.hub || before?.keys.size === 0) {
      return token === tokenNow()
        ? null
        : "a leave deleted a join token an enroll had just saved";
    }

    if (meant?.keys.size !== 0) {
      return token === tokenNow()
        ? null
        : "a leave deleted the join token while other hubs are trusted";
    }

    return tokenNow() === null
      ? null
      : "the last leave kept its hub's join token";
  };

  const killLeave = async () => {
    const one = leaving;
    await one?.process.kill();
    leaving = null;
    await boot();

    return await wrongSettings({ dropped: one });
  };

  const leaveStops = async ({ process }: Leaving, stop: Stop) => {
    if (stop.how === "no space" || (await process.on(stop.at))) {
      return null;
    }

    return stop.how === "killed" ? killLeave : wrongSettings;
  };

  const leave = async (key: number, stop: Stop | null) => {
    const by = KEYS[key] ?? "";

    if (leaving !== null || devboxd?.trusted.has(by) !== true) {
      return null;
    }

    const down = await signed(key, "leave", {});

    if (down === null) {
      return null;
    }

    const token = tokenNow();
    const before = meant;
    tick += 1;

    const one: Leaving = {
      key: by,
      began: tick,
      process: launch(launching(stop), devboxd.answer(down), services()),
    };

    leaving = one;
    const stopped = stop === null ? null : await leaveStops(one, stop);

    if (stopped !== null) {
      return await stopped();
    }

    const up = await one.process.end();
    const why = await leaveEnded(one, up);

    if (why !== null || statusOf(up) === 200) {
      return why ?? wrongLeft(token, before);
    }

    return stop === null && !broken && enrolling === null
      ? "a leave that nothing stands in the way of failed"
      : null;
  };

  const mend = () => {
    if (broken) {
      rmSync(path.dirname(log), { recursive: true, force: true });
      broken = false;
    }
  };

  const breakLog = (how: "a link" | "a file") => {
    if (enrolling !== null || leaving !== null || broken) {
      return;
    }

    const dir = path.dirname(log);
    const elsewhere = path.join(m.base, "elsewhere");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(path.dirname(dir), { recursive: true });
    mkdirSync(elsewhere, { recursive: true });

    if (how === "a link") {
      symlinkSync(elsewhere, dir);
    } else {
      writeFileSync(dir, "");
    }

    broken = true;
  };

  const enrollFirst = async (flags: Flags, stop: Stop | null) => {
    const code = flags.coded ? codeFor(HUBS[flags.hub] ?? HUBS[0]) : null;

    if (stop === null) {
      return await enrollWhole(flags, code);
    }

    const one = enroll(flags, code, stop);

    if (stop.how === "no space") {
      return await enrollEnds(one, await one.process.end());
    }

    const why = await goOn(one, stop.at);

    return stop.how === "killed" ? (why ?? (await killEnroll())) : why;
  };

  const leaveGoesOn = async (on: number) => {
    if (leaving === null) {
      return null;
    }

    return (await leaving.process.on(on))
      ? await leaveEnds()
      : await wrongSettings();
  };

  const play = async (step: Step) => {
    switch (step.do) {
      case "enroll": {
        return enrolling === null
          ? await enrollFirst(step.flags, step.stop)
          : null;
      }

      case "enroll goes on": {
        return enrolling === null ? null : await goOn(enrolling, step.on);
      }

      case "enroll is killed": {
        return await killEnroll();
      }

      case "enroll again": {
        return await again();
      }

      case "leave": {
        return await leave(step.key, step.stop);
      }

      case "leave goes on": {
        return await leaveGoesOn(step.on);
      }

      case "ask": {
        return await ask(step.key, step.what);
      }

      case "log breaks": {
        breakLog(step.with);

        return null;
      }

      case "log is mended": {
        mend();

        return null;
      }

      case "devboxd restarts": {
        const why = await leaveEnds();
        await boot();

        return why ?? (await wrongSettings()) ?? (await probe());
      }

      case "devboxd is killed": {
        return (await killLeave()) ?? (await probe());
      }

      case "clock moves": {
        clock.ms += step.ms;

        return null;
      }

      default: {
        return step satisfies never;
      }
    }
  };

  return {
    play,
    end: () => {
      rmSync(m.base, { recursive: true, force: true });
    },
  };
};

/**
 * devboxd does the ops daemon.json allows for the keys it trusts, each once its line is in the
 * action log, which holds no token and no code. A key that left is trusted in no daemon.json and by
 * no devboxd until an enroll run after it names it, the other keys stay, an enroll keeps the keys and
 * ops it does not name for the same hub alone, and one that stopped anywhere is finished by the same
 * command.
 */
export const daemon: Search<Step> = {
  steps: (random) => {
    const first: Step = {
      do: "enroll",
      flags: {
        hub: 0,
        keys: random.pick([[0, 1, 2], [0, 1, 2], [0]]),
        ops: [...ROOT_OPS, WORKSPACE_ENTRY],
        coded: true,
      },
      stop: null,
    };

    const rest = Array.from({ length: 3 + random.int(16) }, () =>
      STEPS[random.pick(KINDS)](random)
    );

    return [first, ...rest.map((step) => sayingLess(step, random))];
  },

  broken: async (steps) => {
    const { play, end } = world();

    try {
      return await firstBroken(steps, play);
    } finally {
      end();
    }
  },
};
