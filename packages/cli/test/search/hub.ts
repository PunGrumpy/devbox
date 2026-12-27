import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { Effect, Option } from "effect";

import { HISTORY_LIMIT } from "../../src/hub/history.ts";
import { MONTH_LIMIT } from "../../src/hub/month.ts";
import { readIn } from "../../src/hub/saved.ts";
import type { Kept } from "../../src/hub/saved.ts";
import { freePort } from "../../src/machine/proxy.ts";
import { clockAt } from "../support/clock.ts";
import { makeMachine } from "../support/host.ts";
import { start } from "../support/run.ts";
import { nextSaid } from "./said.ts";
import type { Said } from "./said.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PERCENT = 100;
const START = Date.parse("2026-12-02T21:40:10.000Z");
const HERE = "edge-7";
const PEERS = ["edge-8", "edge-9"] as const;
const WEBHOOK = "https://ntfy.example.com/hub";

type Step =
  | { readonly do: "check"; readonly times: number }
  | { readonly do: "sleep"; readonly ms: number }
  | { readonly do: "restart"; readonly ms: number }
  | { readonly do: "peer"; readonly at: number }
  | { readonly do: "load"; readonly percent: number }
  | { readonly do: "webhook" };

const KINDS = [
  "check",
  "check",
  "check",
  "sleep",
  "restart",
  "peer",
  "peer",
  "load",
  "load",
  "webhook",
] as const satisfies readonly Step["do"][];

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  check: (random) => ({ do: "check", times: random.pick([1, 2, 3, 20, 35]) }),
  sleep: (random) => ({
    do: "sleep",
    ms:
      random.pick([2, 12, 45, 480, 1500, 45_000]) * MINUTE +
      random.pick([0, 10, 50]) * SECOND,
  }),
  restart: (random) => ({
    do: "restart",
    ms: random.pick([
      SECOND,
      40 * SECOND,
      65 * SECOND,
      7 * MINUTE,
      50 * MINUTE,
      9 * HOUR,
      23 * HOUR,
      DAY + 5 * MINUTE,
      3 * DAY,
    ]),
  }),
  peer: (random) => ({ do: "peer", at: random.int(PEERS.length) }),
  load: (random) => ({ do: "load", percent: random.int(PERCENT) }),
  webhook: () => ({ do: "webhook" }),
};

interface Check {
  readonly at: number;
  readonly slot: number;
  readonly load: number;
  readonly online: ReadonlyMap<string, boolean>;
}

const iso = (ms: number) => new Date(ms).toISOString();

const minuteOf = (ms: number) => Math.floor(ms / MINUTE);

const hourOf = (ms: number) => Math.floor(ms / HOUR);

const rowOf = (loads: readonly number[]) => ({
  average: Math.round(
    loads.reduce((sum, load) => sum + load, 0) / loads.length
  ),
  peak: Math.max(...loads),
});

const inOrder = (
  a: { readonly since: string; readonly until: string },
  b: { readonly since: string; readonly until: string }
) =>
  Date.parse(a.until) - Date.parse(b.until) ||
  Date.parse(a.since) - Date.parse(b.since);

const nodeOf = (name: string, last: number, online = true) => ({
  HostName: name,
  DNSName: `${name}.tail1234.ts.net.`,
  TailscaleIPs: [`100.64.0.${last}`],
  OS: "linux",
  Online: online,
});

const counted = (n: number, unit: string) =>
  n === 0 ? [] : [`${n} ${unit}${n === 1 ? "" : "s"}`];

const lasted = (ms: number) => {
  const minutes = Math.floor(ms / MINUTE);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return [...counted(hours, "hour"), ...counted(rest, "minute")].join(" ");
};

