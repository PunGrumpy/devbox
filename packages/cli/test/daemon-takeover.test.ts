import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Http } from "@devbox/machine/http.ts";
import type { Request } from "@devbox/machine/http.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";

import { answerRequest } from "../src/hub/api.ts";
import type { Edge } from "../src/hub/api.ts";
import type { Caller } from "../src/hub/login.ts";
import { Calls } from "../src/hub/relay.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { makeMachine, SELF } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { memoryKv } from "./support/kv.ts";
import { nobody } from "./support/people.ts";
import { noNoticePlaces } from "./support/places.ts";
import { writeRoot } from "./support/proc.ts";
import { emptyRecord } from "./support/record.ts";
import { devboxd, devboxdKilledAt, devboxOnTestClock } from "./support/run.ts";
import { NOTHING_SET } from "./support/settings.ts";
import { NO_TOKENS } from "./support/tokens.ts";

const HUB = "https://hub.example.com";
const KEY = publicKeyOf(dashedHubKey());
const USER = "agent";
const DAEMON = "system:devboxd.service";
const SPOKE = "user:devbox-spoke.service";
const AGENT = "user:devbox-workspace.service";
const T3 = "user:t3code.service";
const ASKS_HUB = 3;
const KEEPS_TOKEN = 12;
const MOST_STEPS = 40;

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const noHttp = Layer.succeed(Http, {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("the hub on Cloudflare dials nothing"),
});

const hubOnCloudflare = () => {
  const closed: string[] = [];

  const edge: Edge = {
    kv: memoryKv(),
    calls: new Calls(),
    signer: null,
    sealer: Option.none(),
    tokens: NO_TOKENS,
    settings: NOTHING_SET,
    attachments: () => [],
    linesOf: () => [],
    close: (name) => {
      closed.push(name);
    },
    atomically: (write) => write(),
    tunnels: Semaphore.makeUnsafe(1),
    record: emptyRecord(),
    people: nobody(),
    github: Option.none(),
    noticePlaces: noNoticePlaces(),
    now: Date.now,
  };

  const ask = (
    method: string,
    url: string,
    body: string,
    headers: Readonly<Record<string, string>> = {},
    caller: Caller = SIGNED_OUT
  ) =>
    Effect.runSync(
      answerRequest({ method, url, body, caller, headers }, edge).pipe(
        Effect.provide(noHttp)
      )
    );

  const replied = (asked: ReturnType<typeof ask>) => {
    if ("accept" in asked) {
      throw new Error("a request that is no socket opened one");
    }

    return { status: asked.status, body: String(asked.body) };
  };

  const answer = (url: string, { method, body = "" }: Request) =>
    url.startsWith(HUB)
      ? replied(ask(method, url.slice(HUB.length), body))
      : undefined;

  const makeCode = (name: string) =>
    readJson(
      Code,
      replied(
        ask("POST", "/api/enroll", JSON.stringify({ name }), {}, SIGNED_IN)
      ).body
    ).code;

  const join = (name: string) =>
    readJson(
      Token,
      replied(
        ask(
          "POST",
          "/api/enroll/take",
          JSON.stringify({ code: makeCode(name) })
        )
      ).body
    ).token;

  const nameOf = (token: string) => {
    const dialed = ask("GET", "/api/spoke", "", {
      authorization: `Bearer ${token}`,
      upgrade: "websocket",
    });

    return "accept" in dialed ? dialed.accept : null;
  };

  return { answer, closed, join, makeCode, nameOf };
};

const readOr = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : null;

const placesOf = (m: FakeMachine) => {
  const etc = path.join(m.etc, "devbox");
  const state = path.join(m.base, "var/lib/devbox");
  const unitsOfUser = path.join(m.home, ".config/systemd/user");

  return {
    etc,
    state,
    daemonToken: path.join(state, "hub-join"),
    spokeToken: path.join(m.home, ".config/devbox/hub-join"),
    record: path.join(m.home, ".config/devbox/machine.json"),
    spokeUnit: path.join(unitsOfUser, "devbox-spoke.service"),
    agentUnit: path.join(unitsOfUser, "devbox-workspace.service"),
    t3Unit: path.join(unitsOfUser, "t3code.service"),
    daemonReads: [
      path.join(etc, "daemon.json"),
      path.join(etc, "workspace"),
      path.join(state, "hub-join"),
      path.join(m.etc, "systemd/system/devboxd.service"),
    ],
  };
};

