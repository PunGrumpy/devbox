import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type {
  MachineState,
  Snapshot,
  Vitals,
} from "@devbox/machine/snapshot.ts";
import { Effect, Option, Schema } from "effect";

import { databaseFile } from "../src/hub/database-file.ts";
import { HISTORY_LIMIT, nextHistory } from "../src/hub/history.ts";
import { forgetIn, readIn, restore, serialize } from "../src/hub/saved.ts";
import { freePort } from "../src/machine/proxy.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, start, statusOf, untilListening } from "./support/run.ts";

const SNEAKY = `</script><script>alert(1)</script>$&$'`;

const sneakyComputer = () => {
  const m = makeMachine();
  m.binaries.add("tailscale");
  m.binaries.add("t3");
  m.respond = (argv) => {
    if (argv[0] === "tailscale") {
      return {
        code: 0,
        stdout: JSON.stringify({
          Self: {
            HostName: "edge-7",
            DNSName: "edge-7.tail1234.ts.net.",
            TailscaleIPs: ["100.64.0.21"],
            OS: "linux",
            Online: true,
          },
        }),
        stderr: "",
      };
    }

    if (argv[1] === "environment") {
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            environmentId: "env-x",
            label: SNEAKY,
            urls: ["http://laptop-3.tail1234.ts.net:3773/"],
            access: "full-access",
            expiresAt: "2026-12-01T00:00:00.000Z",
            status: "reachable",
          },
        ]),
        stderr: "",
      };
    }
  };

  m.pages.set(
    "http://100.64.0.21:3773/.well-known/t3/environment",
    JSON.stringify({
      environmentId: "env-7",
      label: "edge-7",
      serverVersion: "0.2.0",
    })
  );

  return m;
};

const builtPageBesideSecret = () => {
  const base = mkdtempSync(path.join(tmpdir(), "devbox-hub-"));
  const ui = path.join(base, "out");
  mkdirSync(path.join(ui, "_next/static/chunks"), { recursive: true });
  writeFileSync(
    path.join(ui, "index.html"),
    "<!doctype html><title>devbox hub</title>"
  );
  writeFileSync(path.join(ui, "_next/static/chunks/app.js"), "console.log(1)");
  writeFileSync(path.join(base, "secret.txt"), "outside the page");

  return ui;
};

const historyHome = () => mkdtempSync(path.join(tmpdir(), "devbox-hub-home-"));

const statusOfUnresolvedPath = async (port: number, unresolved: string) => {
  const answered = Promise.withResolvers<number>();

  http
    .get({ port, host: "127.0.0.1", path: unresolved }, (response) => {
      response.resume();
      answered.resolve(response.statusCode ?? 0);
    })
    .on("error", answered.reject);

  return await answered.promise;
};

const Served = Schema.Struct({
  generatedAt: Schema.String,
  tailscale: Schema.Boolean,
  machines: Schema.Array(
    Schema.Struct({ name: Schema.String, state: Schema.String })
  ),
  history: Schema.Unknown,
  latest: Schema.Unknown,
});

const startHub = async () => {
  const m = sneakyComputer();
  const port = await Effect.runPromise(freePort);

  const base = `http://127.0.0.1:${port}`;

  const running = start(
    { HOME: m.home, ...githubSettings(base) },
    ["hub", "--port", String(port), "--ui", builtPageBesideSecret()],
    {
      machine: m,
    }
  );

  await untilListening(running);

  return { m, port, running, owner: { cookie: await signedInCookie(base) } };
};

const started = await startHub();

const blank = (length: number) => {
  const values: (number | null)[] = Array.from({ length }, () => null);

  return values;
};

const unused = (length: number) => ({
  load: blank(length),
  cpu: blank(length),
  memory: blank(length),
  disk: blank(length),
  network: blank(length),
});