const dayBroken = ({ history }: Kept, checks: readonly Check[]) => {
  const newest = checks.at(-1)?.slot ?? 0;
  const bySlot = new Map(checks.map((check) => [check.slot, check]));

  const day = Array.from({ length: HISTORY_LIMIT }, (_, i) =>
    bySlot.get(newest - HISTORY_LIMIT + 1 + i)
  );

  const statesOf = (name: string) =>
    day
      .map((check) => {
        if (check === undefined) {
          return " ";
        }

        return check.online.get(name) === false ? "0" : "1";
      })
      .join("")
      .trimStart();

  if (
    [HERE, ...PEERS].some(
      (name) => history?.states[name]?.trimStart() !== statesOf(name)
    )
  ) {
    return "the day is not what the checks found, each at its minute";
  }

  const load = history?.vitals[HERE]?.load ?? [];

  return isDeepStrictEqual(
    [
      ...Array.from({ length: HISTORY_LIMIT - load.length }, () => null),
      ...load,
    ],
    day.map((check) => check?.load ?? null)
  )
    ? null
    : "the load of the day is not what the checks found";
};

const monthBroken = ({ month }: Kept, checks: readonly Check[]) => {
  const newest = hourOf(checks.at(-1)?.at ?? 0);
  const hours = newest - hourOf(checks[0]?.at ?? 0) + 1;
  const rows = month?.vitals[HERE]?.load;
  const length = Math.min(hours, MONTH_LIMIT);
  const byHour = Map.groupBy(checks, ({ at }) => hourOf(at));

  if (rows?.average.length !== length) {
    return "the month is not the hours since the first check";
  }

  for (const [i, average] of rows.average.entries()) {
    const taken = byHour.get(newest - length + 1 + i) ?? [];
    const peak = rows.peak[i] ?? null;

    const extra = taken.filter(
      ({ at }, n) => n > 0 && minuteOf(at) === minuteOf(taken[n - 1]?.at ?? 0)
    ).length;

    const may =
      taken.length === 0
        ? [{ average: null, peak: null }]
        : Array.from(
            { length: Math.min(extra, taken.length - 1) + 1 },
            (_, n) => rowOf(taken.slice(n).map(({ load }) => load))
          );

    if (!may.some((row) => isDeepStrictEqual(row, { average, peak }))) {
      return "an hour of the month is not what its checks found";
    }
  }

  return null;
};

/**
 * The hub on a computer keeps each check at its minute and in its hour, says each change that held
 * once, and holds one outage from when a machine was said to be offline until it was said to be
 * back. It holds however long the computer slept, however often the hub was started again, and while
 * the webhook never answers.
 */
