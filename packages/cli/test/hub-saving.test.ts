import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { Schema } from "effect";

import {
  durableObject,
  eachMinute,
  ORIGIN,
  pageCookie,
} from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";

const MINUTE = 60_000;
const T0 = Date.parse("2026-11-30T12:00:30.000Z");
const DAY = 24 * 60 * MINUTE;
const NEXT_MINUTE = Date.parse("2026-11-30T12:01:00.000Z");
const EVER = Number.MAX_SAFE_INTEGER;

const EDGE_7 = {
  name: "edge-7",
  trusts: [],
  kind: "computer",
  vitals: {
    load: 0.12,
    memory: { used: 5_100_000_000, total: 16_000_000_000 },
    disk: { used: 61, total: 100 },
    cpu: null,
    network: null,
  },
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
} satisfies Report;

const REPORT = JSON.stringify(EDGE_7);

const DEVICE = {
  online: true,
  ip: "100.64.0.8",
  dns: "",
  os: "linux",
  lastSeen: null,
};

const REPORT_WITH_A_PEER = JSON.stringify({
  ...EDGE_7,
  tailnet: {
    self: { ...DEVICE, ip: "100.64.0.7" },
    peers: [{ ...DEVICE, name: "printer" }],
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

interface Posted {
  readonly kind: string | null;
  readonly body: string;
}

const posts: Posted[] = [];

const webhook = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (asked) => {
    posts.push({
      kind: asked.headers.get("devbox-kind"),
      body: await asked.text(),
    });

    return new Response("ok");
  },
});

webhook.unref();

afterAll(() => {
  void webhook.stop(true);
});

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const Shown = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({ name: Schema.String, state: Schema.String })
  ),
});

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const hubAt = (start: number) => {
  let clock = start;
  posts.length = 0;

  const hub = durableObject(
    { DEVBOX_HUB_NOTIFY: `${webhook.url.origin}/hub` },
    () => clock
  );

  const page = async (method: "GET" | "POST", pathname: string, body = "") =>
    await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const joinAs = async (name: string) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));
    const { code } = readJson(Code, await made.text());

    const taken = await hub.send(
      "POST",
      "/api/enroll/take",
      {},
      JSON.stringify({ code })
    );

    const { token } = readJson(Token, await taken.text());
    const { end } = await hub.dial(token);

    if (end === null) {
      throw new Error("the hub took no socket");
    }

    return end;
  };

  const ringAt = async (minute: number) => {
    clock = start + minute * MINUTE;
    await hub.ring();
  };

  const states = async () => {
    const shown = await page("GET", "/api/machines");

    return readJson(Shown, await shown.text()).machines.map(
      ({ name, state }) => `${name} ${state}`
    );
  };

  return { ...hub, joinAs, ringAt, states };
};

const CANNOT_SAVE =
  "The hub cannot save its checks. The page still shows which machines are up, but their history has stopped, and no other notice comes until it can save again.";

