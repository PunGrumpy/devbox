import { describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import { Schema } from "effect";

import { historyAfter, marked } from "../src/hub/history.ts";
import type { History } from "../src/hub/history.ts";
import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";

const MINUTE = 60_000;
const T0 = Date.parse("2026-11-30T12:00:30.000Z");

const report = (name: string, load: number) =>
  JSON.stringify({
    name,
    trusts: [],
    kind: "vm",
    vitals: {
      load,
      memory: { used: 5, total: 16 },
      disk: { used: 61, total: 100 },
      cpu: null,
      network: null,
    },
    t3: null,
    platform: null,
    links: [],
    tailnet: null,
  } satisfies Report);

const Samples = Schema.Array(Schema.NullOr(Schema.Number));

const Machines = Schema.Struct({
  history: Schema.Struct({
    mark: Schema.optional(Schema.String),
    samples: Schema.optional(Schema.Number),
    since: Schema.optional(Schema.String),
    states: Schema.Record(Schema.String, Schema.String),
    vitals: Schema.Record(Schema.String, Schema.Struct({ load: Samples })),
  }),
});

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const hubWith = async (name: string) => {
  let clock = T0;
  const hub = durableObject({}, () => clock);
  const cookie = await pageCookie(hub.send);

  const send = async (pathname: string, body?: string) =>
    await hub.send(
      body === undefined ? "GET" : "POST",
      pathname,
      { cookie, origin: ORIGIN },
      body ?? ""
    );

  const made = await send("/api/enroll", JSON.stringify({ name }));
  const { code } = readJson(Code, await made.text());
  const taken = await send("/api/enroll/take", JSON.stringify({ code }));
  const { end } = await hub.dial(readJson(Token, await taken.text()).token);

  return {
    clockAt: (minute: number) => {
      clock = T0 + minute * MINUTE;
    },
    machines: async (since?: string) => {
      const reply = await send(
        since === undefined
          ? "/api/machines"
          : `/api/machines?since=${encodeURIComponent(since)}`
      );

      return readJson(Machines, await reply.text()).history;
    },
    sampleAt: async (minute: number) => {
      clock = T0 + minute * MINUTE;
      end?.say(report(name, minute / 100));
      await hub.ring();
    },
  };
};

describe("a hub asked for the samples after a mark", () => {
  test("sends only those, and the mark to ask after next", async () => {
    const hub = await hubWith("edge-7");
    await hub.sampleAt(1);
    await hub.sampleAt(2);
    const whole = await hub.machines();
    await hub.sampleAt(3);
    await hub.sampleAt(4);
    const newest = await hub.machines(whole.mark);
    const all = await hub.machines();

    expect(whole).not.toHaveProperty("since");
    expect(newest.since).toBe(whole.mark);
    expect(newest.mark).toBe(all.mark);
    expect(newest.samples).toBe(all.samples);
    expect(newest.vitals["edge-7"]?.load).toEqual([3, 4]);
    expect(newest.states["edge-7"]).toBe("11");
    expect(all.vitals["edge-7"]?.load.slice(-4)).toEqual([1, 2, 3, 4]);
  });

  test("sends no sample when it took none since", async () => {
    const hub = await hubWith("edge-7");
    await hub.sampleAt(1);
    const whole = await hub.machines();
    hub.clockAt(1.9);
    const again = await hub.machines(whole.mark);

    expect(again.since).toBe(whole.mark);
    expect(again.states).toEqual({ "edge-7": "" });
    expect(again.vitals["edge-7"]?.load).toEqual([]);
  });

  test("marks nothing while its last minutes are blank, which a clock set back can still fill", async () => {
    const hub = await hubWith("edge-7");
    await hub.sampleAt(1);
    hub.clockAt(4);
    const blank = await hub.machines();
    await hub.sampleAt(3);
    const filled = await hub.machines(blank.mark);

    expect(blank.states["edge-7"]).toEndWith("1  ");
    expect(blank).not.toHaveProperty("mark");
    expect(filled.vitals["edge-7"]?.load.slice(-3)).toEqual([1, null, 3]);
  });

  test("sends all of them for a mark that is not its own", async () => {
    const hub = await hubWith("edge-7");
    await hub.sampleAt(1);
    await hub.sampleAt(2);
    const whole = await hub.machines();
    const [run, taken] = whole.mark?.split(".") ?? [];

    const others = [
      "",
      "what",
      ".",
      `${run}`,
      `${run}.`,
      `1.${taken}`,
      `${run}.${Number(taken) + 1}`,
      `${run}.${Number(taken) - (whole.samples ?? 0)}`,
    ];

    const answers = await Promise.all(others.map(hub.machines));

    expect(answers).toEqual(others.map(() => whole));
  });
});

const four = [4, 5, 6, 7];

const HISTORY: History = {
  sampleSeconds: 60,
  startedAt: "2026-11-30T12:00:30.000Z",
  states: { a: "0110", b: " 111" },
  latency: { a: four, b: [null, 5, 6, 7] },
  vitals: {
    a: { load: four, cpu: four, memory: four, disk: four, network: four },
  },
};

describe("a history cut at a mark", () => {
  test("holds the samples after it, as many of every machine", () => {
    const { states, latency, vitals } = historyAfter(
      marked(HISTORY, 5, 100),
      "5.98"
    );

    expect(states).toEqual({ a: "10", b: "11" });
    expect(latency).toEqual({ a: [6, 7], b: [6, 7] });
    expect(vitals.a?.network).toEqual([6, 7]);
  });

  test("is whole when it was given no mark", () => {
    expect(historyAfter(HISTORY, "5.98")).toEqual(HISTORY);
  });
});
