import { isDeepStrictEqual } from "node:util";

import { Http } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import { Clock, Effect, Option, Schema } from "effect";

import {
  noticePlacesIn,
  PLAIN,
  tellPlaces,
  vaultOf,
} from "../../src/hub/notice-places.ts";
import { recordIn } from "../../src/hub/record.ts";
import type { Role } from "../../src/hub/roles.ts";
import { sealerOf } from "../../src/hub/sealed.ts";
import { sentence } from "../../src/hub/watch.ts";
import type { Notice } from "../../src/hub/watch.ts";
import { SIGNED_IN } from "../support/callers.ts";
import { machineOver, workerOver } from "../support/devboxd.ts";
import { readJson } from "../support/json.ts";
import { databaseOver, fillingSql } from "../support/record.ts";
import { makeClocks } from "./clocks.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";
import { turn, until } from "./turns.ts";

const PLACES = "/api/notice-places";
const SECRET = "made-up-secret";
const AT = "2026-12-02T10:00:00.000Z";
const MOST = 20;
const HANGS_MS = 4000;

const plain = (text: string) => text;

const SERVICES = [
  {
    service: "slack",
    host: "hooks.slack.com",
    said: (text: string) => JSON.stringify({ text }),
  },
  {
    service: "discord",
    host: "discord.com",
    said: (content: string) => JSON.stringify({ content }),
  },
  { service: "ntfy", host: "ntfy.sh", said: plain },
  { service: "webhook", host: "chat.example.com:8443", said: plain },
] as const;

const serviceAt = (at: number) => SERVICES[at] ?? SERVICES[3];

const GOOD_NAMES = [
  "Team chat",
  "team CHAT",
  "Phone",
  "\u{1F514}",
  "x".repeat(60),
] as const;

const BAD_NAMES = [
  "",
  " Phone",
  "x".repeat(61),
  "a\nb",
  "\u0007",
  "\u0000Phone",
  "Phone\u007F",
] as const;

const KINDS: readonly [readonly string[], ...(readonly string[])[]] = [
  ["machines"],
  ["backups", "services"],
  ["machines", "projects", "backups", "usage", "services", "programs"],
];

const NOTICES = [
  { at: AT, kind: "unsaved" },
  {
    at: AT,
    from: "online",
    kind: "change",
    machine: "edge-7",
    to: "offline",
  },
  {
    at: AT,
    kind: "usage",
    machine: "edge-7",
    percent: 96,
    reading: "disk",
    to: "high",
  },
] as const satisfies readonly Notice[];

const KIND_OF = {
  change: "machines",
  unsaved: null,
  usage: "usage",
} as const satisfies Record<(typeof NOTICES)[number]["kind"], string | null>;

const STATUSES = [200, 204, 302, 404, 500, null] as const;

type Status = (typeof STATUSES)[number];

interface Wanted {
  readonly name: string;
  readonly kinds: readonly string[];
}

type Asked =
  | ({ readonly do: "add"; readonly service: number } & Wanted)
  | ({
      readonly do: "change";
      readonly id: number;
      readonly service: number | null;
    } & Wanted)
  | { readonly do: "test"; readonly id: number }
  | { readonly do: "remove"; readonly id: number };

type Step =
  | (Asked & { readonly role: Role })
  | { readonly do: "arrive"; readonly back: number; readonly status: Status }
  | { readonly do: "fill"; readonly times: number }
  | { readonly do: "meets"; readonly id: number; readonly status: Status }
  | { readonly do: "overtake"; readonly id: number; readonly status: Status }
  | {
      readonly do: "tell";
      readonly notices: readonly number[];
      readonly removing: number | null;
    }
  | { readonly do: "disk"; readonly full: boolean }
  | { readonly do: "restart" };

const DOES = [
  "add",
  "add",
  "add",
  "change",
  "change",
  "test",
  "remove",
  "arrive",
  "arrive",
  "arrive",
  "arrive",
  "arrive",
  "fill",
  "meets",
  "overtake",
  "tell",
  "tell",
  "disk",
  "disk",
  "restart",
] as const satisfies readonly Step["do"][];

const roleOf: (random: Random) => Role = (random) =>
  random.chance(0.85) ? "owner" : random.pick(["viewer", "member"]);