describe("a check the hub cannot save", () => {
  test("still sets the next check", async () => {
    const hub = hubAt(T0);
    hub.breaking.puts(EVER);
    await hub.ringAt(0);

    expect(hub.alarmAt()).toBe(NEXT_MINUTE);
  });

  test("leaves the page saying which machines are up", async () => {
    const hub = hubAt(T0);
    const end = await hub.joinAs("edge-7");
    end.say(REPORT);
    hub.breaking.puts(EVER);
    await hub.ringAt(0);

    expect(await hub.states()).toEqual(["edge-7 online"]);
    expect(hub.uncaught).toEqual([]);
  });

  test("is told once, however many checks go on failing", async () => {
    const hub = hubAt(T0);

    await eachMinute(59, async (minute) => {
      if (minute === 30) {
        hub.wake();
      }

      hub.breaking.puts(1);
      await hub.ringAt(minute);
    });

    expect(posts).toEqual([{ kind: "unsaved", body: CANNOT_SAVE }]);
  });

  test("is told once when checks fail on and off", async () => {
    const hub = hubAt(T0);
    hub.breaking.puts(1);
    await hub.ringAt(0);
    await hub.ringAt(1);
    hub.breaking.puts(1);
    await hub.ringAt(2);

    expect(posts).toEqual([{ kind: "unsaved", body: CANNOT_SAVE }]);
  });

  test("is told again when a day of checks has gone through since", async () => {
    const hub = hubAt(T0);
    hub.breaking.puts(1);
    await hub.ringAt(0);
    await hub.ringAt(DAY / MINUTE + 1);
    hub.breaking.puts(1);
    await hub.ringAt(DAY / MINUTE + 2);

    expect(posts).toEqual([
      { kind: "unsaved", body: CANNOT_SAVE },
      { kind: "unsaved", body: CANNOT_SAVE },
    ]);
  });

  test("says each change once on the first check it saves", async () => {
    const hub = hubAt(T0);
    const end = await hub.joinAs("edge-7");
    end.say(REPORT);
    await hub.ringAt(0);
    hub.breaking.puts(EVER);

    await eachMinute(4, async (minute) => {
      await hub.ringAt(minute + 1);
    });

    hub.breaking.puts(0);
    await hub.ringAt(6);
    await hub.ringAt(7);

    expect(posts.map(({ body }) => body)).toEqual([
      CANNOT_SAVE,
      "edge-7 went offline",
    ]);
  });
});

describe("a check whose last write fails", () => {
  test("loses no change it found", async () => {
    const hub = hubAt(T0);
    const end = await hub.joinAs("edge-7");
    end.say(REPORT);
    await hub.ringAt(0);

    await eachMinute(4, async (minute) => {
      hub.breaking.puts(1, 1);
      await hub.ringAt(minute + 1);
    });

    hub.breaking.puts(0);
    await hub.ringAt(6);
    await hub.ringAt(7);

    expect(posts.map(({ body }) => body)).toEqual([
      CANNOT_SAVE,
      "edge-7 went offline",
    ]);
  });
});

describe("an alarm the hub could not set", () => {
  test("ends the check with an error, so Cloudflare rings it again", async () => {
    const hub = hubAt(T0);
    hub.breaking.alarms(1);

    expect(await hub.ringAt(0).catch(() => "rung again")).toBe("rung again");

    await hub.ringAt(0);

    expect(hub.alarmAt()).toBe(NEXT_MINUTE);
  });

  test("comes back when the hub wakes", async () => {
    const hub = hubAt(T0);
    hub.breaking.alarms(EVER);
    await hub.ringAt(0).catch(() => null);
    hub.breaking.alarms(0);
    hub.wake();
    await hub.states();

    expect(hub.alarmAt()).toBe(NEXT_MINUTE);
  });

  test("comes back with the next report", async () => {
    const hub = hubAt(T0);
    const end = await hub.joinAs("edge-7");
    hub.breaking.alarms(EVER);
    await hub.ringAt(0).catch(() => null);

    expect(hub.alarmAt()).toBeNull();

    hub.breaking.alarms(0);
    end.say(REPORT);
    await hub.settle();

    expect(hub.alarmAt()).toBe(NEXT_MINUTE);
  });
});

describe("a report whose devices the hub cannot keep", () => {
  test("keeps its machine online", async () => {
    const hub = hubAt(T0);
    const end = await hub.joinAs("edge-7");
    hub.breaking.puts(EVER);
    end.say(REPORT_WITH_A_PEER);

    expect(end.closing()).toBeNull();
    expect(hub.uncaught).toEqual([]);
    expect(await hub.states()).toEqual(["edge-7 online"]);
  });
});

describe("an inventory the hub cannot keep", () => {
  test("leaves the machine's socket open", async () => {
    const hub = hubAt(T0);
    const end = await hub.joinAs("edge-7");
    end.say(REPORT);
    hub.breaking.puts(EVER);
    end.say(HOST_FRAME);

    expect(end.closing()).toBeNull();
    expect(hub.uncaught).toEqual([]);
  });
});
