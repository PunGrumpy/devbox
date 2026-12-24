import { generateKeyPairSync } from "node:crypto";

import { Http } from "@devbox/machine/http.ts";
import type { Answer, Request } from "@devbox/machine/http.ts";
import {
  AGENT_DROPPED,
  ALREADY_RUNNING,
  handOut,
  newChallenges,
} from "@devbox/machine/signed.ts";
import type { Do } from "@devbox/machine/signed.ts";
import { Down } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";
import { constVoid } from "effect/Function";

import { answerRequest } from "../../src/hub/api.ts";
import type { Edge } from "../../src/hub/api.ts";
import type { Kv } from "../../src/hub/enroll.ts";
import type { Reply } from "../../src/hub/login.ts";
import { Calls, signerOf } from "../../src/hub/relay.ts";
import type { Line } from "../../src/hub/relay.ts";
import type { Attachment } from "../../src/hub/sample.ts";
import { sealerOf } from "../../src/hub/sealed.ts";
import {
  hostnameOf,
  RECORD_COMMENT,
  ruleRef,
  tunnelName,
} from "../../src/hub/tunnel.ts";
import { SIGNED_IN } from "../support/callers.ts";
import { makeCloudflare, ZONE } from "../support/cloudflare.ts";
import type { FakeCloudflare } from "../support/cloudflare.ts";
import { memoryKv } from "../support/kv.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const API = "https://api.cloudflare.com/client/v4";
const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const HOSTABLE = ["edge-7", "Edge.7", "edge-8", "東7"] as const;

const NAMES = [...HOSTABLE, "東京"] as const;

const ZONES = [
  ZONE,
  { id: "zone000000000000000000000000002", name: "example.org" },
] as const;

const LOGINS = [
  { token: "made-up-token-for-the-first-zone-0123", zones: [0] },
  { token: "made-up-token-for-the-second-zone-0123", zones: [1] },
] as const;

const SEALER = sealerOf("made-up-store-key-0123456789abcdefghijklmnop");

const SIGNER = Option.getOrThrow(
  signerOf(
    generateKeyPairSync("ed25519").privateKey.export({
      format: "pem",
      type: "pkcs8",
    })
  )
);

const TROUBLES = [
  "refused",
  "never arrives",
  "answer lost",
  "answer lost on the way",
  "answer lost, done late",
  "hub stops before",
  "hub stops after",
] as const;

interface Trouble {
  readonly at: number;
  readonly how: (typeof TROUBLES)[number];
}

const ASKS = ["publish", "unpublish"] as const;

type Ask = (typeof ASKS)[number];

const THINGS = ["record", "rule", "tunnel"] as const;

type Step =
  | {
      readonly do: Ask;
      readonly machine: number;
      readonly trouble: Trouble | null;
    }
  | {
      readonly do: "both";
      readonly asks: readonly {
        readonly do: Ask;
        readonly machine: number;
      }[];
    }
  | { readonly do: "connect"; readonly login: number }
  | { readonly do: "disconnect" }
  | { readonly do: "leave"; readonly machine: number }
  | { readonly do: "join"; readonly machine: number }
  | {
      readonly do: "owner makes";
      readonly machine: number;
      readonly zone: number;
    }
  | {
      readonly do: "owner deletes";
      readonly thing: (typeof THINGS)[number];
      readonly machine: number;
      readonly zone: number;
    };

const KINDS = [
  "publish",
  "publish",
  "publish",
  "publish",
  "unpublish",
  "unpublish",
  "unpublish",
  "both",
  "connect",
  "connect",
  "connect",
  "disconnect",
  "leave",
  "join",
  "join",
  "owner makes",
  "owner deletes",
] as const satisfies readonly Step["do"][];

const troubleOf = (random: Random) =>
  random.chance(0.6)
    ? ({ at: random.int(14), how: random.pick(TROUBLES) } satisfies Trouble)
    : null;

const machineOf = (random: Random) => random.pick([0, 0, 0, 1, 1, 2, 3, 4]);

const loginOf = (random: Random) => (random.chance(0.7) ? 0 : 1);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  publish: (random) => ({
    do: "publish",
    machine: machineOf(random),
    trouble: troubleOf(random),
  }),
  unpublish: (random) => ({
    do: "unpublish",
    machine: machineOf(random),
    trouble: troubleOf(random),
  }),
  both: (random) => ({
    do: "both",
    asks: [0, 1].map(() => ({
      do: random.pick(ASKS),
      machine: machineOf(random),
    })),
  }),
  connect: (random) => ({ do: "connect", login: loginOf(random) }),
  disconnect: () => ({ do: "disconnect" }),
  leave: (random) => ({ do: "leave", machine: machineOf(random) }),
  join: (random) => ({
    do: "join",
    machine: random.chance(0.7) ? 1 : machineOf(random),
  }),
  "owner makes": (random) => ({
    do: "owner makes",
    machine: machineOf(random),
    zone: random.int(ZONES.length),
  }),
  "owner deletes": (random) => ({
    do: "owner deletes",
    thing: random.pick(THINGS),
    machine: machineOf(random),
    zone: random.int(ZONES.length),
  }),
};

