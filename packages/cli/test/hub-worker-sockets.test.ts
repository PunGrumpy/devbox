import { beforeAll, describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { fingerprint, publicKeyOf } from "@devbox/machine/signed.ts";
import { MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

import {
  durableObject,
  ORIGIN,
  pageCookie,
  spokeAt,
} from "./support/durable-object.ts";
import type { MachineEnd } from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";

const HUB_KEY = dashedHubKey();
const PUBLIC_KEY = publicKeyOf(HUB_KEY);

const SECRETS = {
  HUB_KEY: HUB_KEY.export({ format: "pem", type: "pkcs8" }),
};

const reportWith = (load: number, system = "linux") =>
  JSON.stringify({
    name: "edge-7",
    trusts: [fingerprint(PUBLIC_KEY)],
    kind: "computer",
    vitals: {
      load,
      memory: { used: 5_100_000_000, total: 16_000_000_000 },
      disk: { used: 61, total: 100 },
      cpu: null,
      network: null,
    },
    t3: null,
    platform: system,
    links: [],
    tailnet: null,
  } satisfies Report);

const hostFrame = (root: boolean, name = "") =>
  JSON.stringify({
    kind: "host",
    host: {
      root,
      disks: [],
      swap: null,
      processes: [{ name, pid: 1, user: "root", cpu: 0, memory: 0 }],
      services: [],
      ports: [],
      updates: null,
    } satisfies Inventory,
  });

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const Shown = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      state: Schema.String,
      vitals: Schema.NullOr(Schema.Struct({ load: Schema.Number })),
      host: Schema.optional(Schema.Struct({ root: Schema.Boolean })),
      hostPassedOver: Schema.optional(Schema.String),
    })
  ),
});

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const hubWithPage = (now?: () => number) => {
  const hub = durableObject(SECRETS, now);

  const page = async (
    method: "DELETE" | "GET" | "POST",
    pathname: string,
    body = ""
  ) => await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const joinAs = async (name: string) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));
    const { code } = readJson(Code, await made.text());

    const taken = await hub.send(
      "POST",
      "/api/enroll/take",
      {},
      JSON.stringify({ code })
    );

    return readJson(Token, await taken.text()).token;
  };

  const dial = async (token: string) => {
    const { end } = await hub.dial(token);

    if (end === null) {
      throw new Error("the hub took no socket");
    }

    return end;
  };

  const shown = async () => {
    const r = await page("GET", "/api/machines");

    return readJson(Shown, await r.text()).machines;
  };

  const rows = async () => {
    const machines = await shown();

    return machines.map(({ name, state, vitals, host }) => ({
      name,
      state,
      load: vitals?.load ?? null,
      root: host?.root ?? null,
    }));
  };

  const update = async (name: string, end: MachineEnd) => {
    const spoke = spokeAt(end, () => [PUBLIC_KEY]);

    const answering = setInterval(() => {
      spoke.answer();
    }, 1);

    const { status } = await page("POST", `/api/machines/${name}/update`);
    clearInterval(answering);

    return status;
  };

  return {
    ...hub,
    rowsWritten: hub.rows,
    page,
    joinAs,
    dial,
    shown,
    rows,
    update,
  };
};

describe("a socket the hub closed whose machine has yet to answer the close", () => {
  test("is not the one the hub asks, once the machine dialed again", async () => {
    const hub = hubWithPage();
    const token = await hub.joinAs("edge-7");
    const before = await hub.dial(token);
    before.say(reportWith(0.1));
    const after = await hub.dial(token);
    after.say(reportWith(0.2));

    expect(before.closing()).toMatchObject({ code: 4000 });
    expect(await hub.update("edge-7", after)).toBe(202);
  });

  test("changes nothing with what it still sends", async () => {
    const hub = hubWithPage();
    const token = await hub.joinAs("edge-7");
    const before = await hub.dial(token);
    const after = await hub.dial(token);
    after.say(reportWith(0.2));
    after.say(hostFrame(true));

    before.say(reportWith(0.1));
    before.say(hostFrame(false));

    expect(await hub.rows()).toEqual([
      { name: "edge-7", state: "online", load: 0.2, root: true },
    ]);
    expect(hub.uncaught).toEqual([]);
  });

  test("says nothing of the machine that joined under its name after it was removed", async () => {
    const hub = hubWithPage();
    const removed = await hub.dial(await hub.joinAs("edge-7"));
    removed.say(reportWith(0.1));
    await hub.page("DELETE", "/api/machines/edge-7");
    await hub.joinAs("edge-7");

    expect(await hub.rows()).toEqual([]);

    removed.say(reportWith(0.1));
    removed.say(hostFrame(false));

    expect(await hub.rows()).toEqual([]);
  });
});