const machineWithSpoke = async () => {
  const hub = hubOnCloudflare();
  const m = makeMachine({ systemd: true, userBus: true });
  const places = placesOf(m);
  m.answer = hub.answer;
  writeRoot(m, "etc/passwd", `${USER}:x:1000:1000::${m.home}:/bin/bash\n`);
  writeRoot(m, "usr/local/bin/devboxd", "a made-up compiled devboxd\n");

  const spokeToken = hub.join("edge-7");
  mkdirSync(path.dirname(places.spokeToken), { recursive: true });
  writeFileSync(places.spokeToken, spokeToken, { mode: 0o600 });

  const env = { HOME: m.home, PATH: "/usr/bin:/bin" };

  const up = await devboxOnTestClock(
    env,
    [
      "up",
      "--spoke",
      `--trust=${KEY}`,
      "--hub-url",
      HUB,
      "--name",
      "edge-7",
      "--no-setup",
      "--agents",
      "none",
      "--tools",
      "none",
      "--apps",
      "t3",
    ],
    m
  );

  expect(up.code).toBe(0);

  const { host } = m;

  const asUser: FakeMachine = {
    ...m,
    host: { ...host, uid: 1000, self: SELF },
  };

  let loaded: readonly (string | null)[] = [];
  m.uid = 0;
  m.self = [path.join(m.base, "usr/local/bin/devboxd")];

  m.host = {
    ...host,
    run: (...asked) => {
      const [argv] = asked;

      if (argv[0] === "systemd-run") {
        return Effect.promise(async () => {
          const args = argv.slice(argv.indexOf("devbox") + 1);

          const ran = await devboxOnTestClock(
            env,
            ["workspace", "adopt", ...args],
            asUser
          );

          if (m.units.get(AGENT)?.active === true) {
            writeRoot(
              m,
              "run/devboxd/workspace.state",
              JSON.stringify({ user: USER, heardAt: null, missing: null })
            );
          }

          return { code: ran.code, stdout: ran.out, stderr: ran.err };
        });
      }

      return host.run(...asked).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            const starts = argv[1] === "start" || argv[1] === "restart";

            if (starts && argv[2] === "devboxd.service") {
              loaded = places.daemonReads.map(readOr);
              writeRoot(m, "run/devboxd/hub-connected", "");
            }
          })
        )
      );
    },
  };

  const args = [
    "enroll",
    "--hub",
    HUB,
    "--etc",
    places.etc,
    "--state",
    places.state,
    `--trust=${KEY}`,
  ];

  const beside = await devboxd(m, args, {
    DEVBOX_JOIN: hub.makeCode("edge-7-root"),
  });

  expect(beside.code).toBe(0);
  const besideToken = readFileSync(places.daemonToken, "utf-8");
  expect(hub.nameOf(besideToken)).toBe("edge-7-root");
  m.calls.length = 0;
  m.requests.length = 0;

  return {
    m,
    hub,
    places,
    loaded: () => loaded,
    tokens: { spoke: spokeToken, beside: besideToken },
    takeOver: [...args, "--workspace", USER, "--ops", "workspace"],
  };
};

type Taking = Awaited<ReturnType<typeof machineWithSpoke>>;

const everythingOf = ({ m, places, hub, tokens }: Taking) => ({
  files: [
    places.record,
    places.spokeToken,
    places.spokeUnit,
    places.agentUnit,
    ...places.daemonReads,
  ].map(readOr),
  units: [...m.units].toSorted(([a], [b]) => a.localeCompare(b)),
  names: [hub.nameOf(tokens.spoke), hub.nameOf(tokens.beside)],
});

const takingKilledAt = async (at: number) => {
  const taking = await machineWithSpoke();
  const { m, hub, places, takeOver } = taking;
  const t3 = readOr(places.t3Unit);
  const before = everythingOf(taking);
  const env = { DEVBOX_JOIN: hub.makeCode("edge-7") };
  await devboxdKilledAt(m, takeOver, env, at);

  return { taking, t3, before, env };
};

const touchesT3 = (argv: readonly string[]) =>
  argv.some((word) => word.includes("t3code")) &&
  !argv.some((word) =>
    ["show", "is-active", "is-enabled", "cat"].includes(word)
  );

