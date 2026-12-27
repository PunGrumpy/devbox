import { isDeepStrictEqual } from "node:util";

import type { Answer } from "@devbox/machine/http.ts";
import { Effect, Option, Schema } from "effect";

import { noticePlacesIn, PLAIN, vaultOf } from "../../src/hub/notice-places.ts";
import { recordIn } from "../../src/hub/record.ts";
import { sealerOf } from "../../src/hub/sealed.ts";
import { machineOver, workerOver } from "../support/devboxd.ts";
import { readJson } from "../support/json.ts";
import { databaseOver, fillingSql } from "../support/record.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";
import { until } from "./turns.ts";

const PLACES = "/api/notice-places";
const HANGS_MS = 4000;
const NAMES = ["Team chat", "team CHAT", "Phone"] as const;
const HOSTS = ["hooks.slack.com", "ntfy.sh"] as const;
const STATUSES = [200, 200, 200, 404, null] as const;

type Status = (typeof STATUSES)[number];

type Asked =
  | {
      readonly do: "add";
      readonly name: string;
      readonly host: string;
    }
  | {
      readonly do: "change";
      readonly id: number;
      readonly name: string;
      readonly host: string | null;
    }
  | { readonly do: "test"; readonly id: number }
  | { readonly do: "remove"; readonly id: number };

type Step =
  | Asked
  | { readonly do: "arrive"; readonly back: number; readonly status: Status }
  | { readonly do: "disk"; readonly full: boolean }
  | { readonly do: "restart" };

const DOES = [
  "add",
  "add",
  "change",
  "change",
  "test",
  "test",
  "remove",
  "arrive",
  "arrive",
  "arrive",
  "arrive",
  "arrive",
  "disk",
  "restart",
] as const satisfies readonly Step["do"][];

const idOf = (random: Random) => 1 + random.int(3);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  add: (random) => ({
    do: "add",
    name: random.pick(NAMES),
    host: random.pick(HOSTS),
  }),
  change: (random) => ({
    do: "change",
    id: idOf(random),
    name: random.pick(NAMES),
    host: random.chance(0.7) ? random.pick(HOSTS) : null,
  }),
  test: (random) => ({ do: "test", id: idOf(random) }),
  remove: (random) => ({ do: "remove", id: idOf(random) }),
  arrive: (random) => ({
    do: "arrive",
    back: random.int(3),
    status: random.pick(STATUSES),
  }),
  disk: (random) => ({ do: "disk", full: random.chance(0.4) }),
  restart: () => ({ do: "restart" }),
};

const Listed = Schema.Struct({
  places: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      host: Schema.String,
      last: Schema.NullOr(
        Schema.Struct({ trouble: Schema.NullOr(Schema.String) })
      ),
    })
  ),
});