const Told = Schema.fromJsonString(
  Schema.Struct({
    do: Schema.String,
    token: Schema.optional(Schema.String),
  })
);

const Ingress = Schema.Struct({
  ingress: Schema.Array(
    Schema.Struct({
      service: Schema.String,
      hostname: Schema.optional(Schema.String),
    })
  ),
});

const Shown = Schema.fromJsonString(
  Schema.Struct({
    machines: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        tunnel: Schema.NullOr(Schema.Struct({ url: Schema.String })),
      })
    ),
  })
);

const serviceOf = (name: string) =>
  `http://m-${Buffer.from(name).toString("hex")}.tail1234.ts.net:3773`;

const reporting = (name: string) =>
  ({
    name,
    latest: {
      receivedAt: NOW,
      report: {
        name,
        trusts: [SIGNER.fingerprint],
        kind: "computer",
        vitals: {
          load: 0.12,
          memory: { used: 1, total: 2 },
          disk: { used: 1, total: 2 },
          cpu: null,
          network: null,
        },
        t3: {
          environmentId: "environment",
          label: name,
          version: null,
          url: serviceOf(name),
          latencyMs: 4,
        },
        platform: "linux",
        links: [],
        tailnet: null,
      },
    },
  }) satisfies Attachment;

const said = (status: number, body: Schema.Json) =>
  ({ status, body: JSON.stringify(body) }) satisfies Answer;

const TOKEN = "made-up-tunnel-token-";

const rulesOf = (cf: FakeCloudflare) => cf.ruleset?.rules ?? [];

const secretIn = (text: string) =>
  text.includes(TOKEN) || LOGINS.some(({ token }) => text.includes(token));

const urlOf = (name: string, last: string) =>
  `/api/machines/${encodeURIComponent(name)}/${last}`;

const nameAt = (at: number) => NAMES[at] ?? NAMES[0];