describe("devbox hub", () => {
  const { m, port, running, owner } = started;
  const base = `http://127.0.0.1:${port}`;

  afterAll(async () => {
    await running.stop();
  });

  test("logs the URL it listens on", () => {
    expect(running.err()).toContain(`hub: http://127.0.0.1:${port}/`);
  });

  test("/api/machines serves the snapshot with one sample of history", async () => {
    const response = await fetch(`${base}/api/machines`, {
      headers: owner,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
    const json = readJson(Served, await response.text());
    expect(json.tailscale).toBe(true);
    expect(json.machines.map((x) => [x.name, x.state])).toEqual([
      ["edge-7", "t3"],
      [SNEAKY, "t3"],
    ]);
    expect(json.history).toEqual({
      mark: `${Date.parse(json.generatedAt)}.1`,
      sampleSeconds: 60,
      samples: 1,
      startedAt: json.generatedAt,
      states: { "edge-7": "2", [SNEAKY]: "2" },
      latency: { "edge-7": [12], [SNEAKY]: [null] },
      vitals: {
        "edge-7": unused(1),
        [SNEAKY]: unused(1),
      },
    });
    expect(json.latest).toEqual({ t3: null, t3os: null });
  });

  test("/ serves the built page", async () => {
    const response = await fetch(`${base}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8"
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toContain("<title>devbox hub</title>");
  });

  test("a file Next named by its content may be kept for good", async () => {
    const response = await fetch(`${base}/_next/static/chunks/app.js`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/javascript; charset=utf-8"
    );
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable"
    );
    expect(await response.text()).toBe("console.log(1)");
  });

  test("a path cannot climb out of the built page", async () => {
    expect(await statusOfUnresolvedPath(port, "/../secret.txt")).toBe(404);
    expect(await statusOfUnresolvedPath(port, "/%2e%2e/secret.txt")).toBe(404);
    expect(
      await statusOfUnresolvedPath(port, "/_next/..%2f..%2fsecret.txt")
    ).toBe(404);
  });

  test("any other path is 404 and any other method is 405", async () => {
    expect(await statusOf(fetch(`${base}/nope`))).toBe(404);
    const headers = owner;
    expect(await statusOf(fetch(`${base}/api/machines/x`, { headers }))).toBe(
      404
    );
    expect(await statusOf(fetch(`${base}/`, { method: "POST" }))).toBe(405);
    expect(
      await statusOf(
        fetch(`${base}/api/machines`, { method: "DELETE", headers })
      )
    ).toBe(405);
  });

  test("writes who asked for a change in a file of its own, and gives it back", async () => {
    const asked = await fetch(`${base}/api/cloudflare`, {
      method: "DELETE",
      headers: owner,
    });

    const read = await fetch(`${base}/api/record`, { headers: owner });

    expect(await read.json()).toMatchObject({
      next: null,
      rows: [
        {
          action: "disconnect-cloudflare",
          machine: null,
          outcome: asked.ok ? "done" : "failed",
        },
      ],
    });
    expect(existsSync(databaseFile(m.home))).toBe(true);
  });

  test("requests read the last snapshot and never probe", async () => {
    const before = m.fetches.length;
    await fetch(`${base}/api/machines`, { headers: owner });
    await fetch(`${base}/`);
    expect(m.fetches).toHaveLength(before);
  });
});

test("without a built page, / says how to build it and the JSON still answers", async () => {
  const port = await Effect.runPromise(freePort);
  const empty = mkdtempSync(path.join(tmpdir(), "devbox-hub-empty-"));
  const home = historyHome();

  const base = `http://127.0.0.1:${port}`;

  const running = start({ HOME: home, ...githubSettings(base) }, [
    "hub",
    "--port",
    String(port),
    "--ui",
    empty,
  ]);

  await untilListening(running);

  try {
    const page = await fetch(`http://127.0.0.1:${port}/`);
    expect(page.status).toBe(404);
    expect(await page.text()).toContain("bun run build");
    const headers = { cookie: await signedInCookie(base) };
    expect(
      await statusOf(
        fetch(`http://127.0.0.1:${port}/api/machines`, { headers })
      )
    ).toBe(200);
  } finally {
    await running.stop();
  }
});

test("the hub closes its port when stopped", async () => {
  const port = await Effect.runPromise(freePort);
  const home = historyHome();
  const base = `http://127.0.0.1:${port}`;

  const running = start({ HOME: home, ...githubSettings(base) }, [
    "hub",
    "--port",
    String(port),
  ]);

  await untilListening(running);
  const headers = { cookie: await signedInCookie(base) };
  expect(
    await statusOf(fetch(`http://127.0.0.1:${port}/api/machines`, { headers }))
  ).toBe(200);
  await running.stop();
  // oxlint-disable-next-line typescript/await-thenable, typescript/no-confusing-void-expression -- bun-types types rejects matchers as sync, but Bun returns a promise that must be awaited
  await expect(
    fetch(`http://127.0.0.1:${port}/api/machines`)
  ).rejects.toThrow();
});

test("a port in use fails with a hint", async () => {
  const taken = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(""),
  });

  try {
    const r = await devbox({ HOME: historyHome() }, [
      "hub",
      "--port",
      String(taken.port),
    ]);

    expect(r.code).toBe(1);
    expect(r.err).toContain(`cannot listen on 127.0.0.1:${taken.port}`);
    expect(r.err).toContain("--port");
  } finally {
    await taken.stop(true);
  }
});

const GB = 1024 ** 3;

const usage = (
  load: number,
  memory: number,
  disk: number,
  cpu: number | null = null,
  network: Vitals["network"] = null
) =>
  ({
    load,
    cpu,
    network,
    memory: { used: memory * GB, total: 100 * GB },
    disk: { used: disk * GB, total: 100 * GB },
  }) satisfies Vitals;

const sample = (
  generatedAt: string,
  states: Record<string, MachineState>,
  latency: Record<string, number> = {},
  vitals: Record<string, Vitals> = {},
  t3Latency: Record<string, number> = {}
) =>
  ({
    generatedAt,
    tailscale: true,
    machines: Object.entries(states).map(([name, state]) => ({
      name,
      state,
      here: false,
      kind: "computer",
      tailscale: null,
      latencyMs: latency[name] ?? null,
      t3:
        t3Latency[name] === undefined
          ? null
          : {
              environmentId: `env-${name}`,
              label: name,
              version: "0.2.0",
              url: `http://${name}.tail1234.ts.net:3773`,
              latencyMs: t3Latency[name],
              link: null,
            },
      vitals: vitals[name] ?? null,
      spoke: null,
      rex: null,
      apps: [],
      chosen: null,
      installed: null,
      settingUp: false,
      backup: null,
      units: null,
      devbox: null,
      runs: null,
      lastHeard: null,
    })),
  }) satisfies Snapshot;

describe("history", () => {
  const T0 = "2026-11-27T00:00:00.000Z";

  test("starts with one character, rounded latency, usage in whole percents and network in whole kilobytes a second per machine", () => {
    expect(
      nextHistory(
        undefined,
        sample(
          T0,
          { a: "t3", b: "online", c: "offline" },
          { a: 14.6 },
          {
            a: usage(1.234, 41.4, 86.6, 37.6, {
              received: 1_234_000,
              sent: 56_700,
            }),
          }
        )
      )
    ).toEqual({
      sampleSeconds: 60,
      startedAt: T0,
      states: { a: "2", b: "1", c: "0" },
      latency: { a: [15], b: [null], c: [null] },
      vitals: {
        a: {
          load: [123],
          cpu: [38],
          memory: [41],
          disk: [87],
          network: [1291],
        },
        b: unused(1),
        c: unused(1),
      },
    });
  });

  test("keeps the fullest disk its devboxd reports, not the one its spoke reports", () => {
    const taken = sample(T0, { a: "online" }, {}, { a: usage(0.2, 30, 18) });

    const next = nextHistory(undefined, {
      ...taken,
      machines: taken.machines.map((machine) => ({
        ...machine,
        host: {
          disks: [
            {
              mount: "/",
              device: "/dev/sda1",
              fs: "ext4",
              total: 100,
              used: 18,
            },
            {
              mount: "/home/example",
              device: "/dev/sdb1",
              fs: "ext4",
              total: 100,
              used: 95,
            },
            {
              mount: "/media/image",
              device: "/dev/sr0",
              fs: "iso9660",
              total: 100,
              used: 100,
            },
          ],
        },
      })),
    });

    expect(next.vitals.a?.disk).toEqual([95]);
  });

  test("a disk or memory with no size reads as no usage, not zero", () => {
    const next = nextHistory(
      undefined,
      sample(
        T0,
        { a: "online" },
        {},
        {
          a: {
            load: 0.5,
            memory: { used: 0, total: 0 },
            disk: { used: 0, total: 0 },
            cpu: null,
            network: null,
          },
        }
      )
    );

    expect(next.vitals.a).toEqual({
      load: [50],
      cpu: [null],
      memory: [null],
      disk: [null],
      network: [null],
    });
  });

  test("pads a machine seen late with null, and sets null when one is missing from a sample", () => {
    let history = nextHistory(
      undefined,
      sample(T0, { a: "t3", b: "online" }, { a: 10 }, { a: usage(0.2, 30, 60) })
    );

    history = nextHistory(
      history,
      sample("2026-11-27T00:01:00.000Z", { a: "online" })
    );
    history = nextHistory(
      history,
      sample(
        "2026-11-27T00:02:00.000Z",
        { a: "t3", c: "t3" },
        { a: 22, c: 38.2 },
        {
          a: usage(0.4, 31, 60),
          c: usage(0.9, 70, 20, 55, { received: 2000, sent: 499 }),
        }
      )
    );
    expect(history).toEqual({
      sampleSeconds: 60,
      startedAt: T0,
      states: { a: "212", b: "1  ", c: "  2" },
      latency: {
        a: [10, null, 22],
        b: [null, null, null],
        c: [null, null, 38],
      },
      vitals: {
        a: {
          load: [20, null, 40],
          cpu: [null, null, null],
          memory: [30, null, 31],
          disk: [60, null, 60],
          network: [null, null, null],
        },
        b: unused(3),
        c: {
          load: [null, null, 90],
          cpu: [null, null, 55],
          memory: [null, null, 70],
          disk: [null, null, 20],
          network: [null, null, 2],
        },
      },
    });
  });

  test("latency is the machine's own, and T3 Code's answer time never stands in for it", () => {
    expect(
      nextHistory(
        undefined,
        sample(
          T0,
          { a: "t3", b: "online", c: "t3", d: "online" },
          { a: 20.4, b: 31 },
          {},
          { a: 90, c: 70 }
        )
      ).latency
    ).toEqual({ a: [20], b: [31], c: [null], d: [null] });
  });

  test("keeps the newest 1440 samples for states, latency and usage", () => {
    const full = Array.from({ length: HISTORY_LIMIT }, () => 5);

    const next = nextHistory(
      {
        sampleSeconds: 60,
        startedAt: T0,
        states: { a: "0".repeat(HISTORY_LIMIT) },
        latency: { a: full },
        vitals: {
          a: {
            load: full,
            cpu: full,
            memory: full,
            disk: full,
            network: full,
          },
        },
      },
      sample(
        "2026-11-28T00:00:00.000Z",
        { a: "t3" },
        { a: 42 },
        { a: usage(0.1, 42, 43, 44, { received: 30_000, sent: 15_000 }) }
      )
    );

    expect(HISTORY_LIMIT).toBe(1440);
    expect(next.states.a).toBe(`${"0".repeat(1439)}2`);

    for (const [series, newest] of [
      [next.latency.a, 42],
      [next.vitals.a?.load, 10],
      [next.vitals.a?.memory, 42],
      [next.vitals.a?.disk, 43],
      [next.vitals.a?.cpu, 44],
      [next.vitals.a?.network, 45],
    ] as const) {
      expect(series).toHaveLength(HISTORY_LIMIT);
      expect(series?.[0]).toBe(5);
      expect(series?.at(-1)).toBe(newest);
    }
  });

  test("forgets a machine from states, latency and usage once the whole window is blank", () => {
    const old = {
      sampleSeconds: 60,
      startedAt: T0,
      states: {
        a: "2".repeat(HISTORY_LIMIT),
        gone: `1${" ".repeat(HISTORY_LIMIT - 1)}`,
      },
      latency: {
        a: Array.from({ length: HISTORY_LIMIT }, () => 12),
        gone: [18, ...blank(HISTORY_LIMIT - 1)],
      },
      vitals: {
        gone: {
          ...unused(HISTORY_LIMIT),
          load: [50, ...blank(HISTORY_LIMIT - 1)],
        },
      },
    };

    const next = nextHistory(old, sample(T0, { a: "t3" }, { a: 14 }));
    expect(Object.keys(next.states)).toEqual(["a"]);
    expect(Object.keys(next.latency)).toEqual(["a"]);
    expect(Object.keys(next.vitals)).toEqual(["a"]);
  });

  const readKept = (text: string) =>
    Option.getOrThrow(
      readIn(text, Date.parse(T0) + 2 * 24 * 60 * 60 * 1000, HISTORY_LIMIT)
    );

  const saved = () =>
    serialize(
      {
        history: {
          sampleSeconds: 60,
          startedAt: T0,
          states: { a: "2222", gone: "1   " },
          latency: { a: [10, 20, 30, 40], gone: [12, null, null, null] },
          vitals: {
            a: {
              load: [1, 2, 3, 4],
              cpu: [12, null, 30, 31],
              memory: [50, 51, null, 53],
              disk: [80, 80, 81, 81],
              network: [0, 4, 1200, 3],
            },
            gone: { ...unused(4), load: [9, null, null, null] },
          },
        },
        watch: { announced: { a: "t3" }, pending: {}, down: {} },
      },
      T0
    );

  test("fills a restart gap with null and trims to the limit", () => {
    const full = Option.getOrThrow(
      restore(saved(), Date.parse("2026-11-27T00:03:10.000Z"), HISTORY_LIMIT)
    );

    expect(full.history.latency).toEqual({
      a: [10, 20, 30, 40, null, null, null],
      gone: [12, null, null, null, null, null, null],
    });
    expect(full.history.vitals.a).toEqual({
      load: [1, 2, 3, 4, null, null, null],
      cpu: [12, null, 30, 31, null, null, null],
      memory: [50, 51, null, 53, null, null, null],
      disk: [80, 80, 81, 81, null, null, null],
      network: [0, 4, 1200, 3, null, null, null],
    });

    const trimmed = Option.getOrThrow(
      restore(saved(), Date.parse("2026-11-27T00:03:00.000Z"), 5)
    );

    expect(trimmed.history.states).toEqual({ a: "22   " });
    expect(trimmed.history.latency).toEqual({ a: [30, 40, null, null, null] });
    expect(trimmed.history.vitals).toEqual({
      a: {
        load: [3, 4, null, null, null],
        cpu: [30, 31, null, null, null],
        memory: [null, 53, null, null, null],
        disk: [81, 81, null, null, null],
        network: [1200, 3, null, null, null],
      },
    });
  });

  test("keeps the machines it remembers however long ago it was saved, and forgets one without regard to case", () => {
    const edge = { lastHeard: T0, kind: "vm", tailnet: null } as const;

    const text = serialize(
      {
        history: {
          sampleSeconds: 60,
          startedAt: T0,
          states: {},
          latency: {},
          vitals: {},
        },
        watch: { announced: {}, pending: {}, down: {} },
        roster: { "edge-7": edge, "edge-8": edge },
      },
      T0
    );

    const twoDaysOn = Date.parse(T0) + 2 * 24 * 60 * 60 * 1000;
    expect(restore(text, twoDaysOn, HISTORY_LIMIT)).toEqual(Option.none());
    expect(readKept(text).roster).toEqual({ "edge-7": edge, "edge-8": edge });
    expect(
      readKept(Option.getOrThrow(forgetIn(text, "EDGE-7"))).roster
    ).toEqual({ "edge-8": edge });
  });

  test("keeps the ended outages however long ago it was saved, and forgets a machine's without regard to case", () => {
    const edge7 = {
      machine: "edge-7",
      since: "2026-11-26T20:00:00.000Z",
      until: "2026-11-26T21:00:00.000Z",
    };

    const edge8 = {
      machine: "edge-8",
      since: "2026-11-26T22:00:00.000Z",
      until: "2026-11-26T22:30:00.000Z",
    };

    const outages = [edge7, edge8];

    const text = serialize(
      {
        history: {
          sampleSeconds: 60,
          startedAt: T0,
          states: {},
          latency: {},
          vitals: {},
        },
        watch: { announced: {}, pending: {}, down: {} },
        outages,
      },
      T0
    );

    const twoDaysOn = Date.parse(T0) + 2 * 24 * 60 * 60 * 1000;
    expect(restore(text, twoDaysOn, HISTORY_LIMIT)).toEqual(Option.none());
    expect(readKept(text).outages).toEqual(outages);
    expect(
      readKept(Option.getOrThrow(forgetIn(text, "EDGE-7"))).outages
    ).toEqual([edge8]);
  });

  test("reads no outages from a text saved before the hub kept them", () => {
    expect(readKept(saved()).outages).toBeUndefined();
  });

  test("keeps since when each machine was watched however long ago it was saved, and forgets a machine's without regard to case", () => {
    const watched = {
      "edge-7": "2026-10-01T08:00:00.000Z",
      "edge-8": "2026-11-20T09:30:00.000Z",
    };

    const text = serialize(
      {
        history: {
          sampleSeconds: 60,
          startedAt: T0,
          states: {},
          latency: {},
          vitals: {},
        },
        watch: { announced: {}, pending: {}, down: {} },
        watched,
      },
      T0
    );

    const twoDaysOn = Date.parse(T0) + 2 * 24 * 60 * 60 * 1000;
    expect(restore(text, twoDaysOn, HISTORY_LIMIT)).toEqual(Option.none());
    expect(readKept(text).watched).toEqual(watched);
    expect(
      readKept(Option.getOrThrow(forgetIn(text, "EDGE-7"))).watched
    ).toEqual({ "edge-8": "2026-11-20T09:30:00.000Z" });
  });

  test("reads no watched times from a text saved before the hub kept them", () => {
    expect(readKept(saved()).watched).toBeUndefined();
  });

  test("a forgotten machine leaves no usage behind", () => {
    const text = Option.getOrThrow(forgetIn(saved(), "GONE"));

    const resumed = Option.getOrThrow(
      restore(text, Date.parse("2026-11-27T00:00:30.000Z"), HISTORY_LIMIT)
    );

    expect(Object.keys(resumed.history.vitals)).toEqual(["a"]);
    expect(Object.keys(resumed.history.latency)).toEqual(["a"]);
  });

  test("restores an older state file without latency or usage and aligns on the next sample", () => {
    const legacy = JSON.stringify({
      savedAt: T0,
      history: { sampleSeconds: 60, startedAt: T0, states: { a: "22" } },
      watch: { announced: { a: "t3" }, pending: {}, down: {} },
    });

    const resumed = Option.getOrThrow(
      restore(legacy, Date.parse("2026-11-27T00:02:00.000Z"), HISTORY_LIMIT)
    );

    expect(resumed.history.states).toEqual({ a: "22  " });
    expect(resumed.history.latency).toEqual({});
    expect(resumed.history.vitals).toEqual({});

    const next = nextHistory(
      resumed.history,
      sample(
        "2026-11-27T00:02:00.000Z",
        { a: "t3" },
        { a: 27 },
        { a: usage(0.3, 40, 50) }
      )
    );

    expect(next.states).toEqual({ a: "22  2" });
    expect(next.latency).toEqual({ a: [null, null, null, null, 27] });
    expect(next.vitals).toEqual({
      a: {
        load: [null, null, null, null, 30],
        cpu: blank(5),
        memory: [null, null, null, null, 40],
        disk: [null, null, null, null, 50],
        network: blank(5),
      },
    });
  });

  test("restores a state file saved before CPU and network, with none of either for its samples", () => {
    const before = JSON.stringify({
      savedAt: T0,
      history: {
        sampleSeconds: 60,
        startedAt: T0,
        states: { a: "22" },
        latency: { a: [10, 11] },
        vitals: { a: { load: [5, 6], memory: [40, 41], disk: [70, 70] } },
      },
      watch: { announced: { a: "t3" }, pending: {}, down: {} },
    });

    const resumed = Option.getOrThrow(
      restore(before, Date.parse("2026-11-27T00:01:00.000Z"), HISTORY_LIMIT)
    );

    const next = nextHistory(
      resumed.history,
      sample(
        "2026-11-27T00:01:00.000Z",
        { a: "t3" },
        { a: 12 },
        { a: usage(0.07, 42, 70, 9, { received: 7000, sent: 1000 }) }
      )
    );

    expect(next.vitals).toEqual({
      a: {
        load: [5, 6, null, 7],
        cpu: [null, null, null, 9],
        memory: [40, 41, null, 42],
        disk: [70, 70, null, 70],
        network: [null, null, null, 8],
      },
    });
  });
});