const idOf = (random: Random) => 1 + random.int(3);

const wantedOf = (random: Random) => ({
  name: random.chance(0.9) ? random.pick(GOOD_NAMES) : random.pick(BAD_NAMES),
  kinds: random.pick(KINDS),
});

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  add: (random) => ({
    do: "add",
    role: roleOf(random),
    service: random.int(SERVICES.length),
    ...wantedOf(random),
  }),
  change: (random) => ({
    do: "change",
    role: roleOf(random),
    id: idOf(random),
    service: random.chance(0.6) ? random.int(SERVICES.length) : null,
    ...wantedOf(random),
  }),
  test: (random) => ({ do: "test", role: roleOf(random), id: idOf(random) }),
  remove: (random) => ({
    do: "remove",
    role: roleOf(random),
    id: idOf(random),
  }),
  arrive: (random) => ({
    do: "arrive",
    back: random.int(3),
    status: random.chance(0.7) ? 200 : random.pick(STATUSES),
  }),
  fill: (random) => ({ do: "fill", times: 15 + random.int(6) }),
  meets: (random) => ({
    do: "meets",
    id: idOf(random),
    status: random.pick(STATUSES),
  }),
  overtake: (random) => ({
    do: "overtake",
    id: idOf(random),
    status: random.pick(STATUSES),
  }),
  tell: (random) => ({
    do: "tell",
    notices: NOTICES.flatMap((_, i) => (random.chance(0.6) ? [i] : [])),
    removing: random.chance(0.3) ? idOf(random) : null,
  }),
  disk: (random) => ({ do: "disk", full: random.chance(0.5) }),
  restart: () => ({ do: "restart" }),
};

const Place = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  service: Schema.String,
  host: Schema.String,
  kinds: Schema.Array(Schema.String),
  addedBy: Schema.String,
  last: Schema.NullOr(Schema.Struct({ trouble: Schema.NullOr(Schema.String) })),
});

const Listed = Schema.Struct({ places: Schema.Array(Place) });

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      about: Schema.Struct({ place: Schema.String }),
      outcome: Schema.String,
    })
  ),
});

const isGood = (status: Status) =>
  status !== null && status >= 200 && status < 300;

const urlOf = (service: number, count: number) =>
  `https://${serviceAt(service).host}/${SECRET}-${count}`;

interface Kept extends Wanted {
  readonly id: string;
  readonly service: number;
  readonly url: string;
  readonly troubled: boolean;
}

interface Row {
  readonly action: string;
  readonly place: string;
  outcome: string;
}

interface Waiting {
  readonly asked: Asked;
  readonly url: string;
  readonly row: Row;
}

interface Flight {
  status: number | null;
}

interface Posted {
  readonly flight: Flight | null;
  readonly answers: (status: Status) => void;
}

const FORMS = [
  { over: machineOver, vault: Option.some(PLAIN) },
  {
    over: workerOver,
    vault: vaultOf(sealerOf("made-up-store-key-0123456789-abcdef")),
  },
] as const;

const answerOf = (status: Status) =>
  Option.map(
    Option.fromNullOr(status),
    (answered) => ({ status: answered, body: "" }) satisfies Answer
  );

