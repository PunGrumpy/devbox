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

import { answerRequest } from "../../src/hub/api.ts";
import type { Edge } from "../../src/hub/api.ts";
import type { Kv } from "../../src/hub/enroll.ts";
import type { Reply } from "../../src/hub/login.ts";
import { Calls, signerOf } from "../../src/hub/relay.ts";
import type { Line } from "../../src/hub/relay.ts";
import type { Attachment } from "../../src/hub/sample.ts";
import { sealerOf } from "../../src/hub/sealed.ts";
import { hostnameOf, ruleRef, tunnelName } from "../../src/hub/tunnel.ts";
import { SIGNED_IN } from "../support/callers.ts";
import { makeCloudflare, ZONE } from "../support/cloudflare.ts";
import type { FakeCloudflare } from "../support/cloudflare.ts";
import { noDotfiles } from "../support/dotfiles-store.ts";
import { NO_GIVER } from "../support/giving.ts";
import { memoryKv } from "../support/kv.ts";
import { nobody } from "../support/people.ts";
import { noNoticePlaces } from "../support/places.ts";
import { emptyRecord } from "../support/record.ts";
import { NOTHING_SET } from "../support/settings.ts";
import { NO_TOKENS } from "../support/tokens.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const API = "https://api.cloudflare.com/client/v4";
const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const HOSTABLE = ["edge-7", "Edge.7", "edge-8", "東7"] as const;

const NAMES = [...HOSTABLE, "東京", "Edge-7"] as const;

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

const ASKS = ["publish", "unpublish", "take down"] as const;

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
  | { readonly do: "forget"; readonly machine: number }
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
    }
  | {
      readonly do: "owner turns off";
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
  "take down",
  "take down",
  "both",
  "connect",
  "connect",
  "connect",
  "disconnect",
  "leave",
  "forget",
  "forget",
  "join",
  "join",
  "owner makes",
  "owner deletes",
  "owner turns off",
  "owner turns off",
] as const satisfies readonly Step["do"][];

const troubleOf = (random: Random) =>
  random.chance(0.6)
    ? ({ at: random.int(14), how: random.pick(TROUBLES) } satisfies Trouble)
    : null;

const machineOf = (random: Random) => random.pick([0, 0, 0, 1, 1, 2, 3, 4, 5]);

const loginOf = (random: Random) => (random.chance(0.7) ? 0 : 1);