const world = () => {
  const kv = memoryKv();
  const first = makeCloudflare({ zones: [] });

  const second = makeCloudflare({
    zones: [],
    tunnels: first.tunnels,
    ingress: first.ingress,
  });

  const clouds = [first, second] as const;
  const joined = new Set<string>(["edge-7", "edge-8", "東7", "東京"]);
  const running = new Map<string, string>();
  const unguarded = new Set<string>();
  const late: (() => void)[] = [];
  let ownerThings = 0;
  let trouble: Trouble | null = null;
  let steps = 0;
  let broken: string | null = null;

  const live = () => first.tunnels.filter((t) => !t.deleted);

  const answering = () =>
    [...running].flatMap(([name, id]) => {
      if (!live().some((t) => t.id === id)) {
        return [];
      }

      const routes = Option.match(
        Schema.decodeUnknownOption(Ingress)(first.ingress.get(id)),
        { onNone: () => [], onSome: ({ ingress }) => ingress }
      );

      return clouds.flatMap((cf, zone) =>
        cf.records.flatMap((record) => {
          const route = routes.find((r) => r.hostname === record.name);

          return record.content === `${id}.cfargotunnel.com` &&
            record.proxied &&
            route !== undefined
            ? [{ name, zone, hostname: record.name, service: route.service }]
            : [];
        })
      );
    });

  const isGuarded = (zone: number, hostname: string) =>
    (clouds[zone]?.ruleset?.rules ?? []).some((rule) =>
      rule.expression.includes(`"${hostname}"`)
    );

  const look = () => {
    const open = answering().find(
      ({ zone, hostname }) =>
        !isGuarded(zone, hostname) && !unguarded.has(hostname)
    );

    if (open !== undefined) {
      broken ??= "a hostname answers without its WAF rule";
    }
  };

  const cloudOf = (path: string) =>
    path.startsWith(`/zones/${ZONES[1].id}/`) ? second : first;

  const ask = (url: string, request: Request) => {
    const path = new URL(url).pathname.slice("/client/v4".length);
    const bearer = request.headers?.authorization?.slice("Bearer ".length);
    const login = LOGINS.find(({ token }) => token === bearer);

    if (login === undefined) {
      return said(400, { success: false, errors: [], result: null });
    }

    const sees = ZONES.filter((_, i) => login.zones.some((z) => z === i));

    if (path === "/zones") {
      return said(200, { success: true, result: sees });
    }

    const zone = /^\/zones\/(?<id>[^/]+)\//u.exec(path)?.groups?.id;

    if (zone !== undefined && !sees.some(({ id }) => id === zone)) {
      return said(403, {
        success: false,
        errors: [{ message: `Authentication error for ${bearer}` }],
        result: null,
      });
    }

    const id = /\/cfd_tunnel\/(?<id>[^/]+)\/token$/u.exec(path)?.groups?.id;

    if (id !== undefined && live().some((t) => t.id === id)) {
      return said(200, { success: true, result: `${TOKEN}${id}` });
    }

    const cf = cloudOf(path);
    cf.bearer = login.token;

    return cf.answer(url, request);
  };

  interface Going {
    alive: boolean;
  }

  const outward = <A>(
    hub: Going,
    effect: () => A,
    refusal: () => A,
    gateway: () => A
  ) => {
    for (const land of late.splice(0)) {
      land();
      look();
    }

    if (!hub.alive) {
      return;
    }

    const now = steps;
    steps += 1;

    const act = () => {
      const answered = effect();
      look();

      return answered;
    };

    if (trouble?.at !== now) {
      return act();
    }

    switch (trouble.how) {
      case "refused": {
        return refusal();
      }

      case "never arrives": {
        return;
      }

      case "answer lost": {
        act();

        return;
      }

      case "answer lost on the way": {
        act();

        return gateway();
      }

      case "answer lost, done late": {
        late.push(() => {
          effect();
        });

        return;
      }

      case "hub stops before": {
        hub.alive = false;

        return;
      }

      case "hub stops after": {
        act();
        hub.alive = false;

        return;
      }

      default: {
        return trouble.how satisfies never;
      }
    }
  };

  const does = (name: string, body: string) => {
    const { do: action, token = "" } = Schema.decodeUnknownSync(Told)(body);

    if (!joined.has(name)) {
      return said(403, { error: "this spoke does not trust this hub" });
    }

    const actions: Partial<Record<Do, () => void>> = {
      tunnel: () => {
        running.set(name, token.slice(TOKEN.length));
      },
      untunnel: () => {
        running.delete(name);
      },
      leave: () => {
        joined.delete(name);
      },
    };

    for (const [wanted, act] of Object.entries(actions)) {
      if (wanted === action) {
        act();
      }
    }

    return action === "leave"
      ? said(200, { left: true })
      : said(202, { asked: true });
  };

  const hubOf = () => {
    const hub: Going = { alive: true };
    const calls = new Calls();
    const challenges = newChallenges();
    const lines = new Map<string, Line>();

    const lineOf = (name: string) => {
      const line: Line = {
        send: (text) => {
          const down = Schema.decodeUnknownSync(Down)(text);

          if (down.ask === "challenge") {
            calls.answer(line, {
              id: down.id,
              nonce: handOut(challenges, NOW),
            });

            return;
          }

          const answered = outward(
            hub,
            () => does(name, down.body),
            () => said(409, { error: ALREADY_RUNNING }),
            () => said(502, { error: AGENT_DROPPED })
          );

          if (answered === undefined) {
            calls.drop(line);
          } else {
            calls.answer(line, { id: down.id, ...answered } satisfies Up);
          }
        },
      };

      return line;
    };

    const saved: Kv = {
      ...kv,
      put: (key, text) => {
        if (hub.alive) {
          kv.put(key, text);
        }
      },
      delete: (key) => {
        if (hub.alive) {
          kv.delete(key);
        }
      },
    };

    const edge: Edge = {
      calls,
      kv: saved,
      signer: SIGNER,
      sealer: SEALER,
      readToken: Option.none(),
      attachments: () => [...joined].map(reporting),
      linesOf: (name) => {
        const line = lines.get(name) ?? lineOf(name);
        lines.set(name, line);

        return joined.has(name) ? [line] : [];
      },
      close: constVoid,
      tunnels: Semaphore.makeUnsafe(1),
      now: () => NOW,
    };

    return { hub, edge };
  };

  let current = hubOf();

  const web = (hub: Going) =>
    Layer.succeed(Http, {
      request: (url, request) =>
        Effect.sync(() =>
          Option.fromUndefinedOr(
            url.startsWith(API)
              ? outward(
                  hub,
                  () => ask(url, request),
                  () =>
                    said(500, {
                      success: false,
                      errors: [
                        {
                          message: `not now, ${request.headers?.authorization}`,
                        },
                      ],
                    }),
                  () => ({ status: 502, body: "<html>Bad gateway</html>" })
                )
              : undefined
          )
        ),
      fetchText: () => Effect.succeedNone,
      post: () => Effect.succeedNone,
      dial: () => Effect.die("the hub on Cloudflare dials nothing"),
    });

  const page = async (method: string, url: string, body = "") => {
    const { hub, edge } = current;

    const answered = await Effect.runPromise(
      answerRequest(
        { method, url, body, caller: SIGNED_IN, headers: {} },
        edge
      ).pipe(Effect.provide(web(hub)))
    );

    if (!hub.alive) {
      current = hubOf();

      return null;
    }

    if ("accept" in answered) {
      throw new Error("a page's request opened a socket");
    }

    if (secretIn(String(answered.body))) {
      broken ??= "a reply holds a secret";
    }

    return answered satisfies Reply;
  };

  const shown = async () => {
    const reply = await page("GET", "/api/machines");

    return Schema.decodeUnknownSync(Shown)(String(reply?.body)).machines;
  };

  const tunnel = async (name: string, what: Ask) =>
    await page(what === "publish" ? "POST" : "DELETE", urlOf(name, "tunnel"));

  const connect = async (login: number) =>
    await page(
      "PUT",
      "/api/cloudflare",
      JSON.stringify({ token: LOGINS[login]?.token })
    );

  const owned = () =>
    JSON.stringify(
      clouds.map((cf) => [
        cf.records.filter((r) => r.comment === "the owner's"),
        rulesOf(cf).filter((r) => r.description === "the owner's"),
      ])
    );

  const devboxMade = (name: string) =>
    [
      clouds.some((cf) => rulesOf(cf).some((r) => r.ref === ruleRef(name))),
      live().some((t) => t.name === tunnelName(name)),
      clouds.some((cf, i) =>
        cf.records.some(
          (r) =>
            r.comment === RECORD_COMMENT &&
            r.name === hostnameOf(name, ZONES[i]?.name ?? "")
        )
      ),
    ].some(Boolean);

  const twice = () => {
    const made = [
      ...live().map((t) => t.name),
      ...clouds.flatMap((cf, i) => [
        ...cf.records.map((r) => r.name),
        ...rulesOf(cf).map((r) => `${i} ${r.ref}`),
      ]),
    ];

    return new Set(made).size < made.length;
  };

  const owner = {
    makes: (name: string, zone: number) => {
      const cf = clouds[zone];
      const hostname = hostnameOf(name, ZONES[zone]?.name ?? "");
      ownerThings += 1;

      cf?.ruleset?.rules.push({
        id: `rule-of-the-owner-${ownerThings}`,
        ref: `rule-of-the-owner-${ownerThings}`,
        description: "the owner's",
        expression: 'http.host eq "www.example.com"',
        action: "block",
      });

      if (cf !== undefined && !cf.records.some((r) => r.name === hostname)) {
        cf.records.push({
          id: `rec-of-the-owner-${ownerThings}`,
          type: "A",
          name: hostname,
          content: "192.0.2.1",
          comment: "the owner's",
          proxied: false,
        });
      }
    },
    deletes: (thing: (typeof THINGS)[number], name: string, zone: number) => {
      const cf: FakeCloudflare = clouds[zone] ?? first;
      const hostname = hostnameOf(name, ZONES[zone]?.name ?? "");

      if (thing === "record") {
        cf.records = cf.records.filter((r) => r.name !== hostname);
      }

      if (thing === "tunnel") {
        for (const t of live()) {
          if (t.name === tunnelName(name)) {
            t.deleted = true;
          }
        }
      }

      if (thing === "rule" && cf.ruleset !== undefined) {
        cf.ruleset.rules = cf.ruleset.rules.filter(
          (r) => r.ref !== ruleRef(name)
        );
        unguarded.add(hostname);
      }
    },
  };

  const check = async () => {
    look();

    if (broken !== null) {
      return broken;
    }

    if (twice()) {
      return "Cloudflare holds a thing devbox made twice";
    }

    if (kv.list("").some(([, text]) => secretIn(text))) {
      return "the hub keeps a secret unsealed";
    }

    const machines = await shown();

    for (const { name, hostname, service } of answering()) {
      if (!joined.has(name)) {
        return "a machine left the hub and is still public";
      }

      if (
        machines.find((m) => m.name === name)?.tunnel?.url !==
        `https://${hostname}`
      ) {
        return "a machine is public and the hub does not show it";
      }

      if (service !== serviceOf(name)) {
        return "a hostname leads to another machine";
      }
    }

    return null;
  };

  const settle = () => {
    trouble = null;

    for (const land of late.splice(0)) {
      land();
      look();
    }
  };

  const others = (names: readonly string[]) =>
    JSON.stringify(answering().filter(({ name }) => !names.includes(name)));

  const asked = async (
    asks: readonly { readonly name: string; readonly what: Ask }[],
    wrong: Trouble | null
  ) => {
    const names = asks.map(({ name }) => name);
    const before = others(names);
    const theirs = owned();
    trouble = wrong;
    steps = 0;

    const replies = await Promise.all(
      asks.map(async ({ name, what }) => ({
        name,
        what,
        reply: await tunnel(name, what),
      }))
    );

    const [only] = replies;

    if (replies.length === 1 && only !== undefined) {
      const { name, what, reply } = only;
      const up = answering().find((a) => a.name === name);

      if (reply?.status === 202 && up === undefined) {
        return "a publish that answered 202 left the hostname dead";
      }

      if (reply?.status === 202 && up !== undefined) {
        unguarded.delete(up.hostname);
      }

      if (reply?.status === 204 && (up !== undefined || devboxMade(name))) {
        return "an unpublish that answered 204 left something behind";
      }

      if (what === "publish" && reply?.status === 204) {
        return "a publish answered as an unpublish";
      }
    }

    settle();

    if (others(names) !== before) {
      return "asking for one machine changed another";
    }

    return owned() === theirs ? null : "devbox changed what the owner made";
  };

  const play = async (step: Step) => {
    switch (step.do) {
      case "publish":
      case "unpublish": {
        return await asked(
          [{ name: nameAt(step.machine), what: step.do }],
          step.trouble
        );
      }

      case "both": {
        return await asked(
          step.asks.map((a) => ({ name: nameAt(a.machine), what: a.do })),
          null
        );
      }

      case "connect": {
        const reply = await connect(step.login);

        return reply?.status === 200 ? null : "a good token was not taken";
      }

      case "disconnect": {
        await page("DELETE", "/api/cloudflare");

        return null;
      }

      case "leave": {
        await page("POST", urlOf(nameAt(step.machine), "leave"));

        return null;
      }

      case "join": {
        joined.add(nameAt(step.machine));

        return null;
      }

      case "owner makes": {
        owner.makes(nameAt(step.machine), step.zone);

        return null;
      }

      case "owner deletes": {
        owner.deletes(step.thing, nameAt(step.machine), step.zone);

        return null;
      }

      default: {
        return step satisfies never;
      }
    }
  };

  const remembered = () =>
    Option.match(
      Schema.decodeUnknownOption(
        Schema.fromJsonString(
          Schema.Record(Schema.String, Schema.Struct({ zoneId: Schema.String }))
        )
      )(kv.get("store:tunnels")),
      { onNone: () => [], onSome: (made) => Object.entries(made) }
    );

  const recover = async () => {
    settle();

    for (const name of NAMES) {
      joined.add(name);
    }

    const down = await firstBroken(remembered(), async ([name, { zoneId }]) => {
      await connect(ZONES.findIndex(({ id }) => id === zoneId));
      const reply = await tunnel(name, "unpublish");

      return reply?.status === 204
        ? null
        : "a machine cannot be taken off the internet";
    });

    if (down !== null) {
      return down;
    }

    if (NAMES.some(devboxMade)) {
      return "something devbox made is left after every machine was unpublished";
    }

    await connect(0);

    return await firstBroken(HOSTABLE, async (name) => {
      joined.clear();
      joined.add(name);

      const isTaken = first.records.some(
        (r) => r.name === hostnameOf(name, ZONE.name)
      );

      const up = await tunnel(name, "publish");
      await tunnel(name, "unpublish");

      return up?.status === (isTaken ? 409 : 202)
        ? null
        : "a machine cannot be published again";
    });
  };

  return { play, check, recover };
};

/**
 * Whatever Cloudflare, the machine or the hub does half way, a hostname never answers without its
 * WAF rule or for another machine, the hub shows every machine that is public, nothing the owner
 * made changes, no secret is said, and a later ask finishes the job.
 */
export const cloudflare: Search<Step> = {
  steps: (random) => [
    { do: "connect", login: loginOf(random) },
    ...Array.from({ length: 2 + random.int(10) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
  ],
  broken: async (steps) => {
    const { check, play, recover } = world();

    return (
      (await firstBroken(
        steps,
        async (step) => (await play(step)) ?? (await check())
      )) ?? (await recover())
    );
  },
};
