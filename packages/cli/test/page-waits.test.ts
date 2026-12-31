import { describe, expect, test } from "bun:test";

import { Http } from "@devbox/machine/http.ts";
import { handOut, newChallenges } from "@devbox/machine/signed.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import type { Down } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Semaphore } from "effect";

import { WAIT_MS } from "../../../apps/hub/lib/wait.ts";
import { SPOKE_ACTIONS } from "../src/hub/act.ts";
import type { Action, SpokeAction } from "../src/hub/act.ts";
import { answer } from "../src/hub/ask.ts";
import type { Ask } from "../src/hub/ask.ts";
import { askerOf } from "../src/hub/record.ts";
import { Calls, relay, signerOf } from "../src/hub/relay.ts";
import type { Asked, Line } from "../src/hub/relay.ts";
import { LIST_WAIT_MS } from "../src/hub/skill-lists.ts";
import { HubStore } from "../src/hub/store.ts";
import { SIGNED_IN } from "./support/callers.ts";
import {
  ACCOUNT,
  CLOUDFLARE_TOKEN,
  makeCloudflare,
  ZONE,
} from "./support/cloudflare.ts";
import { noDotfiles } from "./support/dotfiles-store.ts";
import { NO_GIVER } from "./support/giving.ts";
import { snapshotAt } from "./support/hubs.ts";
import { dashedHubKey } from "./support/keys.ts";
import { memoryKv } from "./support/kv.ts";
import { nobody } from "./support/people.ts";
import { noNoticePlaces } from "./support/places.ts";
import { emptyRecord } from "./support/record.ts";
import { noAgentTokens } from "./support/tokens.ts";

const PRIVATE_KEY = dashedHubKey();

const SIGNER = Option.getOrThrow(
  signerOf(PRIVATE_KEY.export({ format: "pem", type: "pkcs8" }))
);

const LOOPBACK = "127.0.0.1";
const RENEW_LOGIN_MS = 15_000;

const EDGE_7: Machine = {
  name: "edge-7",
  here: true,
  kind: "computer",
  state: "online",
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "100.64.0.22",
    lastSeen: null,
    online: true,
    os: "linux",
  },
  latencyMs: 3,
  t3: null,
  vitals: null,
  spoke: "trusted",
  rex: null,
  apps: [],
  chosen: null,
  installed: null,
  runs: null,
  settingUp: false,
  units: null,
  backup: null,
  devbox: null,
  lastHeard: null,
};

const LOGIN = JSON.stringify({
  login: { kind: "token", token: CLOUDFLARE_TOKEN },
  accountId: ACCOUNT.id,
  zoneId: ZONE.id,
  zone: ZONE.name,
});

const memoryStore = () => {
  const kept = new Map([["cloudflare", LOGIN]]);

  return Layer.succeed(HubStore, {
    get: (key) => Effect.sync(() => Option.fromUndefinedOr(kept.get(key))),
    put: (key, text) =>
      Effect.sync(() => {
        kept.set(key, text);
      }),
    remove: (key) => Effect.sync(() => kept.delete(key)),
  });
};

const slowestHere = async (
  asked: Ask,
  before: readonly Ask[] = [],
  answers = (url: string) => url.includes(LOOPBACK)
) => {
  const cf = makeCloudflare();
  const challenges = newChallenges();
  let waited = 0;

  const http = Layer.succeed(Http, {
    dial: () => Effect.die("this hub dials nothing"),
    fetchText: (_url, timeoutMs) =>
      Effect.sync(() => {
        waited += timeoutMs;
        const nonce = handOut(challenges, Date.now());

        return Option.some({ body: JSON.stringify({ nonce }), ms: timeoutMs });
      }),
    post: (url, _message, timeoutMs) =>
      Effect.sync(() => {
        waited += timeoutMs;

        return answers(url)
          ? Option.some({ status: 202, body: "{}" })
          : Option.none();
      }),
    request: (url, request, timeoutMs) =>
      Effect.sync(() => {
        waited += timeoutMs;

        return Option.fromUndefinedOr(cf.answer(url, request));
      }),
  });

  const context = {
    machines: snapshotAt(0).machines,
    secrets: {
      fingerprint: SIGNER.fingerprint,
      key: SIGNER.key,
      privateKey: PRIVATE_KEY,
    },
    skillLists: memoryKv(),
    listSkills: () => Effect.void,
    spokePort: 3774,
    t3Port: 3773,
    give: NO_GIVER,
    atomically: <A>(write: () => A) => write(),
    tunnels: Semaphore.makeUnsafe(1),
    record: emptyRecord(),
    people: nobody(),
    github: Option.none(),
    noticePlaces: noNoticePlaces(),
    dotfiles: noDotfiles(),
    agentTokens: noAgentTokens(),
    by: askerOf(SIGNED_IN),
  };

  const layers = Layer.merge(http, memoryStore());

  return await Effect.runPromise(
    Effect.gen(function* () {
      yield* Effect.forEach(before, (done) => answer(done, context));
      waited = 0;
      yield* answer(asked, context);

      return waited;
    }).pipe(Effect.provide(layers))
  );
};