const expectTakenOver = ({ m, places, hub, tokens, loaded }: Taking) => {
  const token = readFileSync(places.daemonToken, "utf-8");

  expect(hub.nameOf(token)).toBe("edge-7");
  expect(hub.nameOf(tokens.spoke)).toBeNull();
  expect(hub.nameOf(tokens.beside)).toBeNull();
  expect(loaded()).toEqual(places.daemonReads.map(readOr));
  expect(m.units.get(DAEMON)).toEqual({ active: true, enabled: true });
  expect(m.units.get(AGENT)).toEqual({ active: true, enabled: true });
  expect(m.units.get(SPOKE)?.active ?? false).toBe(false);
  expect(existsSync(places.spokeUnit)).toBe(false);
  expect(existsSync(places.spokeToken)).toBe(false);
  expect(existsSync(path.join(places.state, "unloaded"))).toBe(false);

  const { up } = readJson(
    Schema.Struct({ up: Schema.Array(Schema.String) }),
    readFileSync(places.record, "utf-8")
  );

  expect(up.filter((flag) => /^--(?:spoke|hub-url|trust)/u.test(flag))).toEqual(
    []
  );
  expect(up).toContain("edge-7");
};

const expectT3Kept = ({ m, places }: Taking, unit: string | null) => {
  expect(m.units.get(T3)).toEqual({ active: true, enabled: true });
  expect(readOr(places.t3Unit)).toBe(unit);
  expect(m.calls.filter(touchesT3)).toEqual([]);
};

describe("devboxd enroll --workspace, on a machine whose spoke reports to the hub", () => {
  test("moves the machine's name to devboxd in one command, forgets the name devboxd had, and leaves T3 Code alone", async () => {
    const taking = await machineWithSpoke();
    const { m, hub, places, takeOver } = taking;
    const t3 = readOr(places.t3Unit);
    expect(t3).not.toBeNull();
    const env = { DEVBOX_JOIN: hub.makeCode("edge-7") };

    const ran = await devboxd(m, takeOver, env);

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expectTakenOver(taking);
    expectT3Kept(taking, t3);
    expect(hub.closed).toEqual(["edge-7-root"]);

    const before = everythingOf(taking);
    m.calls.length = 0;
    const again = await devboxd(m, takeOver, env);

    expect(again.code).toBe(0);
    expect(everythingOf(taking)).toEqual(before);
    expect(m.requests).toHaveLength(1);
    expect(
      m.calls.filter((argv) =>
        argv.some((word) =>
          ["start", "restart", "stop", "disable"].includes(word)
        )
      )
    ).toEqual([]);
  });

  for (let at = 1; at <= ASKS_HUB; at += 1) {
    test(`killed before step ${at}, has changed nothing, is finished by the same command, and T3 Code never stops`, async () => {
      const { taking, t3, env, before } = await takingKilledAt(at);
      const { m, takeOver } = taking;

      expect(m.requests).toEqual([]);
      expect(everythingOf(taking)).toEqual(before);

      const again = await devboxd(m, takeOver, env);

      expect({ code: again.code, err: again.err }).toMatchObject({ code: 0 });
      expectTakenOver(taking);
      expectT3Kept(taking, t3);
    });
  }

  for (let at = ASKS_HUB + 1; at <= KEEPS_TOKEN; at += 1) {
    test(`killed before step ${at}, with its code used and no token kept, is finished by the same command with the new code it asks for, and T3 Code never stops`, async () => {
      const { taking, t3, env } = await takingKilledAt(at);
      const { m, hub, places, takeOver } = taking;

      expect(m.requests).toHaveLength(1);

      const again = await devboxd(m, takeOver, env);

      expect(again.code).toBe(1);
      expect(again.err).toContain(
        "make a new code for this machine on the hub's page"
      );
      expect(hub.nameOf(readFileSync(places.daemonToken, "utf-8"))).toBeNull();

      const fresh = await devboxd(m, takeOver, {
        DEVBOX_JOIN: hub.makeCode("edge-7"),
      });

      expect({ code: fresh.code, err: fresh.err }).toMatchObject({ code: 0 });
      expectTakenOver(taking);
      expectT3Kept(taking, t3);
    });
  }

  for (let at = KEEPS_TOKEN + 1; at <= MOST_STEPS; at += 1) {
    test(`killed before step ${at}, with its token kept, is finished by the same command, and T3 Code never stops`, async () => {
      const { taking, t3, env } = await takingKilledAt(at);
      const { m, takeOver } = taking;

      expect(m.requests).toHaveLength(1);

      const again = await devboxd(m, takeOver, env);

      expect({ code: again.code, err: again.err }).toMatchObject({ code: 0 });
      expectTakenOver(taking);
      expectT3Kept(taking, t3);
    });
  }

  test("has no step past the last one above", async () => {
    const { m, hub, takeOver } = await machineWithSpoke();
    const env = { DEVBOX_JOIN: hub.makeCode("edge-7") };
    const ran = await devboxdKilledAt(m, takeOver, env, MOST_STEPS + 1);

    expect(ran.code).toBe(0);
  });
});
