import { z } from "zod";

import type { Machine } from "@/lib/machines";

const loginSchema = z.object({ token: z.string() });

const PORT = Number(process.env.FAKE_HUB_PORT ?? "3780");
const SLOW_MS = 700;
const LINE_MS = 600;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HISTORY = 48;

const HTTP_ACCEPTED = 202;
const HTTP_NOT_FOUND = 404;
const HTTP_UNAUTHORIZED = 401;

let signedIn = process.env.FAKE_HUB_SIGNED_OUT !== "1";

interface FakeRun {
  endedAt: string | null;
  id: string;
  lines: readonly string[];
  startedAt: number;
  what: string;
}

const iso = (at: number) => new Date(at).toISOString();

const started = Math.floor(performance.timeOrigin);

const RUN_LINES = [
  "Reading what the hub asked for",
  "Checking T3 Code",
  "Installing Claude Code",
  "Installing Node.js",
  "Linking the shell files",
  "Restarting t3code.service",
  "Done",
];

const runs = new Map<string, FakeRun[]>([
  [
    "build-2",
    [
      {
        endedAt: iso(started - 40 * MINUTE),
        id: "20261205T080000000Z-aaa",
        lines: RUN_LINES,
        startedAt: started - 42 * MINUTE,
        what: "apply",
      },
    ],
  ],
]);

const tailscale = (ip: string, online = true) => ({
  dns: `${ip.replace("tailscale-ip-", "host-")}.tail1234.ts.net`,
  lastSeen: online ? null : iso(started - 3 * 60 * MINUTE),
  os: "linux",
  ip,
  online,
});

const t3 = (label: string, version: string, latencyMs: number | null) => ({
  environmentId: `env-${label}`,
  link: null,
  url: `https://${label}.tail1234.ts.net`,
  label,
  latencyMs,
  version,
});

const vitals = (load: number, memory: number, disk: number) => ({
  disk: { total: 500e9, used: disk * 1e9 },
  memory: { total: 32e9, used: memory * 1e9 },
  load,
});

const machines = new Map<string, Machine>([
  [
    "edge-7",
    {
      apps: [{ id: "rex", running: true, version: "0.4.0" }],
      chosen: { agents: ["claude", "codex"], apps: ["rex"], tools: ["node"] },
      here: true,
      installed: { agents: ["claude", "codex"], tools: ["node"] },
      kind: "mac",
      name: "edge-7",
      rex: {
        dnsName: null,
        sessions: [
          {
            id: "s1",
            label: "devbox",
            programs: [
              { app: "claude", name: "claude", status: "working" },
              {
                app: "codex",
                block: "Wants to run bun install",
                name: "codex",
                status: "blocked",
              },
            ],
          },
        ],
        startedAt: iso(started - 5 * 60 * MINUTE),
        version: "0.4.0",
      },
      runs: [],
      spoke: "trusted",
      state: "t3",
      t3: t3("edge-7", "0.0.30", 42),
      tailscale: tailscale("tailscale-ip-1"),
      tunnel: null,
      vitals: vitals(0.3, 18, 210),
    },
  ],
  [
    "build-2",
    {
      apps: [],
      chosen: { agents: ["claude"], apps: [], tools: ["node", "go"] },
      here: false,
      installed: { agents: ["claude"], tools: ["node"] },
      kind: "vm",
      name: "build-2",
      rex: null,
      runs: [],
      spoke: "trusted",
      state: "t3",
      t3: t3("build-2", "0.0.28", 118),
      tailscale: tailscale("tailscale-ip-2"),
      tunnel: null,
      vitals: vitals(0.7, 27, 430),
    },
  ],
  [
    "lab-3",
    {
      apps: [],
      chosen: null,
      here: false,
      installed: null,
      kind: "computer",
      name: "lab-3",
      rex: null,
      runs: null,
      spoke: null,
      state: "offline",
      t3: null,
      tailscale: tailscale("tailscale-ip-3", false),
      tunnel: null,
      vitals: null,
    },
  ],
  [
    "win-1",
    {
      apps: [],
      chosen: null,
      here: false,
      installed: null,
      kind: "windows",
      name: "win-1",
      rex: null,
      runs: null,
      spoke: "untrusted",
      state: "online",
      t3: null,
      tailscale: tailscale("tailscale-ip-4"),
      tunnel: null,
      vitals: vitals(0.4, 9, 120),
    },
  ],
]);

const lineOf = (name: string) => {
  const state = machines.get(name)?.state;
  const now = state === "offline" ? "0" : "2";

  return name === "lab-3"
    ? `${"2".repeat(HISTORY - 6)}${"0".repeat(6)}`
    : now.repeat(HISTORY);
};