const slowestDone = async (asked: Ask, before: readonly Ask[] = []) =>
  await slowestHere(asked, before, () => true);

class SlowCalls extends Calls {
  waited = 0;

  override async ask(
    _line: Line,
    make: (id: string) => Down,
    timeoutMs: number
  ) {
    this.waited += timeoutMs;
    const { ask, id } = make("asked");
    const nonce = handOut(newChallenges(), Date.now());

    const asked: Asked =
      ask === "challenge"
        ? { kind: "answered", up: { id, nonce } }
        : { kind: "timeout" };

    return await Promise.resolve(asked);
  }
}

const slowestThere = async (action: SpokeAction) => {
  const calls = new SlowCalls();

  await relay(
    calls,
    () => [{ send: () => {} }],
    { action, name: "edge-7", fields: {}, signer: SIGNER },
    Date.now
  );

  return calls.waited;
};

const PRESSED = [
  ["apply", "apply"],
  ["aside", "aside"],
  ["backup-database", "backup-database"],
  ["backup-memory", "backup-memory"],
  ["backup-project", "backup-project"],
  ["board", "board"],
  ["clean", "clean"],
  ["connections", "connections"],
  ["copy", "copy"],
  ["database", "database"],
  ["deploy", "deploy"],
  ["install", "install"],
  ["journal", "journal"],
  ["leave", "remove"],
  ["link", "link"],
  ["log", "log"],
  ["pair", "pair"],
  ["project", "project"],
  ["project-log", "project-log"],
  ["project-secret", "project-secret"],
  ["reboot", "reboot"],
  ["remove-database", "remove-database"],
  ["remove-project", "remove-project"],
  ["restart-unit", "restart-unit"],
  ["sign-in", "account-sign-in"],
  ["update", "update"],
  ["updates", "updates"],
] as const satisfies readonly (readonly [SpokeAction, keyof typeof WAIT_MS])[];

const asking = (ask: Action) =>
  ({ ask, fields: {}, machine: EDGE_7 }) satisfies Ask;

describe("how long the page waits for the hub", () => {
  test("covers everything the hub asks a machine", () => {
    expect(PRESSED.map<string>(([action]) => action).toSorted()).toEqual(
      Object.keys(SPOKE_ACTIONS).toSorted()
    );
  });

  test.each(["aside", "link"] as const)(
    "covers a press on %s and the list of skills the hub then asks for",
    async (press) => {
      const hub = Math.max(
        await slowestHere(asking(press)),
        await slowestThere(press)
      );

      expect(WAIT_MS[press]).toBeGreaterThan(hub + LIST_WAIT_MS);
    }
  );

  test.each(PRESSED)(
    "%s ends on the page only after the hub has given up on the machine",
    async (action, press) => {
      const wait = WAIT_MS[press];

      expect(wait).toBeGreaterThan(await slowestHere(asking(action)));
      expect(wait).toBeGreaterThan(await slowestThere(action));
    }
  );

  test("publish, unpublish and a take-down end on the page only after every step has run out of time", async () => {
    const published = [asking("tunnel")];
    const publish = await slowestDone(asking("tunnel"));
    const unpublish = await slowestDone(asking("untunnel"), published);

    const takeDown = await slowestDone(
      { ask: "take-down", name: "edge-7" },
      published
    );

    expect(publish).toBeGreaterThan(200_000);
    expect(unpublish).toBeGreaterThan(200_000);
    expect(takeDown).toBeGreaterThan(100_000);
    expect(WAIT_MS.publish).toBeGreaterThan(publish + RENEW_LOGIN_MS);
    expect(WAIT_MS.unpublish).toBeGreaterThan(unpublish + RENEW_LOGIN_MS);
    expect(WAIT_MS["take-down"]).toBeGreaterThan(takeDown + RENEW_LOGIN_MS);
  });

  test("connecting a Cloudflare login ends on the page only after Cloudflare has run out of time", async () => {
    const connect = await slowestHere({
      account: Option.none(),
      ask: "connect",
      token: CLOUDFLARE_TOKEN,
      zone: Option.none(),
    });

    expect(connect).toBeGreaterThan(0);
    expect(WAIT_MS.connect).toBeGreaterThan(connect);
  });
});
