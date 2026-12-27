import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { heldJoin, isFrom } from "@devbox/daemon/join.ts";
import { readSettings, runDaemon } from "@devbox/daemon/main.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { DAEMON_UNIT } from "@devbox/machine/unit-names.ts";
import { Effect, Option, Schema } from "effect";

import { makeMachine } from "../support/host.ts";
import { readJson } from "../support/json.ts";
import { writeRoot } from "../support/proc.ts";
import { capture, daemonLayer } from "../support/run.ts";
import { keyFrom } from "./keys.ts";
import { launch } from "./process.ts";
import type { FakeClock } from "./process.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HUBS = ["https://hub.example.com", "https://other.example.com"] as const;
const KEYS = [1, 2].map((each) => publicKeyOf(keyFrom(each)));
const START = Date.parse("2026-12-02T10:00:00.000Z");
const UNIT = `system:${DAEMON_UNIT}`;

const ANSWERS = ["in time", "too late", "never", "code ran out"] as const;

type Answers = (typeof ANSWERS)[number];

interface Stop {
  readonly how: "killed" | "no space";
  readonly at: number;
}

interface Enroll {
  readonly hub: number;
  readonly code: "new" | "last" | "none";
  readonly answers: Answers;
  readonly trust: readonly number[] | null;
  readonly ops: string | null;
}

const FILES = ["daemon.json", "hub-join", "hub-join-traded"] as const;

type Step =
  | {
      readonly do: "enroll";
      readonly asks: Enroll;
      readonly stop: Stop | null;
    }
  | {
      readonly do: "uninstall" | "disconnect";
      readonly stop: Stop | null;
    }
  | { readonly do: "enable" | "power cut" }
  | {
      readonly do: "damage";
      readonly file: (typeof FILES)[number];
      readonly how: "half" | "empty" | "gone";
    }
  | { readonly do: "older devboxd"; readonly hub: number };

const stopOf = (random: Random, most: number) =>
  random.chance(0.5)
    ? ({
        how: random.pick(["killed", "killed", "no space"]),
        at: random.int(most),
      } satisfies Stop)
    : null;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  enroll: (random) => ({
    do: "enroll",
    asks: {
      hub: random.chance(0.75) ? 0 : 1,
      code: random.pick(["new", "new", "last", "last", "none"]),
      answers: random.pick(["in time", "in time", "in time", ...ANSWERS]),
      trust: random.pick([null, null, [], [0], [0], [1], [0, 1]]),
      ops: random.pick([null, null, "none", "reboot", "journal,updates"]),
    },
    stop: stopOf(random, 45),
  }),
  uninstall: (random) => ({ do: "uninstall", stop: stopOf(random, 25) }),
  disconnect: (random) => ({ do: "disconnect", stop: stopOf(random, 4) }),
  enable: () => ({ do: "enable" }),
  "power cut": () => ({ do: "power cut" }),
  damage: (random) => ({
    do: "damage",
    file: random.pick(FILES),
    how: random.pick(["half", "empty", "gone"]),
  }),
  "older devboxd": (random) => ({
    do: "older devboxd",
    hub: random.int(HUBS.length),
  }),
};

const KINDS = [
  "enroll",
  "enroll",
  "enroll",
  "enroll",
  "enroll",
  "uninstall",
  "uninstall",
  "disconnect",
  "enable",
  "power cut",
  "damage",
  "older devboxd",
] as const satisfies readonly Step["do"][];

const Body = Schema.Struct({
  code: Schema.String,
  replaces: Schema.optional(Schema.String),
});

interface Allows {
  readonly trust: readonly string[];
  readonly ops: readonly string[];
}

const allowsAfter = ({ ops, trust }: Enroll, before: Allows) => {
  const named = trust?.map((key) => KEYS[key] ?? "");

  const stays =
    named === undefined || before.trust.some((key) => named.includes(key));

  const held = stays ? before.ops : [];

  return {
    trust: named ?? before.trust,
    ops: ops === null ? held : ops.split(",").filter((op) => op !== "none"),
  } satisfies Allows;
};

const trustFlags = (trust: Enroll["trust"]) =>
  trust?.length === 0
    ? ["--trust=none"]
    : (trust ?? []).map((key) => `--trust=${KEYS[key]}`);

const inOrder = ({ ops, trust }: Allows) =>
  [trust, ops].map((names) => names.toSorted().join(",")).join(" ");

const textOf = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : null;

