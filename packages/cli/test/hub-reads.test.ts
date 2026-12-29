import { beforeAll, describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

import {
  enroll,
  listsOnce,
  revoke,
  stillJoined,
  take as joinWith,
} from "../src/hub/enroll.ts";
import {
  durableObject,
  eachMinute,
  ORIGIN,
  pageCookie,
} from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";

const MINUTE = 60_000;
const T0 = Date.parse("2026-11-30T12:00:30.000Z");

const reportOf = (name: string) =>
  JSON.stringify({
    name,
    trusts: [],
    kind: "vm",
    vitals: {
      load: 0.12,
      memory: { used: 5_100_000_000, total: 16_000_000_000 },
      disk: { used: 61, total: 100 },
      cpu: null,
      network: null,
    },
    t3: null,
    platform: null,
    links: [],
    tailnet: null,
    workspace: {
      user: "dev",
      heardAt: "2026-11-30T12:00:00.000Z",
      missing: null,
    },
  } satisfies Report);

const HOST_FRAME = JSON.stringify({
  kind: "host",
  host: {
    root: true,
    disks: [],
    swap: null,
    processes: [],
    services: [],
    ports: [],
    updates: null,
  } satisfies Inventory,
});

const HALF_FRAME = JSON.stringify({ kind: "workspace", workspace: {} });

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const hubAt = () => {
  let clock = T0;
  const hub = durableObject({}, () => clock);

  const page = async (
    method: "DELETE" | "GET" | "POST",
    pathname: string,
    body = ""
  ) => await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const codeFor = async (name: string) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));

    return readJson(Code, await made.text()).code;
  };

  const take = async (asked: {
    readonly code: string;
    readonly replaces?: string;
  }) => await hub.send("POST", "/api/enroll/take", {}, JSON.stringify(asked));

  const joinAs = async (name: string) => {
    const taken = await take({ code: await codeFor(name) });
    const { token } = readJson(Token, await taken.text());
    const { end } = await hub.dial(token);

    if (end === null) {
      throw new Error("the hub took no socket");
    }

    return { end, token };
  };

  const readBy = async (work: () => Promise<Response | null>) => {
    const before = hub.rowsRead();
    await work();

    return hub.rowsRead() - before;
  };

  const ringAt = async (minute: number) => {
    clock = T0 + minute * MINUTE;
    await hub.ring();
  };

  return { ...hub, codeFor, joinAs, page, readBy, ringAt, take };
};

type Machine = Awaited<ReturnType<ReturnType<typeof hubAt>["joinAs"]>>;

const HOURS = 3;

const hubWith = async (machines: number) => {
  const hub = hubAt();

  const joined: Machine[] = [];

  await eachMinute(machines - 1, async (i) => {
    joined.push(await hub.joinAs(`edge-${i}`));
  });

  await eachMinute(HOURS * 60, async (minute) => {
    for (const [i, { end }] of joined.entries()) {
      end.say(reportOf(`edge-${i}`));
    }

    await hub.ringAt(minute);
  });

  for (const { end } of joined) {
    end.say(HOST_FRAME);
    end.say(HALF_FRAME);
  }

  return { ...hub, joined };
};

describe("the rows the hub on Cloudflare reads", () => {
  const MACHINES = 6;
  let hub: Awaited<ReturnType<typeof hubWith>>;

  beforeAll(async () => {
    hub = await hubWith(MACHINES);
  });

  test("are none for an inventory or a workspace's half, however many machines it has", async () => {
    const read = await hub.readBy(async () => {
      hub.joined[0]?.end.say(HOST_FRAME);
      hub.joined[1]?.end.say(HALF_FRAME);
      await hub.settle();

      return null;
    });

    expect(hub.uncaught).toEqual([]);
    expect(read).toBe(0);
  });

  test("are two for each machine when the page asks for them all, and not the join tokens", async () => {
    const few = await hubWith(1);

    const ask = (of: typeof few) => async () =>
      await of.page("GET", "/api/machines");

    const one = await few.readBy(ask(few));
    const all = await hub.readBy(ask(hub));

    expect(all - one).toBe(2 * (MACHINES - 1));
  });

  test("are none for an inventory it passes over, and none for the page to say so, once it has read which it does", async () => {
    const passing = await hubWith(1);
    const [machine] = passing.joined;
    const tooLong = `{"kind":"host"${" ".repeat(MAX_HOST_FRAME_BYTES)}}`;

    const says = (frame: string) => async () => {
      machine?.end.say(frame);
      await passing.settle();

      return null;
    };

    const page = async () => await passing.page("GET", "/api/machines");
    const before = await passing.readBy(page);
    await says(tooLong)();
    await page();

    expect(await passing.readBy(says(tooLong))).toBe(0);
    expect(await passing.readBy(page)).toBe(before);
    expect(passing.keys()).toContain("host-passed-over:edge-0");
  });

  test("leave the day's samples out when the page asks for the projects", async () => {
    const machines = await hub.readBy(
      async () => await hub.page("GET", "/api/machines")
    );

    const projects = await hub.readBy(
      async () => await hub.page("GET", "/api/projects")
    );

    expect(machines - projects).toBe(HOURS + 1);
  });
});

describe("a hub that remembers who holds a join token", () => {
  test("knows none holds one once it is deleted, and who does once it is written", () => {
    const { kv } = listsOnce(memoryKv());
    const machine = [{ name: "edge-7" }];

    const joins = () => {
      joinWith(kv, enroll(kv, "edge-7", T0).code, T0);

      return stillJoined(kv, machine);
    };

    expect(stillJoined(kv, machine)).toEqual([]);
    expect(joins()).toEqual(machine);
    revoke(kv, "edge-7");
    expect(stillJoined(kv, machine)).toEqual([]);
    expect(joins()).toEqual(machine);
  });

  test("keeps nothing more of a machine it forgot, whose socket is still open", async () => {
    const hub = hubAt();
    const { end } = await hub.joinAs("edge-7");
    end.say(HOST_FRAME);
    expect(hub.keys()).toContain("host:edge-7");

    await hub.page("DELETE", "/api/machines/edge-7");
    end.say(HOST_FRAME);

    expect(hub.keys()).not.toContain("host:edge-7");
  });

  test("keeps what a machine sends that joined since", async () => {
    const hub = hubAt();
    const first = await hub.joinAs("edge-7");
    first.end.say(HOST_FRAME);
    const second = await hub.joinAs("edge-8");
    second.end.say(HOST_FRAME);

    expect(hub.keys()).toContain("host:edge-8");
  });

  test.each(Array.from({ length: 12 }, (_, writes) => writes))(
    "still knows a machine whose move to another name was taken back after %d writes",
    async (writes) => {
      const hub = hubAt();
      const { end, token } = await hub.joinAs("edge-7");
      const code = await hub.codeFor("edge-8");

      hub.breaking.puts(1, writes);

      const moved = await hub
        .take({ code, replaces: token })
        .then(({ ok }) => ok)
        .catch(() => false);

      hub.breaking.puts(0);
      end.say(HOST_FRAME);

      expect(hub.keys().includes("host:edge-7")).toBe(!moved);
    }
  );
});