interface Kept {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly troubled: boolean;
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

const hubOf = ({ over, vault }: (typeof FORMS)[number]) => {
  const { fill, sql } = fillingSql();
  let waiting: Posted[] = [];
  let latest: Flight | null = null;

  const start = () =>
    over({
      noticePlaces: noticePlacesIn(sql, vault),
      record: recordIn(databaseOver(sql)),
      post: () =>
        Effect.promise(async () => {
          const { promise, resolve } = Promise.withResolvers<Status>();
          waiting.push({ flight: latest, answers: resolve });
          const answered = await promise;

          return Option.map(
            Option.fromNullOr(answered),
            (status) => ({ status, body: "" }) satisfies Answer
          );
        }),
    });

  let hub = start();

  return {
    fill,
    restart: () => {
      waiting = [];
      hub = start();
    },
    listed: async () => {
      const { body } = await hub.ask("GET", PLACES);

      return readJson(Listed, String(body)).places.map(
        ({ last, ...place }) => ({
          ...place,
          troubled: last?.trouble !== null,
        })
      );
    },
    ask: async (method: string, pathname: string, body: string) => {
      const flight: Flight = { status: null };
      latest = flight;
      const before = waiting.length;

      void hub.ask(method, pathname, { body }).then(({ status }) => {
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

const isGood = (status: Status) => status === 200;

/**
 * Both hubs answer the same, and keep what their owner saved last of each place, in whatever order
 * its tests end: one that ends late says nothing of an address given since. A disk that is full when
 * a test ends leaves every place as it was, and so does a hub that starts again before it does.
 */
export const places: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 5 + random.int(20) }, () =>
      STEPS[random.pick(DOES)](random)
    ),

  broken: async (steps) => {
    const hubs = FORMS.map(hubOf);
    let kept: readonly Kept[] = [];
    let waiting: { readonly asked: Asked; readonly url: string }[] = [];
    let made = 0;
    let count = 0;
    let isFull = false;

    const keptOf = (asked: Asked) =>
      "id" in asked
        ? kept.find(({ id }) => id === String(asked.id))
        : undefined;

    const blocked = (asked: Asked) => {
      const own = keptOf(asked);

      if ("id" in asked && own === undefined) {
        return 404;
      }

      return "name" in asked &&
        kept.some(
          (place) =>
            place !== own &&
            place.name.toLowerCase() === asked.name.toLowerCase()
        )
        ? 409
        : null;
    };

    const saved = (asked: Asked, url: string | null, status: Status) => {
      const own = keptOf(asked);

      if (asked.do === "add") {
        made += 1;

        return [
          ...kept,
          {
            id: String(made),
            name: asked.name,
            url: url ?? "",
            troubled: false,
          },
        ];
      }

      if (asked.do === "remove") {
        return kept.filter((place) => place !== own);
      }

      if (asked.do === "test") {
        return kept.map((place) =>
          place === own && place.url === url
            ? { ...place, troubled: !isGood(status) }
            : place
        );
      }

      const { name } = asked;

      return kept.map((place) => {
        if (place !== own) {
          return place;
        }

        return url === null
          ? { ...place, name }
          : { ...place, name, url, troubled: false };
      });
    };

    const saves = (asked: Asked, url: string | null, status: Status) => {
      if (asked.do !== "test" && !isGood(status)) {
        return 422;
      }

      const block = blocked(asked);

      if (isFull && (block === null || asked.do === "test")) {
        return 503;
      }

      if (block !== null) {
        return block;
      }

      kept = saved(asked, url, status);

      return 200;
    };

    const starts = (asked: Asked, url: string | null) => {
      if (isFull) {
        return 503;
      }

      const block = blocked(asked);

      if (block !== null) {
        return block;
      }

      if (url === null) {
        return saves(asked, null, 200);
      }

      waiting.push({ asked, url });

      return null;
    };

    const ask = async (asked: Asked) => {
      count += 1;

      const address =
        "host" in asked && asked.host !== null
          ? `https://${asked.host}/made-up-${count}`
          : undefined;

      const body =
        "name" in asked
          ? JSON.stringify({ address, name: asked.name, kinds: ["machines"] })
          : "";

      const got = await Promise.all(
        hubs.map(
          async (hub) => await hub.ask(METHODS[asked.do], pathOf(asked), body)
        )
      );

      const tested = asked.do === "test" ? keptOf(asked)?.url : address;
      const due = starts(asked, tested ?? null);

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

      return got.every((each) => each === due)
        ? null
        : `answered a ${one.asked.do} with another status once its test ended`;
    };

    const look = async () => {
      const seen = await Promise.all(
        hubs.map(async (hub) => await hub.listed())
      );

      const due = kept.map(({ url, ...place }) => ({
        ...place,
        host: new URL(url).host,
      }));

      return seen.every((each) => isDeepStrictEqual(each, due))
        ? null
        : "the places are not what their owner saved last";
    };

    const act = async (step: Step) => {
      switch (step.do) {
        case "arrive": {
          return await arrive(step.back, step.status);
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

          waiting = [];

          return null;
        }

        case "add":
        case "change":
        case "test":
        case "remove": {
          return await ask(step);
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