const world = () => {
  const m = makeMachine({ uid: 0, systemd: true });
  const etc = path.join(m.base, "etc", "devbox");
  const state = path.join(m.base, "var", "lib", "devbox");
  const binary = path.join(m.base, "usr", "local", "bin", "devboxd");
  const unit = path.join(m.etc, "systemd", "system", DAEMON_UNIT);
  const settings = path.join(etc, "daemon.json");
  const joinFile = path.join(state, "hub-join");
  const places = ["--etc", etc, "--state", state];
  const clock: FakeClock = { ms: START };
  const codes = new Map<string, string>();
  const live = new Map<string, string>();
  const secrets: string[] = [];
  const said: string[] = [];
  let made = 0;
  let answers: Answers = "in time";
  let last: { readonly hub: string; readonly code: string } | null = null;
  let runs: string | null = null;
  let whyRan: string | null = null;
  let turnedAway = false;

  m.self = [binary];

  const secret = (of: "code" | "token") => {
    made += 1;
    const text = `made-up-join-${of}-${String(made).padStart(6, "0")}`;
    secrets.push(text);

    return text;
  };

  const install = () => {
    writeRoot(m, "usr/local/bin/devboxd", "a made-up compiled devboxd\n");
  };

  install();

  const take = (hub: string, code: string, replaces = "") => {
    const isGood = answers !== "code ran out" && codes.get(code) === hub;
    codes.delete(code);

    if (!isGood) {
      return { status: 403, body: "" };
    }

    live.delete(replaces);
    const token = secret("token");
    live.set(token, hub);

    return { status: 200, body: JSON.stringify({ name: "edge-7", token }) };
  };

  m.answer = (url, { body }) => {
    const hub = url.replace(/\/api\/enroll\/take$/u, "");
    const { code, replaces } = readJson(Body, body ?? "{}");

    if (replaces !== undefined && live.has(replaces)) {
      whyRan ??=
        live.get(replaces) === hub
          ? null
          : "a hub was sent the join token of another";
    }

    turnedAway = answers !== "in time" || codes.get(code) !== hub;

    const taken = answers === "never" ? null : take(hub, code, replaces);

    return taken === null || answers === "too late" ? undefined : taken;
  };

  const onDisk = async () =>
    await Effect.runPromise(
      Effect.gen(function* () {
        const read = yield* readSettings(etc).pipe(Effect.option);
        const held = yield* heldJoin({ etc, state });

        return { held, read: Option.getOrNull(read) };
      }).pipe(Effect.provide(daemonLayer(m, capture().output)))
    );

  const now = () => JSON.stringify([textOf(settings), textOf(joinFile)]);

  const boot = () => {
    runs = m.units.get(UNIT)?.active === true ? now() : null;
  };

  const run = async (args: readonly string[], stop: Stop | null, code = "") => {
    const { err, out, output } = capture();

    const program = launch(
      {
        clock,
        machine: m,
        asleep: true,
        failAt: stop?.how === "no space" ? stop.at + 1 : undefined,
        ran: async ([command, verb]) => {
          if (command === "systemctl" && verb !== "is-active") {
            const started = verb === "start" || verb === "restart";

            if (started || m.units.get(UNIT)?.active !== true) {
              boot();
            }
          }

          await Promise.resolve();
        },
      },
      runDaemon([...args]),
      daemonLayer(m, output, code === "" ? {} : { DEVBOX_JOIN: code })
    );

    let ended: number | null | "killed" = "killed";

    if (stop?.how !== "killed" || (await program.on(stop.at))) {
      ended = await program.end();
    } else {
      await program.kill();
    }

    said.push(...out, ...err, ...m.calls.flat());

    return ended;
  };

  const wrongAnywhere = () => {
    const text = said.splice(0).join("\n");

    if (whyRan !== null) {
      return whyRan;
    }

    return secrets.some((each) => text.includes(each))
      ? "a join code or a join token was said or on a command line"
      : null;
  };

  const wrongJoined = async (hub: string, code: string, allows: Allows) => {
    const { held, read } = await onDisk();
    const from = live.get(Option.getOrElse(held.token, () => ""));
    const { active, enabled } = m.units.get(UNIT) ?? {};

    if (read?.hubUrl !== hub || !isFrom(held, hub)) {
      return "an enroll that ended well is not joined to its hub";
    }

    if (code !== "" && from !== hub) {
      return "an enroll that ended well with a code holds no token its hub takes";
    }

    if (inOrder(read) !== inOrder(allows)) {
      return "an enroll that ended well trusts other keys or allows other ops than it should";
    }

    if (active !== true || enabled !== true || runs !== now()) {
      return "an enroll that ended well left devboxd stopped or on what was there before";
    }

    return existsSync(path.join(state, "unloaded"))
      ? "an enroll that ended well says devboxd is yet to start on it"
      : null;
  };

  const codeOf = (hub: string, which: Enroll["code"]) => {
    if (which === "none") {
      return "";
    }

    if (which === "last" && last?.hub === hub) {
      return last.code;
    }

    const code = secret("code");
    codes.set(code, hub);

    return code;
  };

  const enroll = async (asks: Enroll, stop: Stop | null) => {
    install();
    const hub = HUBS[asks.hub] ?? HUBS[0];
    const code = codeOf(hub, asks.code);
    const before = await onDisk();
    const damaged = existsSync(settings) && before.read === null;
    const was = now();
    const didRun = runs;
    const spendable = codes.has(code) && asks.answers === "in time";

    const allows = allowsAfter(
      asks,
      before.read?.hubUrl === hub ? before.read : { trust: [], ops: [] }
    );

    ({ answers } = asks);
    turnedAway = false;
    last = code === "" ? last : { hub, code };

    const ended = await run(
      [
        "enroll",
        "--hub",
        hub,
        ...trustFlags(asks.trust),
        ...(asks.ops === null ? [] : ["--ops", asks.ops]),
        ...places,
      ],
      stop,
      code
    );

    if (ended === 0) {
      return damaged
        ? "an enroll wrote over settings it could not read"
        : await wrongJoined(hub, code, allows);
    }

    if ((damaged || turnedAway) && (was !== now() || didRun !== runs)) {
      return "an enroll its hub refused changed what devboxd reads";
    }

    return stop === null && spendable && !damaged
      ? "an enroll with a good code and nothing in its way failed"
      : null;
  };

  const left = () =>
    [
      etc,
      state,
      unit,
      binary,
      path.join(m.base, "var", "log", "devbox"),
      path.join(m.base, "run", "devboxd.lock"),
    ].filter((file) => existsSync(file));

  const uninstall = async (stop: Stop | null) => {
    if (!existsSync(binary)) {
      return null;
    }

    const ended = await run(["uninstall", ...places], stop);

    if (!existsSync(binary) && left().some((file) => !file.includes("run"))) {
      return "an uninstall that stopped left files and no devboxd to remove them";
    }

    if (ended !== 0) {
      return stop === null
        ? "an uninstall with nothing in its way failed"
        : null;
    }

    const { active = false, enabled = false } = m.units.get(UNIT) ?? {};

    return left().length > 0 || active || enabled
      ? "an uninstall that ended well left something of devboxd"
      : null;
  };

  const older = (hub: string) => {
    const given = secret("token");
    live.set(given, hub);
    install();
    rmSync(state, { recursive: true, force: true });
    mkdirSync(state, { recursive: true, mode: 0o700 });
    mkdirSync(etc, { recursive: true });
    writeFileSync(joinFile, given, { mode: 0o600 });
    writeFileSync(
      settings,
      JSON.stringify({
        hubUrl: hub,
        trust: KEYS.slice(0, 1),
        workspace: null,
        ops: ["reboot"],
      })
    );
    mkdirSync(path.dirname(unit), { recursive: true });
    writeFileSync(unit, `[Service]\nExecStart=${binary} run\n`);
    m.units.set(UNIT, { active: true, enabled: true });
    boot();
  };

  const damage = (file: string, how: "half" | "empty" | "gone") => {
    const text = textOf(file);
    const known = runs === now();

    if (text === null) {
      return;
    }

    if (how === "gone") {
      rmSync(file);
    } else {
      truncateSync(file, how === "half" ? Math.floor(text.length / 2) : 0);
    }

    runs = known ? now() : runs;
  };

  const play = async (step: Step) => {
    switch (step.do) {
      case "enroll": {
        return await enroll(step.asks, step.stop);
      }

      case "uninstall": {
        return await uninstall(step.stop);
      }

      case "disconnect": {
        const files = now();

        if (existsSync(binary)) {
          await run(["disconnect"], step.stop);
        }

        return files === now()
          ? null
          : "a disconnect changed the settings or the token";
      }

      case "enable": {
        if (existsSync(unit) && existsSync(binary)) {
          m.units.set(UNIT, { active: true, enabled: true });
          boot();
        }

        return null;
      }

      case "power cut": {
        const enabled = m.units.get(UNIT)?.enabled === true && existsSync(unit);

        m.units.set(UNIT, { enabled, active: enabled && existsSync(binary) });
        rmSync(path.join(m.base, "run"), { recursive: true, force: true });
        boot();

        return null;
      }

      case "damage": {
        damage(
          step.file === "daemon.json" ? settings : path.join(state, step.file),
          step.how
        );

        return null;
      }

      case "older devboxd": {
        older(HUBS[step.hub] ?? HUBS[0]);

        return null;
      }

      default: {
        return step satisfies never;
      }
    }
  };

  const mended = async () => {
    const { read } = await onDisk();

    if (read === null) {
      rmSync(settings, { force: true });
    }

    const asks = {
      hub: 0,
      code: "new",
      answers: "in time",
      trust: null,
      ops: null,
    } as const;

    return (
      (await enroll(asks, null)) ??
      (await uninstall(null)) ??
      (await enroll(asks, null))
    );
  };

  return {
    mended,
    play: async (step: Step) => (await play(step)) ?? wrongAnywhere(),
    end: () => {
      rmSync(m.base, { recursive: true, force: true });
    },
  };
};

/**
 * However an enroll, a disconnect or an uninstall stopped, whatever the hub did with the code and
 * whatever became of the files, the same commands run again join the machine or take devboxd off it
 * whole. An enroll that ended well runs devboxd on what it wrote, with a token of its own hub, and
 * lets no key ask for ops that neither the run nor a key it still trusts brought. One the hub
 * refused changes nothing, no hub is sent another's token, and no code or token is said.
 */
export const joining: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 2 + random.int(9) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),

  broken: async (steps) => {
    const { play, mended, end } = world();

    try {
      return (await firstBroken(steps, play)) ?? (await mended());
    } finally {
      end();
    }
  },
};