describe("a request to a machine", () => {
  test("ends when the hub closes the socket it went to, whatever the hub closed it for", async () => {
    const hub = hubWithPage();
    const end = await hub.dial(await hub.joinAs("edge-7"));
    end.say(reportWith(0.1));
    const sent = end.heard.length;

    const asked = hub.page("POST", "/api/machines/edge-7/update");

    const breaking = setInterval(() => {
      if (end.heard.length > sent) {
        end.say(new ArrayBuffer(8));
      }
    }, 1);

    const { status } = await asked;
    clearInterval(breaking);

    expect(end.closing()).toMatchObject({ code: 1003 });
    expect(status).toBe(502);
  });
});

describe("a report the hub can read and not keep on the socket", () => {
  test("ends that socket with the reason, and leaves the machine's place and every other machine as they were", async () => {
    const hub = hubWithPage();
    const token = await hub.joinAs("edge-7");
    const end = await hub.dial(token);
    const other = await hub.dial(await hub.joinAs("edge-8"));
    other.say(reportWith(0.2));

    end.say(reportWith(0.1, `\u2714${"x".repeat(9000)}`));

    expect(hub.uncaught).toEqual([]);
    expect(end.closing()).toEqual({
      code: 1009,
      reason: "A frame is not that long.",
    });
    expect(other.closing()).toBeNull();
    expect(await hub.rows()).toMatchObject([{ name: "edge-8", load: 0.2 }]);

    const again = await hub.dial(token);
    again.say(reportWith(0.1));
    expect(await hub.rows()).toHaveLength(2);
  });
});

describe("a request with no login", () => {
  test("whose body goes on past the limit is refused at the limit, not once it has all been read", async () => {
    const chunks = 64;
    let given = 0;

    const body = new ReadableStream<Uint8Array>({
      pull: (stream) => {
        given += 1;
        stream.enqueue(new Uint8Array(1024 * 1024));

        if (given === chunks) {
          stream.close();
        }
      },
    });

    const refused = await durableObject().fetch(
      new Request(`${ORIGIN}/api/enroll/take`, { method: "POST", body })
    );

    expect(refused.status).toBe(413);
    expect(given).toBeLessThan(chunks / 8);
  });
});

describe("an inventory longer than the hub reads", () => {
  test("is written down once, outlasts the hub's sleep, and is done with at the first one it reads", async () => {
    const start = Date.now();
    let minute = 0;
    const hub = hubWithPage(() => start + minute * 60_000);
    const end = await hub.dial(await hub.joinAs("edge-7"));
    const tooLong = hostFrame(true, "x".repeat(MAX_HOST_FRAME_BYTES));

    const written = (frame: string) => {
      const before = hub.rowsWritten();
      end.say(frame);
      minute += 1;

      return hub.rowsWritten() - before;
    };

    const told = async () => {
      end.say(reportWith(0.1));
      await hub.settle();
      const [machine] = await hub.shown();

      return machine?.hostPassedOver;
    };

    end.say(reportWith(0.1));
    await hub.settle();
    expect(written(hostFrame(true))).toBe(1);
    expect(await told()).toBeUndefined();

    const since = new Date(start + minute * 60_000).toISOString();
    expect([tooLong, tooLong, tooLong].map(written)).toEqual([1, 0, 0]);
    hub.wake();
    expect(written(tooLong)).toBe(0);
    expect(await told()).toBe(since);
    expect(end.closing()).toBeNull();

    expect([hostFrame(true), hostFrame(true)].map(written)).toEqual([2, 1]);
    expect(await told()).toBeUndefined();
    expect(hub.uncaught).toEqual([]);
  });
});