const asking = (what: Ask) => (random: Random) =>
  ({
    do: what,
    machine: machineOf(random),
    trouble: troubleOf(random),
  }) satisfies Step;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  publish: asking("publish"),
  unpublish: asking("unpublish"),
  "take down": asking("take down"),
  both: (random) => {
    const machine = machineOf(random);
    const other = random.chance(0.5) ? machine : machineOf(random);

    return {
      do: "both",
      asks: [machine, other].map((each) => ({
        do: random.pick(ASKS),
        machine: each,
      })),
    };
  },
  connect: (random) => ({ do: "connect", login: loginOf(random) }),
  disconnect: () => ({ do: "disconnect" }),
  leave: (random) => ({ do: "leave", machine: machineOf(random) }),
  forget: (random) => ({ do: "forget", machine: machineOf(random) }),
  join: (random) => ({
    do: "join",
    machine: random.chance(0.7) ? random.pick([1, 5]) : machineOf(random),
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
  "owner turns off": (random) => ({
    do: "owner turns off",
    machine: machineOf(random),
    zone: loginOf(random),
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
    tunnels: Schema.Array(
      Schema.Struct({ name: Schema.String, url: Schema.String })
    ),
    cloudflare: Schema.NullOr(Schema.Struct({ zone: Schema.String })),
  })
);

const machineNamed = (name: string) => name.toLowerCase();

const isSame = (name: string, other: string) =>
  machineNamed(name) === machineNamed(other);

const serviceOf = (name: string) =>
  `http://m-${Buffer.from(machineNamed(name)).toString("hex")}.tail1234.ts.net:3773`;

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

const urlOf = (name: string) => `/api/machines/${encodeURIComponent(name)}`;

const nameAt = (at: number) => NAMES[at] ?? NAMES[0];

const zoneAt = (at: number) => ZONES[at]?.name ?? "";

const thingsFor = (name: string, zone: string) => [
  tunnelName(name),
  hostnameOf(name, zone),
  `${ruleRef(name)} in ${zone}`,
];

interface Asked {
  readonly name: string;
  readonly what: Ask;
  readonly reply: Reply | null;
}

const world = () => {
  const kv = memoryKv();
  const first = makeCloudflare({ zones: [] });

  const second = makeCloudflare({
    zones: [],
    tunnels: first.tunnels,
    ingress: first.ingress,
  });

  const clouds = [first, second] as const;

  const joined = new Map<string, string>(
    ["edge-7", "edge-8", "東7", "東京"].map((name) => [name, name])
  );

  const forgotten = new Set<string>();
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
    (clouds[zone]?.ruleset?.rules ?? []).some(
      (rule) =>
        rule.enabled !== false &&
        rule.action === "block" &&
        [hostname, "/mcp", "/oauth/mcp"].every((part) =>
          rule.expression.includes(`"${part}"`)
        )
    );

  const look = () => {
    const open = new Set(
      answering().flatMap(({ zone, hostname }) =>
        isGuarded(zone, hostname) ? [] : [hostname]
      )
    );

    for (const hostname of unguarded) {
      if (!open.has(hostname)) {
        unguarded.delete(hostname);
      }
    }

    if (open.size > unguarded.size) {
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
      tokens: NO_TOKENS,
      settings: NOTHING_SET,
      attachments: () => [...joined.values()].map(reporting),
      listSkills: () => Effect.void,
      linesOf: (named) => {
        const name = machineNamed(named);
        const line = lines.get(name) ?? lineOf(name);
        lines.set(name, line);

        return joined.has(name) ? [line] : [];
      },
      close: (named) => {
        const name = machineNamed(named);

        if (joined.delete(name)) {
          forgotten.add(name);
        }
      },
      atomically: (write) => write(),
      give: NO_GIVER,
      tunnels: Semaphore.makeUnsafe(1),
      record: emptyRecord(),
      people: nobody(),
      github: Option.none(),
      noticePlaces: noNoticePlaces(),
      dotfiles: noDotfiles(),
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
        ).pipe(Effect.tap(Effect.yieldNow)),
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

    return Schema.decodeUnknownSync(Shown)(String(reply?.body));
  };

  const join = (name: string) => {
    joined.set(machineNamed(name), name);
    forgotten.delete(machineNamed(name));
  };

  const tunnel = async (name: string, what: Ask) =>
    await page(
      what === "publish" ? "POST" : "DELETE",
      what === "take down"
        ? `/api/cloudflare/tunnels/${encodeURIComponent(name)}`
        : `${urlOf(name)}/tunnel`
    );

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

  const things = () => [
    ...live().map((t) => ({ thing: t.name, by: "devbox" })),
    ...clouds.flatMap((cf, i) => [
      ...cf.records.map((r) => ({ thing: r.name, by: r.comment })),
      ...rulesOf(cf).map((r) => ({
        thing: `${r.ref} in ${zoneAt(i)}`,
        by: r.description,
      })),
    ]),
  ];

  const devboxMade = () =>
    things().flatMap(({ thing, by }) => (by === "the owner's" ? [] : [thing]));

  const isLeft = async (name: string) => {
    const made = new Set(devboxMade());
    const { tunnels } = await shown();

    return (
      ZONES.some((zone) =>
        thingsFor(name, zone.name).some((thing) => made.has(thing))
      ) || tunnels.some((t) => isSame(t.name, name))
    );
  };

  const isTwice = () => {
    const made = things().map(({ thing }) => thing);

    return new Set(made).size < made.length;
  };

  const everything = async () => {
    const { tunnels } = await shown();

    return JSON.stringify([
      clouds.map((cf) => [cf.records, rulesOf(cf)]),
      live(),
      [...first.ingress],
      [...running],
      tunnels,
    ]);
  };

  const isRefused = async (name: string) => {
    const { cloudflare: login, tunnels } = await shown();

    if (login === null || !HOSTABLE.some((h) => isSame(h, name))) {
      return true;
    }

    const hostname = hostnameOf(name, login.zone);
    const cf = login.zone === ZONES[1].name ? second : first;

    return (
      tunnels.some(
        (t) => isSame(t.name, name) !== (t.url === `https://${hostname}`)
      ) ||
      [...joined.keys()].some(
        (other) =>
          !isSame(other, name) && hostnameOf(other, login.zone) === hostname
      ) ||
      cf.records.some(
        (r) => r.name === hostname && r.comment === "the owner's"
      ) ||
      rulesOf(cf).some((r) => r.ref === ruleRef(name) && r.enabled === false)
    );
  };

  const owner = {
    makes: (name: string, zone: number) => {
      const cf = clouds[zone];
      const hostname = hostnameOf(name, zoneAt(zone));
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
      const hostname = hostnameOf(name, zoneAt(zone));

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
    turnsOff: (name: string, zone: number) => {
      for (const rule of rulesOf(clouds[zone] ?? first)) {
        if (rule.ref === ruleRef(name)) {
          Object.assign(rule, { enabled: false });
          unguarded.add(hostnameOf(name, zoneAt(zone)));
        }
      }
    },
  };

  const check = async () => {
    look();

    if (broken !== null) {
      return broken;
    }

    if (isTwice()) {
      return "Cloudflare holds a thing devbox made twice";
    }

    if (kv.list("").some(([, text]) => secretIn(text))) {
      return "the hub keeps a secret unsealed";
    }

    const { machines, tunnels } = await shown();

    const listed = new Set(
      tunnels.flatMap(({ name, url }) =>
        thingsFor(name, url.slice(url.indexOf(".") + 1))
      )
    );

    if (devboxMade().some((thing) => !listed.has(thing))) {
      return "the hub does not list something it made at Cloudflare";
    }

    for (const { name, hostname, service } of answering()) {
      if (!joined.has(name) && !forgotten.has(name)) {
        return "a machine left the hub and is still public";
      }

      if (
        joined.has(name) &&
        machines.find((m) => machineNamed(m.name) === name)?.tunnel?.url !==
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

  const isUp = (name: string) =>
    answering().some(({ hostname }) =>
      ZONES.some((zone) => hostname === hostnameOf(name, zone.name))
    );

  const publishedWrongly = (
    { name, reply }: Asked,
    was: { readonly refused: boolean }
  ) => {
    if (reply?.status === 204) {
      return "a publish answered as an unpublish";
    }

    if (reply?.status === 409 && !was.refused) {
      return "a publish that nothing stood in the way of was refused";
    }

    if (reply?.status !== 202) {
      return null;
    }

    if (was.refused) {
      return "a publish the hub should refuse went through";
    }

    return isUp(name)
      ? null
      : "a publish that answered 202 left the hostname dead";
  };

  const takenDownWrongly = async ({ name, what, reply }: Asked) => {
    if (reply?.status !== 204) {
      return null;
    }

    if (isUp(name) || (await isLeft(name))) {
      return "an unpublish that answered 204 left something behind";
    }

    return what === "unpublish" && running.has(machineNamed(name))
      ? "an unpublish that answered 204 left the machine running its tunnel"
      : null;
  };

  const saidWrongly = async (
    replied: Asked,
    was: { readonly all: string; readonly refused: boolean }
  ) => {
    const { name, what, reply } = replied;

    const wrongly =
      what === "publish"
        ? publishedWrongly(replied, was)
        : await takenDownWrongly(replied);

    if (wrongly !== null) {
      return wrongly;
    }

    if (reply?.status === 409 && (await everything()) !== was.all) {
      return "an ask the hub refused changed something";
    }

    if (reply?.status === 202) {
      for (const zone of ZONES) {
        unguarded.delete(hostnameOf(name, zone.name));
      }
    }

    return null;
  };

  const asked = async (
    asks: readonly { readonly name: string; readonly what: Ask }[],
    wrong: Trouble | null
  ) => {
    const names = asks.map(({ name }) => machineNamed(name));
    const before = others(names);
    const all = await everything();
    const refused = await isRefused(asks[0]?.name ?? "");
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

    if (
      wrong === null &&
      replies.some((a) => a.what === "publish" && a.reply?.status === 502)
    ) {
      return "a publish failed though nothing went wrong";
    }

    const [only, other] = replies;

    if (only !== undefined && other === undefined) {
      const wrongly = await saidWrongly(only, { all, refused });

      if (wrongly !== null) {
        return wrongly;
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
      case "unpublish":
      case "take down": {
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
        await page("POST", `${urlOf(nameAt(step.machine))}/leave`);

        return null;
      }

      case "forget": {
        await page("DELETE", urlOf(nameAt(step.machine)));

        return null;
      }

      case "join": {
        join(nameAt(step.machine));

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

      case "owner turns off": {
        owner.turnsOff(nameAt(step.machine), step.zone);

        return null;
      }

      default: {
        return step satisfies never;
      }
    }
  };

  const recover = async () => {
    settle();
    const { tunnels } = await shown();

    const down = await firstBroken(tunnels, async ({ name, url }) => {
      await connect(ZONES.findIndex((zone) => url.endsWith(`.${zone.name}`)));

      const reply = await tunnel(
        name,
        joined.has(machineNamed(name)) ? "unpublish" : "take down"
      );

      return reply?.status === 204
        ? null
        : "a hostname the hub lists cannot be taken down";
    });

    if (down !== null) {
      return down;
    }

    if (devboxMade().length > 0) {
      return "something devbox made is left after every hostname was taken down";
    }

    await connect(0);

    return await firstBroken(HOSTABLE, async (name) => {
      joined.clear();
      join(name);

      const isTaken = first.records.some(
        (r) => r.name === hostnameOf(name, ZONE.name)
      );

      const expected = isTaken ? 409 : 202;
      const up = await tunnel(name, "publish");
      join(name.toUpperCase());
      const again = await tunnel(name.toUpperCase(), "publish");
      await tunnel(name.toUpperCase(), "unpublish");

      if (up?.status !== expected) {
        return "a machine cannot be published again";
      }

      return again?.status === expected && !(await isLeft(name))
        ? null
        : "a machine that joined again in another case is not the same one";
    });
  };

  return { play, check, recover };
};

/**
 * Whatever Cloudflare, the machine or the hub does half way, a hostname never answers without its
 * WAF rule or for another machine, the hub shows every machine that is public and lists all it made
 * until that is deleted, it refuses only what it must and that changes nothing, what the owner made
 * stays as it was, no secret is said, and a later ask finishes the job, whether or not the machine is still there.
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