const hubOf = (
  { over, vault }: (typeof FORMS)[number],
  meets: ReadonlyMap<string, Status>
) => {
  const { fill, sql } = fillingSql();
  let places = noticePlacesIn(sql, vault);
  let waiting: Posted[] = [];
  let latest: Flight | null = null;
  let told: string[] = [];
  let whenTold: (() => Promise<void>) | null = null;
  const replies: string[] = [];

  const post = ((url, { body }) =>
    Effect.promise(async () => {
      if (body.includes("This is a test")) {
        const { promise, resolve } = Promise.withResolvers<Status>();
        waiting.push({ flight: latest, answers: resolve });

        return answerOf(await promise);
      }

      told.push(`${url} ${body}`);
      const first = whenTold;
      whenTold = null;
      await first?.();

      return answerOf(meets.get(url) ?? 200);
    })) satisfies Http["Service"]["post"];

  const start = () =>
    over({ post, noticePlaces: places, record: recordIn(databaseOver(sql)) });

  let hub = start();

  const send = async (
    method: string,
    pathname: string,
    role: Role,
    body: Partial<Wanted & { address: string }> | null = null
  ) => {
    const reply = await hub.ask(method, pathname, {
      caller: { ...SIGNED_IN, role },
      body: body === null ? "" : JSON.stringify(body),
    });

    const text = String(reply.body);
    replies.push(text);

    return { text, status: reply.status };
  };

  const http = {
    post,
    request: () => Effect.succeed(Option.none()),
    fetchText: () => Effect.succeed(Option.none()),
    dial: () => Effect.die("a notice dials nothing"),
  } satisfies Http["Service"];

  return {
    fill,
    replies,
    send,
    waits: () => waiting.length,
    rows: () => JSON.stringify(sql("SELECT * FROM notice_places")),
    restart: () => {
      waiting = [];
      places = noticePlacesIn(sql, vault);
      hub = start();
    },
    ask: async (...asking: Parameters<typeof send>) => {
      const flight: Flight = { status: null };
      latest = flight;
      const before = waiting.length;

      void send(...asking).then(({ status }) => {
        flight.status = status;

        return null;
      });

      await until(
        () => flight.status !== null || waiting.length > before,
        performance.now() + HANGS_MS
      );

      return flight.status;
    },
    arrive: async (at: number, status: Status) => {
      const [posted] = waiting.splice(at, 1);
      posted?.answers(status);
      await until(
        () => posted?.flight?.status !== null,
        performance.now() + HANGS_MS
      );

      return posted?.flight?.status ?? null;
    },
    tell: async (notices: readonly Notice[], first: () => Promise<void>) => {
      const clocks = makeClocks(Date.parse(AT));
      let ended = false;
      told = [];
      whenTold = first;

      void Effect.runPromise(
        tellPlaces(places, notices).pipe(
          Effect.provideService(Http, http),
          Effect.provideService(Clock.Clock, clocks.clock)
        )
      ).then(() => {
        ended = true;

        return null;
      });

      const giveUpAt = performance.now() + HANGS_MS;

      const passing: () => Promise<void> = async () => {
        await clocks.pass(500, async () => {
          await turn();
        });

        if (!ended && performance.now() < giveUpAt) {
          await passing();
        }
      };

      await passing();

      return ended ? told.toSorted() : null;
    },
  };
};

const METHODS = {
  add: "POST",
  change: "PUT",
  remove: "DELETE",
  test: "POST",
} as const satisfies Record<Asked["do"], string>;

const pathOf = (asked: Asked) => {
  if (asked.do === "add") {
    return PLACES;
  }

  return `${PLACES}/${asked.id}${asked.do === "test" ? "/test" : ""}`;
};

const isTaken = (places: readonly Kept[], name: string) =>
  places.some((place) => place.name.toLowerCase() === name.toLowerCase());

const outcomeOf = (status: number) => {
  if (status === 403) {
    return "refused";
  }

  return status >= 300 ? "failed" : "done";
};

/**
 * Both hubs answer the same, and keep what their owner saved last of each place: one a test reached,
 * under a name of its own, at most 20. Each notice goes once to every place that wants its kind, or
 * three times to one that does not take it, which then says so. Only an owner changes any, a full
 * disk leaves everything as it was, and no answer, no row of the record and nothing the hub on
 * Cloudflare stores holds an address. It holds in whatever order the tests end.
 */