export const hub: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 3 + random.int(12) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),

  broken: async (steps) => {
    const time = clockAt(START);
    const online = new Map<string, boolean>(PEERS.map((name) => [name, true]));
    let load = 0;
    let asked = 0;
    let answers = true;
    const m = makeMachine();
    m.binaries.add("tailscale");
    m.respond = (argv) => {
      if (argv[0] !== "tailscale") {
        return;
      }

      asked += 1;

      return {
        code: 0,
        stdout: JSON.stringify({
          Self: nodeOf(HERE, 7),
          Peer: Object.fromEntries(
            PEERS.map((name, i) => [
              name,
              nodeOf(name, 8 + i, online.get(name)),
            ])
          ),
        }),
        stderr: "",
      };
    };

    const busy = (percent: number) => {
      load = percent;
      m.pages.set(
        "http://100.64.0.7:3782/api/spoke",
        JSON.stringify({
          kind: "computer",
          vitals: {
            load: percent / PERCENT,
            memory: { used: 1, total: 4 },
            disk: { used: 1, total: 4 },
          },
          trusts: [],
        })
      );
    };

    const { post } = m.http;

    const machine = {
      ...m,
      http: {
        ...m.http,
        post: (...sent: Parameters<typeof post>) =>
          answers ? post(...sent) : Effect.andThen(post(...sent), Effect.never),
      },
    };

    let free = await Effect.runPromise(freePort);

    const startOn = (port: number) =>
      start(
        { HOME: m.home, DEVBOX_HUB_NOTIFY: WEBHOOK },
        ["hub", "--port", String(port), "--ui", m.home],
        { machine, clock: time.clock }
      );

    const checks: Check[] = [];
    const said = new Map<string, Said>();
    const ended: { machine: string; since: string; until: string }[] = [];
    const told: string[] = [];
    let dayFrom = 0;

    const changed = (name: string, at: number) => {
      const state = online.get(name) === false ? "offline" : "online";
      const next = nextSaid(said.get(name) ?? null, state, at);
      const { news } = next;
      said.set(name, next.said);

      if (news === null) {
        return;
      }

      if (news.kind === "reminder") {
        told.push(`${name} has been offline for ${lasted(at - news.since)}`);

        return;
      }

      told.push(
        state === "online" ? `${name} is back online` : `${name} went offline`
      );

      if (news.ended !== null) {
        ended.push({ machine: name, since: iso(news.ended), until: iso(at) });
      }
    };

    const seen = (count: number, awake: boolean) => {
      const at = time.now();

      for (let i = 0; i < count; i += 1) {
        const last = checks.at(-1);
        const by = last === undefined ? 1 : minuteOf(at) - minuteOf(last.at);

        if (!awake && last !== undefined && at - last.at >= DAY + MINUTE) {
          said.clear();
          dayFrom = checks.length;
        }

        checks.push({
          at,
          load,
          slot: (last?.slot ?? 0) + Math.max(1, by),
          online: new Map(online),
        });

        for (const name of PEERS) {
          changed(name, at);
        }
      }
    };

    const keptBroken = () => {
      const kept = Option.getOrUndefined(
        readIn(
          readFileSync(
            path.join(m.home, ".local", "state", "devbox", "hub.json"),
            "utf-8"
          ),
          time.now(),
          HISTORY_LIMIT
        )
      );

      if (kept === undefined) {
        return "the hub cannot read what it saved";
      }

      const open = Object.entries(kept.watch?.down ?? {}).map(
        ([name, { since }]) => `${name} ${since}`
      );

      const down = [...said].flatMap(([name, { since }]) =>
        since === null ? [] : [`${name} ${iso(since)}`]
      );

      if (
        !isDeepStrictEqual(open.toSorted(), down.toSorted()) ||
        !isDeepStrictEqual(
          kept.outages,
          ended
            .filter(({ until }) => time.now() - Date.parse(until) <= 30 * DAY)
            .toSorted(inOrder)
        )
      ) {
        return "the outages are not the times a machine was said to be offline";
      }

      if (
        !isDeepStrictEqual(
          m.posts.map(({ body }) => body).toSorted(),
          told.toSorted()
        )
      ) {
        return "a change that held was not said once";
      }

      return (
        dayBroken(kept, checks.slice(dayFrom)) ?? monthBroken(kept, checks)
      );
    };

    const wait = async (ms: number) => {
      const before = asked;
      await time.pass(ms);
      seen(asked - before, true);

      return asked === before ? "the hub stopped checking" : keptBroken();
    };

    const waits: (times: number) => Promise<string | null> = async (times) =>
      times === 0 ? null : ((await wait(MINUTE)) ?? (await waits(times - 1)));

    const listening: () => Promise<ReturnType<typeof start>> = async () => {
      const before = asked;
      const started = startOn(free);
      await time.pass(0);
      seen(asked - before, false);

      if (!started.err().includes("cannot listen on")) {
        return started;
      }

      await started.stop();
      free = await Effect.runPromise(freePort);

      return await listening();
    };

    busy(10);
    let running = await listening();

    const play = async (step: Step) => {
      switch (step.do) {
        case "check": {
          return await waits(step.times);
        }

        case "sleep": {
          return await wait(step.ms);
        }

        case "restart": {
          await running.stop();
          time.skip(step.ms);
          running = await listening();

          return keptBroken();
        }

        case "peer": {
          const name = PEERS[step.at] ?? PEERS[0];
          online.set(name, online.get(name) === false);

          return null;
        }

        case "load": {
          busy(step.percent);

          return null;
        }

        case "webhook": {
          answers = !answers;

          return null;
        }

        default: {
          return step satisfies never;
        }
      }
    };

    try {
      return await firstBroken(steps, play);
    } finally {
      await running.stop();
      rmSync(m.base, { recursive: true, force: true });
    }
  },
};
