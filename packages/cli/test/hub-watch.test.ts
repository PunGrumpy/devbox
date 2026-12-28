import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { MachineState, Snapshot } from "@devbox/machine/snapshot.ts";
import { Effect, Option, Schema } from "effect";
import type { Clock } from "effect";

import { HISTORY_LIMIT } from "../src/hub/history.ts";
import { restore, serialize } from "../src/hub/saved.ts";
import { nextWatch, sentence, webhookBody } from "../src/hub/watch.ts";
import type { Watch } from "../src/hub/watch.ts";
import { freePort } from "../src/machine/proxy.ts";
import { clockAt } from "./support/clock.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { poll, start, untilListening } from "./support/run.ts";

const stateFile = (home: string) =>
  path.join(home, ".local", "state", "devbox", "hub.json");

const T0 = "2026-11-27T00:00:00.000Z";

const sample = (states: Record<string, MachineState>) =>
  ({
    generatedAt: T0,
    tailscale: true,
    machines: Object.entries(states).map(([name, state]) => ({
      name,
      state,
      here: false,
      kind: "computer",
      tailscale: null,
      latencyMs: null,
      t3: null,
      vitals: null,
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

const announcedAfterEach = (
  ...samples: readonly Record<string, MachineState>[]
) => {
  let watch: Watch | undefined;

  return samples.map((states) => {
    const next = nextWatch(watch, sample(states));
    ({ watch } = next);

    return next.notices.map(sentence);
  });
};

describe("what the hub announces", () => {
  test("the first sample only sets the baseline", () => {
    expect(announcedAfterEach({ a: "offline", b: "t3" })).toEqual([[]]);
  });

  test("one missed probe is not news", () => {
    expect(
      announcedAfterEach(
        { a: "t3" },
        { a: "offline" },
        { a: "t3" },
        { a: "t3" }
      )
    ).toEqual([[], [], [], []]);
  });

  test("a state that holds for two samples is announced once", () => {
    expect(
      announcedAfterEach(
        { a: "t3" },
        { a: "offline" },
        { a: "offline" },
        { a: "offline" }
      )
    ).toEqual([[], [], ["a went offline"], []]);
  });

  test("a recovery is announced too", () => {
    expect(
      announcedAfterEach(
        { a: "t3" },
        { a: "offline" },
        { a: "offline" },
        { a: "t3" },
        { a: "t3" }
      ).at(-1)
    ).toEqual(["a is back online, and T3 Code answers"]);
  });

  test("T3 Code stopping and answering again have their own words", () => {
    expect(
      announcedAfterEach(
        { a: "t3" },
        { a: "online" },
        { a: "online" },
        { a: "t3" },
        { a: "t3" }
      )
    ).toEqual([
      [],
      [],
      ["T3 Code stopped answering on a"],
      [],
      ["T3 Code answers on a again"],
    ]);
  });

  test("a machine seen later sets its baseline silently, and one that leaves is remembered", () => {
    expect(
      announcedAfterEach(
        { a: "t3" },
        { a: "t3", b: "offline" },
        { b: "offline" },
        { a: "t3" }
      )
    ).toEqual([[], [], [], []]);
  });
});

describe("what a webhook is sent", () => {
  test("Discord and Slack take JSON, and anything else takes the sentence", () => {
    expect(
      webhookBody(
        new URL("https://discord.com/api/webhooks/1/x"),
        "a went offline"
      )
    ).toEqual({
      body: '{"content":"a went offline"}',
      contentType: "application/json",
    });
    expect(
      webhookBody(
        new URL("https://hooks.slack.com/services/x"),
        "a went offline"
      )
    ).toEqual({
      body: '{"text":"a went offline"}',
      contentType: "application/json",
    });
    expect(
      webhookBody(
        new URL("https://ntfy.example.com/machines"),
        "a went offline"
      )
    ).toEqual({
      body: "a went offline",
      contentType: "text/plain; charset=utf-8",
    });
  });
});

const saved = (savedAt: string) =>
  serialize(
    {
      history: {
        sampleSeconds: 60,
        startedAt: T0,
        states: { a: "2222", gone: "1   " },
        latency: {},
        vitals: {},
      },
      watch: { announced: { a: "t3" }, pending: {}, down: {} },
    },
    savedAt
  );

const at = (iso: string) => Date.parse(iso);

describe("what a hub takes over when it starts again", () => {
  test("the time it was down becomes unknown samples", () => {
    const resumed = restore(
      saved(T0),
      at("2026-11-27T00:03:10.000Z"),
      HISTORY_LIMIT
    );

    expect(Option.getOrThrow(resumed).history.states).toEqual({
      a: "2222   ",
      gone: "1      ",
    });
    expect(Option.getOrThrow(resumed).watch.announced).toEqual({ a: "t3" });
  });

  test("a machine whose whole window is unknown is forgotten", () => {
    const resumed = restore(saved(T0), at("2026-11-27T00:03:00.000Z"), 5);
    expect(Option.getOrThrow(resumed).history.states).toEqual({ a: "22   " });
  });

  test("a file a day old, from the future, or broken gives nothing", () => {
    expect(
      Option.isNone(
        restore(saved(T0), at("2026-11-28T00:00:00.000Z"), HISTORY_LIMIT)
      )
    ).toBe(true);
    expect(
      Option.isNone(
        restore(saved(T0), at("2026-11-26T23:00:00.000Z"), HISTORY_LIMIT)
      )
    ).toBe(true);
    expect(Option.isNone(restore("{", at(T0), HISTORY_LIMIT))).toBe(true);
  });
});

const REGISTRY = "https://registry.npmjs.org/t3/nightly";
const RELEASES = "https://api.github.com/repos/pingdotgg/t3os/releases/latest";

const node = (name: string, ip: string) => ({
  HostName: name,
  DNSName: `${name}.tail1234.ts.net.`,
  TailscaleIPs: [ip],
  OS: "linux",
  Online: true,
});

const onlineComputer = (
  peers: Record<string, ReturnType<typeof node>> = {}
) => {
  const m = makeMachine();
  m.binaries.add("tailscale");
  m.respond = (argv) =>
    argv[0] === "tailscale"
      ? {
          code: 0,
          stdout: JSON.stringify({
            Peer: peers,
            Self: node("edge-7", "100.64.0.21"),
          }),
          stderr: "",
        }
      : undefined;
  m.pages.set(REGISTRY, JSON.stringify({ name: "t3", version: "0.3.0" }));

  return m;
};

const Served = Schema.Struct({
  generatedAt: Schema.String,
  latest: Schema.Unknown,
  history: Schema.Struct({ states: Schema.Unknown }),
  machines: Schema.Array(Schema.Unknown),
});

const Saved = Schema.Struct({
  history: Schema.Struct({ states: Schema.Unknown }),
  watch: Schema.Struct({ announced: Schema.Unknown }),
});

const SavedPrograms = Schema.Struct({ programs: Schema.Unknown });

const SavedOutages = Schema.Struct({ outages: Schema.Unknown });

const ServedOutages = Schema.Struct({
  generatedAt: Schema.String,
  outages: Schema.Unknown,
});

const ServedWatched = Schema.Struct({
  generatedAt: Schema.String,
  watched: Schema.Unknown,
});

const running = async (
  m: ReturnType<typeof makeMachine>,
  env: Record<string, string> = {},
  clock?: Clock.Clock
) => {
  const port = await Effect.runPromise(freePort);
  const empty = mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-"));
  const base = `http://127.0.0.1:${port}`;

  const hub = start(
    { HOME: m.home, ...githubSettings(base), ...env },
    ["hub", "--port", String(port), "--ui", empty],
    { clock, machine: m }
  );

  await untilListening(hub);

  const answered = await fetch(`${base}/api/machines`, {
    headers: { cookie: await signedInCookie(base) },
  });

  const text = await answered.text();

  return { hub, text, json: readJson(Served, text) };
};

describe("devbox hub over a restart", () => {
  test("Windows and WSL with the same hostname keep separate links and last answers", async () => {
    const windows = { ...node("desk", "100.64.0.22"), OS: "windows" };

    const wsl = {
      ...node("desk-1", "100.64.0.23"),
      HostName: "desk",
      OS: "windows",
    };

    const peers = { a: windows, b: wsl };
    const m = onlineComputer(peers);

    for (const peer of [windows, wsl]) {
      m.pages.set(
        `http://${peer.TailscaleIPs[0]}:3773/.well-known/t3/environment`,
        JSON.stringify({
          environmentId: peer.DNSName,
          label: "desk",
          platform: { os: peer === windows ? "windows" : "linux" },
        })
      );
    }

    const first = await running(m);
    await first.hub.stop();
    windows.Online = false;
    const second = await running(m);
    await second.hub.stop();

    expect(second.json.machines).toContainEqual(
      expect.objectContaining({
        name: "desk",
        kind: "windows",
        lastHeard: first.json.generatedAt,
      })
    );
    expect(second.json.machines).toContainEqual(
      expect.objectContaining({
        name: "desk-1",
        kind: "wsl",
        state: "t3",
        lastHeard: null,
      })
    );

    Reflect.deleteProperty(peers, "a");
    const third = await running(m);
    await third.hub.stop();
    expect(third.json.machines).toContainEqual(
      expect.objectContaining({ name: "desk-1", kind: "wsl" })
    );
    expect(third.json.machines).not.toContainEqual(
      expect.objectContaining({ name: "desk" })
    );
  });

  test.each(["desk", "work"])(
    "joins a remembered WSL peer to its T3 link labelled %s without Tailscale",
    async (label) => {
      const m = onlineComputer({
        a: { ...node("desk", "100.64.0.22"), OS: "windows" },
      });

      const environmentId = "env-8";
      m.pages.set(
        "http://100.64.0.22:3773/.well-known/t3/environment",
        JSON.stringify({ environmentId, label, platform: { os: "linux" } })
      );
      const first = await running(m);
      await first.hub.stop();
      m.binaries.delete("tailscale");
      m.binaries.add("t3");
      m.respond = (argv) =>
        argv[1] === "environment"
          ? {
              code: 0,
              stdout: JSON.stringify([
                {
                  environmentId,
                  label,
                  urls: [],
                  access: "full-access",
                  expiresAt: T0,
                  status: "reachable",
                },
              ]),
              stderr: "",
            }
          : undefined;
      const linked = await running(m);
      await linked.hub.stop();
      expect(linked.json.machines).toHaveLength(2);
      expect(linked.json.machines).toContainEqual(
        expect.objectContaining({
          name: "desk",
          kind: "wsl",
          state: "t3",
          lastHeard: first.json.generatedAt,
        })
      );
    }
  );

  test("shows remembered peers when Tailscale is unavailable but drops removed peers", async () => {
    const peers = { a: node("edge-8", "100.64.0.22") };
    const m = onlineComputer(peers);
    m.pages.set(
      "http://100.64.0.22:3773/.well-known/t3/environment",
      JSON.stringify({ environmentId: "env-8", label: "edge-8" })
    );
    const first = await running(m);
    await first.hub.stop();
    m.binaries.delete("tailscale");
    const down = await running(m);
    await down.hub.stop();
    expect(down.json.machines).toContainEqual(
      expect.objectContaining({
        name: "edge-8",
        state: "offline",
        lastHeard: first.json.generatedAt,
      })
    );

    m.binaries.add("tailscale");
    Reflect.deleteProperty(peers, "a");
    const removed = await running(m);
    await removed.hub.stop();
    m.binaries.delete("tailscale");
    const again = await running(m);
    await again.hub.stop();
    expect(again.json.machines).toHaveLength(1);
  });

  test("remembers a silent WSL spoke and a T3-only peer, but not a network-only peer", async () => {
    const peer = { ...node("edge-8", "100.64.0.22"), OS: "windows" };
    const t3 = { ...node("edge-10", "100.64.0.24"), OS: "windows" };

    const m = onlineComputer({
      a: peer,
      b: node("edge-9", "100.64.0.23"),
      c: t3,
    });

    const url = "http://100.64.0.24:3773/.well-known/t3/environment";
    const descriptor = { environmentId: "env-10", label: "edge-10" };
    m.pages.set(url, JSON.stringify(descriptor));

    m.pages.set(
      "http://100.64.0.22:3782/api/spoke",
      JSON.stringify({
        kind: "wsl",
        vitals: {
          load: 0.1,
          memory: { used: 1, total: 2 },
          disk: { used: 1, total: 2 },
        },
        trusts: [],
      })
    );

    const first = await running(m);
    await first.hub.stop();
    expect(first.json.machines).toContainEqual(
      expect.objectContaining({
        name: "edge-10",
        state: "t3",
        spoke: null,
        lastHeard: null,
      })
    );
    expect(first.json.machines).toContainEqual(
      expect.objectContaining({
        name: "edge-8",
        spoke: "untrusted",
        lastHeard: null,
      })
    );

    peer.Online = false;
    t3.Online = false;
    const second = await running(m);
    await second.hub.stop();
    expect(second.json.machines).toContainEqual(
      expect.objectContaining({
        name: "edge-10",
        state: "offline",
        kind: "windows",
        lastHeard: first.json.generatedAt,
      })
    );
    expect(second.json.machines).toContainEqual(
      expect.objectContaining({
        name: "edge-8",
        kind: "wsl",
        state: "offline",
        spoke: null,
        lastHeard: first.json.generatedAt,
      })
    );
    expect(second.json.machines).toContainEqual(
      expect.objectContaining({ name: "edge-9", lastHeard: null })
    );

    t3.Online = true;
    m.pages.set(
      url,
      JSON.stringify({ ...descriptor, platform: { os: "linux" } })
    );
    const third = await running(m);
    await third.hub.stop();
    expect(third.json.machines).toContainEqual(
      expect.objectContaining({ name: "edge-10", kind: "wsl", lastHeard: null })
    );
  });

  test("it reports the newest T3 Code and t3os and saves its history", async () => {
    const m = onlineComputer();
    m.answer = (url) =>
      url === RELEASES
        ? { status: 200, headers: {}, body: '{"tag_name":"v0.0.8"}' }
        : undefined;
    const { hub, json } = await running(m);
    await hub.stop();
    expect(json.latest).toEqual({ t3: "0.3.0", t3os: "0.0.8" });
    const file = readJson(Saved, readFileSync(stateFile(m.home), "utf-8"));
    expect(file.history.states).toEqual({ "edge-7": "1" });
    expect(file.watch.announced).toEqual({ "edge-7": "online" });
  });

  test("it carries on from the saved history and announces a change that has now held", async () => {
    const m = onlineComputer();
    mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
    writeFileSync(
      stateFile(m.home),
      serialize(
        {
          history: {
            sampleSeconds: 60,
            startedAt: T0,
            states: { "edge-7": "000" },
            latency: {},
            vitals: {},
          },
          watch: {
            announced: { "edge-7": "offline" },
            pending: { "edge-7": { state: "online", samples: 1 } },
            down: {},
          },
        },
        new Date().toISOString()
      )
    );

    const { hub, json } = await running(m, {
      DEVBOX_HUB_NOTIFY: "https://ntfy.example.com/hub",
    });

    await hub.stop();
    expect(json.history.states).toEqual({ "edge-7": "0001" });
    expect(m.posts).toEqual([
      {
        url: "https://ntfy.example.com/hub",
        body: "edge-7 is back online",
        contentType: "text/plain; charset=utf-8",
      },
    ]);
  });

  test("a webhook that fails is reported without its address, and the hub still answers", async () => {
    const m = onlineComputer();
    m.webhookUp = false;
    mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
    writeFileSync(
      stateFile(m.home),
      serialize(
        {
          history: {
            sampleSeconds: 60,
            startedAt: T0,
            states: {},
            latency: {},
            vitals: {},
          },
          watch: {
            announced: { "edge-7": "offline" },
            pending: { "edge-7": { state: "online", samples: 1 } },
            down: {},
          },
        },
        new Date().toISOString()
      )
    );

    const time = clockAt(Date.now());

    const { hub, json } = await running(
      m,
      { DEVBOX_HUB_NOTIFY: "https://ntfy.example.com/secret" },
      time.clock
    );

    await time.asleepFor(1000);
    time.skip(1000);
    await time.asleepFor(2000);
    time.skip(2000);

    const logged = await poll(
      () =>
        hub.err().includes("a notification could not be sent")
          ? hub.err()
          : undefined,
      60,
      100
    );

    await hub.stop();
    expect(json.machines).toHaveLength(1);
    expect(m.posts).toHaveLength(3);
    expect(logged).toContain("a notification could not be sent");
    expect(logged).not.toContain("ntfy.example.com");
  });

  test("it carries on from the saved programs and announces one that now waits", async () => {
    const m = onlineComputer();
    m.pages.set(
      "http://100.64.0.21:3782/api/spoke",
      JSON.stringify({
        kind: "computer",
        vitals: {
          load: 0.1,
          memory: { used: 1, total: 2 },
          disk: { used: 1, total: 2 },
        },
        trusts: [],
        rex: {
          version: "0.1.0-preview.25",
          startedAt: "2026-11-30T08:00:00.000Z",
          sessions: [
            {
              id: "session:1",
              label: null,
              programs: [
                {
                  block: "block:2",
                  name: "claude",
                  status: "blocked",
                  app: "claude",
                },
              ],
            },
          ],
          address: null,
          dnsName: null,
        },
      })
    );
    mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
    writeFileSync(
      stateFile(m.home),
      serialize(
        {
          history: {
            sampleSeconds: 60,
            startedAt: T0,
            states: {},
            latency: {},
            vitals: {},
          },
          watch: { announced: { "edge-7": "online" }, pending: {}, down: {} },
          programs: { "edge-7": {} },
        },
        new Date().toISOString()
      )
    );

    const { hub } = await running(m, {
      DEVBOX_HUB_NOTIFY: "https://ntfy.example.com/hub",
    });

    await poll(() => (m.posts.length > 0 ? true : undefined), 60, 100);
    await hub.stop();
    expect(m.posts).toEqual([
      {
        url: "https://ntfy.example.com/hub",
        body: "claude on edge-7 is waiting for you",
        contentType: "text/plain; charset=utf-8",
        headers: { "devbox-kind": "program" },
      },
    ]);
    expect(
      readJson(SavedPrograms, readFileSync(stateFile(m.home), "utf-8")).programs
    ).toEqual({ "edge-7": { "session:1/block:2": "blocked" } });
  });

  test("it serves the outages it saved, and ends the one open when the machine is back", async () => {
    const m = onlineComputer();
    const hour = 60 * 60 * 1000;
    const ago = (hours: number) => new Date(Date.now() - hours * hour);
    const downSince = ago(1).toISOString();

    const earlier = {
      machine: "edge-7",
      since: ago(72).toISOString(),
      until: ago(71).toISOString(),
    };

    mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
    writeFileSync(
      stateFile(m.home),
      serialize(
        {
          history: {
            sampleSeconds: 60,
            startedAt: T0,
            states: {},
            latency: {},
            vitals: {},
          },
          watch: {
            announced: { "edge-7": "offline" },
            pending: { "edge-7": { state: "online", samples: 1 } },
            down: { "edge-7": { since: downSince, told: downSince } },
          },
          outages: [earlier],
        },
        new Date().toISOString()
      )
    );

    const { hub, text } = await running(m);
    await hub.stop();
    const json = readJson(ServedOutages, text);

    const ended = [
      { machine: "edge-7", since: downSince, until: json.generatedAt },
      earlier,
    ];

    expect(json.outages).toEqual(ended);
    expect(
      readJson(SavedOutages, readFileSync(stateFile(m.home), "utf-8")).outages
    ).toEqual(ended.toReversed());
  });

  test("it keeps since when it has watched a machine across a restart, and starts watching one it has no time for", async () => {
    const m = onlineComputer();
    const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);

    const savedWith = (watched?: Record<string, string>) =>
      serialize(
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
        new Date().toISOString()
      );

    mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
    writeFileSync(
      stateFile(m.home),
      savedWith({ "edge-7": longAgo.toISOString(), "gone-9": T0 })
    );

    const kept = await running(m);
    await kept.hub.stop();

    expect(readJson(ServedWatched, kept.text).watched).toEqual({
      "edge-7": longAgo.toISOString(),
    });

    writeFileSync(stateFile(m.home), savedWith());

    const fresh = await running(m);
    await fresh.hub.stop();
    const json = readJson(ServedWatched, fresh.text);

    expect(json.watched).toEqual({ "edge-7": json.generatedAt });
  });

  test("it goes on serving the outages of a machine it remembers while Tailscale is unavailable", async () => {
    const m = onlineComputer({ a: node("edge-8", "100.64.0.22") });
    m.pages.set(
      "http://100.64.0.22:3773/.well-known/t3/environment",
      JSON.stringify({ environmentId: "env-8", label: "edge-8" })
    );
    const first = await running(m);
    await first.hub.stop();

    const file = readFileSync(stateFile(m.home), "utf-8");
    const since = first.json.generatedAt;
    const ended = { since, machine: "edge-8", until: since };
    writeFileSync(
      stateFile(m.home),
      file.replace('"outages":[]', `"outages":[${JSON.stringify(ended)}]`)
    );

    m.binaries.delete("tailscale");
    const down = await running(m);
    await down.hub.stop();
    expect(readJson(ServedOutages, down.text).outages).toEqual([ended]);
    expect(readJson(ServedWatched, down.text).watched).toMatchObject({
      "edge-8": since,
    });
  });

  test("it serves no outage of a machine it no longer lists", async () => {
    const m = onlineComputer();
    const hour = 60 * 60 * 1000;
    const ago = (hours: number) => new Date(Date.now() - hours * hour);
    const downSince = ago(1).toISOString();

    mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
    writeFileSync(
      stateFile(m.home),
      serialize(
        {
          history: {
            sampleSeconds: 60,
            startedAt: T0,
            states: {},
            latency: {},
            vitals: {},
          },
          watch: {
            announced: { "edge-7": "online", "gone-9": "offline" },
            pending: {},
            down: { "gone-9": { since: downSince, told: downSince } },
          },
          outages: [
            {
              machine: "gone-9",
              since: ago(72).toISOString(),
              until: ago(71).toISOString(),
            },
          ],
        },
        new Date().toISOString()
      )
    );

    const { hub, text } = await running(m);
    await hub.stop();

    expect(readJson(ServedOutages, text).outages).toEqual([]);
  });

  test("a value that is not a URL sends nothing and says so", async () => {
    const m = onlineComputer();
    const { hub } = await running(m, { DEVBOX_HUB_NOTIFY: "not a url" });
    const logged = hub.err();
    await hub.stop();
    expect(logged).toContain("DEVBOX_HUB_NOTIFY is not a URL");
    expect(m.posts).toEqual([]);
  });
});