export const places: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 5 + random.int(20) }, () =>
      STEPS[random.pick(DOES)](random)
    ),

  broken: async (steps) => {
    const meets = new Map<string, Status>();
    const hubs = FORMS.map((form) => hubOf(form, meets));
    const rows: Row[] = [];
    let kept: readonly Kept[] = [];
    let waiting: Waiting[] = [];
    let made = 0;
    let count = 0;
    let isFull = false;

    const blocked = (asked: Asked) => {
      const others =
        asked.do === "add"
          ? kept
          : kept.filter(({ id }) => id !== String(asked.id));

      if (asked.do === "add" && kept.length >= MOST) {
        return 409;
      }

      if (asked.do !== "add" && others.length === kept.length) {
        return 404;
      }

      return "name" in asked && isTaken(others, asked.name) ? 409 : null;
    };

    const change = (id: number, to: (place: Kept) => Kept) => {
      kept = kept.map((place) => (place.id === String(id) ? to(place) : place));
    };

    const saves = (asked: Asked, url: string | null, status: Status) => {
      if (asked.do !== "test" && !isGood(status)) {
        return 422;
      }

      const block = blocked(asked);

      if (block !== null && !(isFull && asked.do === "test")) {
        return block;
      }

      if (isFull) {
        return 503;
      }

      if (asked.do === "add") {
        made += 1;
        kept = [
          ...kept,
          {
            id: String(made),
            name: asked.name,
            kinds: asked.kinds,
            service: asked.service,
            url: url ?? "",
            troubled: false,
          },
        ];
      } else if (asked.do === "change") {
        const { kinds, name, service } = asked;

        change(asked.id, (place) =>
          service === null || url === null
            ? { ...place, name, kinds }
            : { ...place, name, kinds, service, url, troubled: false }
        );
      } else if (asked.do === "test") {
        change(asked.id, (place) =>
          place.url === url ? { ...place, troubled: !isGood(status) } : place
        );
      } else {
        kept = kept.filter(({ id }) => id !== String(asked.id));
      }

      return 200;
    };

    const ends = (row: Row, status: number) => {
      row.outcome = isFull ? "unknown" : outcomeOf(status);
    };

    const starts = (asked: Asked, role: Role, url: string | null) => {
      if ("name" in asked && BAD_NAMES.some((name) => name === asked.name)) {
        return 400;
      }

      if (isFull) {
        return role === "owner" ? 503 : 403;
      }

      const named =
        "name" in asked
          ? asked.name
          : (kept.find(({ id }) => id === String(asked.id))?.name ??
            String(asked.id));

      const row: Row = {
        action: `${asked.do}-notice-place`,
        place: named,
        outcome: "under-way",
      };

      rows.unshift(row);

      if (role !== "owner") {
        ends(row, 403);

        return 403;
      }

      const block = blocked(asked);

      if (block !== null) {
        ends(row, block);

        return block;
      }

      if (url === null) {
        const status = saves(asked, null, 200);
        ends(row, status);

        return status;
      }

      waiting.push({ asked, row, url });

      return null;
    };

    const ask = async (asked: Asked, role: Role) => {
      let url: string | null = null;

      if ("service" in asked && asked.service !== null) {
        count += 1;
        url = urlOf(asked.service, count);
      }

      const body =
        "name" in asked
          ? {
              name: asked.name,
              kinds: asked.kinds,
              address: url ?? undefined,
            }
          : null;

      const tested =
        asked.do === "test"
          ? (kept.find(({ id }) => id === String(asked.id))?.url ?? null)
          : url;

      const got = await Promise.all(
        hubs.map(
          async (hub) =>
            await hub.ask(METHODS[asked.do], pathOf(asked), role, body)
        )
      );

      const due = starts(asked, role, tested);

      return got.every((status) => status === due)
        ? null
        : `answered a ${asked.do} with another status than it should`;
    };

    const arrive = async (back: number, status: Status) => {
      const at = waiting.length - 1 - back;
      const [one] = at < 0 ? [] : waiting.splice(at, 1);

      if (one === undefined) {
        return null;
      }

      const got = await Promise.all(
        hubs.map(async (hub) => await hub.arrive(at, status))
      );

      const due = saves(one.asked, one.url, status);
      ends(one.row, due);

      return got.every((each) => each === due)
        ? null
        : `answered a ${one.asked.do} with another status once its test ended`;
    };

    const tell = async ({
      notices: which,
      removing,
    }: Extract<Step, { readonly do: "tell" }>) => {
      const notices = NOTICES.filter((_, i) => which.includes(i));
      const due: string[] = [];
      const troubled = new Map<string, boolean>();

      for (const { id, kinds, service, url } of kept) {
        const wanted = notices.filter((notice) => {
          const kind = KIND_OF[notice.kind];

          return kind === null || kinds.includes(kind);
        });

        const good = isGood(meets.get(url) ?? 200);

        for (const notice of wanted) {
          const sent = `${url} ${serviceAt(service).said(sentence(notice))}`;
          due.push(...(good ? [sent] : [sent, sent, sent]));
        }

        if (wanted.length > 0) {
          troubled.set(id, !good);
        }
      }

      const removes = removing !== null && due.length > 0;

      const told = await Promise.all(
        hubs.map(
          async (hub) =>
            await hub.tell(notices, async () => {
              if (removes) {
                await hub.ask("DELETE", `${PLACES}/${removing}`, "owner");
              }
            })
        )
      );

      if (removes) {
        starts({ do: "remove", id: removing }, "owner", null);
      }

      if (!isFull) {
        kept = kept.map((place) => ({
          ...place,
          troubled: troubled.get(place.id) ?? place.troubled,
        }));
      }

      return told.every((each) => isDeepStrictEqual(each, due.toSorted()))
        ? null
        : "did not send each notice to the places that want it, once";
    };

    const look = async () => {
      const seen = await Promise.all(
        hubs.map(async (hub) => {
          const list = await hub.send("GET", PLACES, "viewer");
          const record = await hub.send("GET", "/api/record", "viewer");

          return {
            places: readJson(Listed, list.text).places,
            rows: readJson(Rows, record.text).rows,
          };
        })
      );

      const [one, other] = seen;

      if (!isDeepStrictEqual(one, other)) {
        return "the two hubs do not say the same";
      }

      const shown = one?.places.map(({ last, ...place }) => ({
        ...place,
        troubled: last?.trouble !== null,
      }));

      const due = kept.map(({ id, kinds, name, service, troubled }) => ({
        id,
        name,
        troubled,
        service: serviceAt(service).service,
        host: serviceAt(service).host,
        kinds: [...kinds],
        addedBy: SIGNED_IN.user.login,
      }));

      if (!isDeepStrictEqual(shown, due)) {
        return "the places are not what their owner saved last";
      }

      if (
        !isDeepStrictEqual(
          one?.rows.map(({ about: { place }, action, outcome }) => ({
            action,
            place,
            outcome,
          })),
          rows.slice(0, 100)
        )
      ) {
        return "the record is not what was asked and how it went";
      }

      return hubs.some(({ replies }) =>
        replies.splice(0).some((text) => text.includes(SECRET))
      ) || hubs.at(1)?.rows().includes(SECRET) === true
        ? "gave away an address"
        : null;
    };

    const fills: (times: number) => Promise<string | null> = async (times) =>
      times === 0
        ? null
        : ((await ask(
            {
              do: "add",
              name: `Place ${times}`,
              kinds: KINDS[0],
              service: 3,
            },
            "owner"
          )) ??
          (await arrive(0, 200)) ??
          (await fills(times - 1)));

    const overtake = async (id: number, status: Status) => {
      const before = waiting.length;
      const wrong = await ask({ id, do: "test" }, "owner");
      const place = kept.find((each) => each.id === String(id));

      if (wrong !== null || waiting.length === before || place === undefined) {
        return wrong;
      }

      const { kinds, name } = place;

      return (
        (await ask({ id, kinds, name, do: "change", service: 0 }, "owner")) ??
        (await arrive(0, 200)) ??
        (await arrive(0, status))
      );
    };

    const act = async (step: Step) => {
      switch (step.do) {
        case "arrive": {
          return await arrive(step.back, step.status);
        }

        case "fill": {
          return waiting.length > 0 ? null : await fills(step.times);
        }

        case "meets": {
          const place = kept.find(({ id }) => id === String(step.id));

          if (place !== undefined) {
            meets.set(place.url, step.status);
          }

          return null;
        }

        case "overtake": {
          return await overtake(step.id, step.status);
        }

        case "tell": {
          return await tell(step);
        }

        case "disk": {
          isFull = step.full;

          for (const { fill } of hubs) {
            fill(step.full);
          }

          return null;
        }

        case "restart": {
          for (const { restart } of hubs) {
            restart();
          }

          for (const { row } of waiting) {
            row.outcome = "unknown";
          }

          waiting = [];

          return null;
        }

        case "add":
        case "change":
        case "test":
        case "remove": {
          const { role, ...asked } = step;

          return await ask(asked, role);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    return (
      (await look()) ??
      (await firstBroken(
        steps,
        async (step) => (await act(step)) ?? (await look())
      ))
    );
  },
};