const runsOf = (name: string, now: number) =>
  (runs.get(name) ?? []).map((run) => {
    const shown = Math.min(
      run.lines.length,
      Math.floor((now - run.startedAt) / LINE_MS)
    );

    const done = shown >= run.lines.length;

    return {
      endedAt: done ? (run.endedAt ?? iso(now)) : null,
      id: run.id,
      startedAt: iso(run.startedAt),
      status: done ? "ok" : "running",
      tail: run.lines.slice(Math.max(0, shown - 3), shown),
      what: run.what,
    };
  });

const snapshot = () => {
  const now = Date.now();

  const list = [...machines.values()].map((machine) =>
    machine.runs === null
      ? machine
      : { ...machine, runs: runsOf(machine.name, now) }
  );

  return {
    cloudflare: null,
    enroll: true,
    generatedAt: iso(now),
    history: {
      latency: {
        "build-2": Array.from({ length: HISTORY }, (_, i) => 100 + (i % 7) * 6),
        "edge-7": Array.from({ length: HISTORY }, (_, i) => 38 + (i % 5) * 2),
      },
      sampleSeconds: 60,
      startedAt: iso(now - HISTORY * MINUTE),
      states: Object.fromEntries(
        [...machines.keys()].map((name) => [name, lineOf(name)])
      ),
    },
    key: null,
    latest: { t3: "0.0.30" },
    machines: list,
    tailscale: true,
  };
};

const later = async (ms = SLOW_MS) => {
  await Bun.sleep(ms);
};

const startRun = (name: string, what: string) => {
  const id = `${iso(Date.now()).replaceAll(/[-:.]/gu, "")}-${what}`;
  const list = runs.get(name) ?? [];

  list.unshift({
    endedAt: null,
    startedAt: Date.now(),
    lines: RUN_LINES,
    id,
    what,
  });
  runs.set(name, list);

  return id;
};

const readLog = (name: string, url: URL) => {
  const run = runs
    .get(name)
    ?.find(({ id }) => id === url.searchParams.get("run"));

  if (run === undefined) {
    return Response.json({ error: "No such run" }, { status: HTTP_NOT_FOUND });
  }

  const from = Number(url.searchParams.get("from") ?? "0");

  const shown = Math.min(
    run.lines.length,
    Math.floor((Date.now() - run.startedAt) / LINE_MS)
  );

  const done = shown >= run.lines.length;

  return Response.json({
    code: done ? 0 : null,
    endedAt: done ? iso(Date.now()) : null,
    lines: run.lines.slice(from, shown),
    live: null,
    more: !done,
    next: shown,
    status: done ? "ok" : "running",
    from,
  });
};

const BOARD = {
  board: "read",
  tasks: [
    {
      channel: "devbox",
      claimedBy: "claude",
      id: "t1",
      state: "claimed",
      text: "Tighten the press state on every button",
    },
  ],
  threads: [
    {
      at: iso(started - 12 * MINUTE),
      by: "claude",
      channel: "devbox",
      id: "m1",
      last: null,
      replies: 2,
      text: "Started on the hub page audit.",
    },
  ],
  v: 1,
};

const machineRoute = async (request: Request, url: URL, parts: string[]) => {
  const [name = "", what = ""] = parts;

  if (!machines.has(name)) {
    return Response.json(
      { error: "No such machine" },
      { status: HTTP_NOT_FOUND }
    );
  }

  if (what === "log") {
    return readLog(name, url);
  }

  if (what === "board") {
    return Response.json(BOARD);
  }

  await later();

  if (what === "apply" || what === "update") {
    return Response.json(
      { run: startRun(name, what) },
      { status: HTTP_ACCEPTED }
    );
  }

  if (what === "leave" || (what === "" && request.method === "DELETE")) {
    machines.delete(name);

    return Response.json({});
  }

  return Response.json(
    { error: "The fake hub does not do that." },
    { status: HTTP_NOT_FOUND }
  );
};

const route = async (request: Request) => {
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean).slice(1);
  const [head = "", ...rest] = parts;

  if (head === "login") {
    if (request.method === "POST") {
      await later();

      const body = loginSchema.safeParse(
        await request.json().catch(() => null)
      );

      signedIn = body.success && body.data.token === "devbox";

      return new Response(null, { status: signedIn ? 204 : HTTP_UNAUTHORIZED });
    }

    return Response.json({ github: false, user: null });
  }

  if (head === "logout") {
    signedIn = false;

    return new Response(null, { status: 204 });
  }

  if (!signedIn) {
    return Response.json({}, { status: HTTP_UNAUTHORIZED });
  }

  if (head === "machines") {
    return rest.length === 0
      ? Response.json(snapshot())
      : await machineRoute(request, url, rest);
  }

  return Response.json({ error: "Not here" }, { status: HTTP_NOT_FOUND });
};

Bun.serve({ fetch: route, hostname: "127.0.0.1", port: PORT });

console.log(`Fake hub on http://127.0.0.1:${PORT}`);
