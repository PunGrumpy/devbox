import { beforeAll, describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import { Report as ReportFrame } from "@devbox/machine/fleet.ts";
import type { Tailnet } from "@devbox/machine/snapshot.ts";
import { MAX_FRAME_BYTES, MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

import { heard } from "../src/hub/api.ts";
import { served } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";

const NOW = Date.parse("2026-11-30T12:00:30.000Z");

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: null,
  network: null,
};

const peerNames = (count: number, length: number) =>
  Array.from({ length: count }, (_, index) =>
    `${String(index).padStart(3, "0")}${"p".repeat(length)}`.slice(0, length)
  );

const peerAt = (name: string, online = true) =>
  ({
    name,
    online,
    ip: `100.64.${Math.floor(name.length / 2)}.${name.length}`,
    dns: `${name}.tail1234.ts.net`,
    os: "linux",
    lastSeen: null,
  }) satisfies Tailnet & { readonly name: string };

type Device = ReturnType<typeof peerAt>;

const reportWith = (name: string, peers: readonly Device[], from = {}) =>
  ({
    ...from,
    name,
    trusts: [],
    kind: "computer",
    vitals: VITALS,
    t3: null,
    platform: "linux",
    links: [],
    tailnet: { self: peerAt(name), peers },
  }) satisfies Report;

const frameFor = (report: Report) => Schema.encodeSync(ReportFrame)(report);

const DEVBOXD_SAYS = {
  daemon: { version: "0.2.0" },
  workspace: {
    user: "dev",
    heardAt: "2026-11-30T12:00:00.000Z",
    missing: null,
  },
};

const Shown = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({ name: Schema.String, state: Schema.String })
  ),
});

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const hubWithPage = () => {
  const hub = durableObject({}, () => NOW);

  const page = async (method: "GET" | "POST", pathname: string, body = "") =>
    await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const joinAs = async (name: string) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));

    const { code } = readJson(
      Schema.Struct({ code: Schema.String }),
      await made.text()
    );

    const taken = await hub.send(
      "POST",
      "/api/enroll/take",
      {},
      JSON.stringify({ code })
    );

    const { token } = readJson(
      Schema.Struct({ token: Schema.String }),
      await taken.text()
    );

    const { end } = await hub.dial(token);

    if (end === null) {
      throw new Error("the hub took no socket");
    }

    return end;
  };

  const shown = async () => {
    const got = await page("GET", "/api/machines");

    return readJson(Shown, await got.text()).machines;
  };

  return { ...hub, joinAs, shown };
};

describe("a report that lists every device on a tailnet of 300", () => {
  test("brings its machine online and shows the devices beside it", async () => {
    const hub = hubWithPage();
    const end = await hub.joinAs("edge-7");
    const peers = peerNames(299, 12).map((name) => peerAt(name));
    const frame = frameFor(reportWith("edge-7", peers));

    expect(frame.length).toBeGreaterThan(MAX_FRAME_BYTES);
    end.say(frame);

    const machines = await hub.shown();

    expect(end.closing()).toBeNull();
    expect(machines).toHaveLength(300);
    expect(machines.filter(({ state }) => state === "online")).toHaveLength(
      300
    );
    expect(hub.uncaught).toEqual([]);
  });

  test("does the same when devboxd sends it, with the longest names", async () => {
    const hub = hubWithPage();
    const end = await hub.joinAs("edge-7");
    const peers = peerNames(299, 63).map((name) => peerAt(name));
    const frame = frameFor(reportWith("edge-7", peers, DEVBOXD_SAYS));

    expect(frame.length).toBeGreaterThan(MAX_FRAME_BYTES);
    end.say(frame);

    const machines = await hub.shown();

    expect(end.closing()).toBeNull();
    expect(machines).toHaveLength(300);
    expect(hub.uncaught).toEqual([]);
  });
});

describe("a frame that is not a report", () => {
  test("closes the socket it came on when it is longer than a frame", () => {
    const attachment: Attachment = { name: "edge-7", latest: null };

    const answer = JSON.stringify({
      id: "ask-1",
      status: 200,
      body: "a".repeat(MAX_FRAME_BYTES),
    });

    const nonsense = JSON.stringify({ nope: "a".repeat(MAX_FRAME_BYTES) });

    expect(heard(attachment, answer, NOW)).toMatchObject({ code: 1009 });
    expect(heard(attachment, nonsense, NOW)).toMatchObject({ code: 1009 });
  });

  test("is read as it was when it is short enough", () => {
    const attachment: Attachment = { name: "edge-7", latest: null };
    const answer = JSON.stringify({ id: "ask-1", status: 200, body: "ok" });

    expect(heard(attachment, answer, NOW)).toMatchObject({ kind: "answer" });
    expect(heard(attachment, "{}", NOW)).toMatchObject({ code: 1007 });
  });
});

describe("a report longer than the hub reads", () => {
  test("closes its own socket and leaves the others alone", async () => {
    const hub = hubWithPage();
    const quiet = await hub.joinAs("edge-7");
    const loud = await hub.joinAs("edge-8");
    quiet.say(frameFor(reportWith("edge-7", [])));

    const peers = peerNames(4000, 63).map((name) => peerAt(name));
    const frame = frameFor(reportWith("edge-8", peers));

    expect(frame.length).toBeGreaterThan(MAX_HOST_FRAME_BYTES);
    loud.say(frame);

    expect(loud.closing()).toMatchObject({ code: 1009 });
    expect(quiet.closing()).toBeNull();
    const machines = await hub.shown();

    expect(machines.map(({ name }) => name)).toEqual(["edge-7"]);
  });
});

const attachedWith = (name: string, peers: readonly Device[], at: number) =>
  ({
    name,
    latest: { report: reportWith(name, peers), receivedAt: at },
  }) satisfies Attachment;

describe("the devices a report listed", () => {
  test("show on the page beside the machine that listed them", () => {
    const peers = peerNames(3, 12).map((name) => peerAt(name));

    expect(
      served(memoryKv(), [attachedWith("edge-7", peers, NOW)], NOW).machines
    ).toHaveLength(4);
  });
});
