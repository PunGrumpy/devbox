import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { hubJoinFile, joinHub } from "@devbox/daemon/dial.ts";
import {
  daemonConfigFile,
  daemonJoinFile,
} from "@devbox/machine/daemon-config.ts";
import { Http } from "@devbox/machine/http.ts";
import { Inventory } from "@devbox/machine/inventory.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import {
  Daemon,
  Devbox,
  Run,
  WorkspaceStatus,
} from "@devbox/machine/vitals.ts";
import {
  HEARD,
  HostFrame,
  MAX_ATTACHMENT_BYTES,
  MAX_HOST_FRAME_BYTES,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import type { WorkspaceHalf } from "@devbox/machine/wire.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Option, Schema } from "effect";

import daemonPackage from "../../daemon/package.json" with { type: "json" };
import { HALF_TOO_LONG } from "../src/hub/api.ts";
import {
  ANSWER_HEADERS,
  HEADERS_FILE,
  pageHeaders,
} from "../src/hub/headers.ts";
import { freePort } from "../src/machine/proxy.ts";
import { driveDotfiles, refuseDotfiles } from "./support/dotfiles-smoke.ts";
import {
  SIGN_IN_SECRETS,
  signedInCookie,
  STRANGER_ID,
} from "./support/github.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import {
  check,
  DEVBOXD,
  exitUnlessBuilt,
  joinCode,
  postJson,
  ROOT,
  startWorker,
} from "./support/local-worker.ts";
import { textOf } from "./support/run.ts";
import { madeOnPage } from "./support/tokens.ts";

const CLI = path.join(ROOT, "packages/cli/src/cli.ts");
const NO_T3 = "/bin/false";
const PORT = await Effect.runPromise(freePort);
const BASE = `http://127.0.0.1:${PORT}`;
const PRIVATE_KEY = dashedHubKey();
const PEM = PRIVATE_KEY.export({ format: "pem", type: "pkcs8" });
const HUB_KEY = publicKeyOf(PRIVATE_KEY);
const NEWEST_T3 = "0.0.99-nightly.20261130";
const NEWEST_T3OS = "0.0.99";

const PEM_BODY = PEM.split("\n")
  .filter((line) => line !== "" && !line.startsWith("-----"))
  .join("");

const PAIR_TOKEN = "made-up-pair-token";
const T3_URL = "https://t3-smoke.example.com";

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: 23.5,
  network: { received: 48_000, sent: 3200 },
};

const REPORT = JSON.stringify({
  name: "edge-7",
  kind: "computer",
  vitals: VITALS,
  hubMs: 7,
  trusts: [],
  t3: null,
  platform: "linux",
  links: [],
  tailnet: {
    self: {
      ip: "100.64.0.21",
      dns: "edge-7.tail1234.ts.net",
      os: "linux",
      online: true,
      lastSeen: null,
    },
    peers: [],
  },
});

const HOST = {
  root: true,
  disks: [
    {
      mount: "/",
      device: "/dev/vda1",
      fs: "ext4",
      total: 100_000_000_000,
      used: 61_000_000_000,
    },
  ],
  swap: null,
  processes: Array.from({ length: 300 }, (_, i) => ({
    pid: 1000 + i,
    user: i % 3 === 0 ? "root" : "edge",
    name: `worker-${i}`,
    cpu: (i % 17) * 0.5,
    memory: 40_000_000 + i * 1024,
  })),
  services: Array.from({ length: 60 }, (_, i) => ({
    unit: `service-${i}.service`,
    description: `Made-up service ${i}`,
    active: "active",
    sub: "running",
    since: "2026-11-18T09:00:00.000Z",
    restarts: 0,
  })),
  ports: [{ protocol: "tcp", address: "*", port: 22, process: "sshd" }],
  updates: {
    pending: 12,
    security: 3,
    rebootRequired: false,
    checkedAt: "2026-11-30T11:00:00.000Z",
  },
} satisfies Inventory;

const HOST_FRAME = Schema.encodeSync(HostFrame)({ kind: "host", host: HOST });

const Bytes = Schema.Struct({ bytes: Schema.Number });

const ServedHost = Schema.Struct({
  ...Inventory.fields,
  receivedAt: Schema.String,
});

const Snapshot = Schema.Struct({
  key: Schema.NullOr(Schema.String),
  latest: Schema.Struct({
    t3: Schema.NullOr(Schema.String),
    t3os: Schema.NullOr(Schema.String),
  }),
  enroll: Schema.Boolean,
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      host: Schema.optional(ServedHost),
      daemon: Schema.optional(Daemon),
      workspace: Schema.optional(WorkspaceStatus),
      half: Schema.optional(
        Schema.Struct({
          receivedAt: Schema.NullOr(Schema.String),
          passedOver: Schema.NullOr(Schema.String),
        })
      ),
      devbox: Schema.optional(Schema.NullOr(Devbox)),
      state: Schema.String,
      lastHeard: Schema.NullOr(Schema.String),
      latencyMs: Schema.NullOr(Schema.Number),
      spoke: Schema.NullOr(Schema.String),
      chosen: Schema.NullOr(
        Schema.Struct({
          agents: Schema.Array(Schema.String),
          apps: Schema.Array(Schema.String),
          tools: Schema.Array(Schema.String),
        })
      ),
      installed: Schema.NullOr(
        Schema.Struct({
          agents: Schema.Array(Schema.String),
          tools: Schema.Array(Schema.String),
        })
      ),
      runs: Schema.NullOr(Schema.Array(Run)),
      vitals: Schema.NullOr(
        Schema.Struct({
          load: Schema.Number,
          memory: Schema.Struct({ used: Schema.Number, total: Schema.Number }),
          disk: Schema.Struct({ used: Schema.Number, total: Schema.Number }),
          cpu: Schema.NullOr(Schema.Number),
          network: Schema.NullOr(
            Schema.Struct({ received: Schema.Number, sent: Schema.Number })
          ),
          bootedAt: Schema.optional(Schema.NullOr(Schema.String)),
        })
      ),
    })
  ),
  history: Schema.Struct({
    states: Schema.Record(Schema.String, Schema.String),
  }),
  watched: Schema.Record(Schema.String, Schema.String),
});

const Month = Schema.Struct({
  hourAt: Schema.String,
  vitals: Schema.Record(
    Schema.String,
    Schema.Struct({
      load: Schema.Struct({
        average: Schema.Array(Schema.NullOr(Schema.Number)),
      }),
    })
  ),
});

const post = async (
  pathname: string,
  body: Readonly<Record<string, string | readonly string[]>>,
  cookie = ""
) => await postJson(BASE, pathname, body, cookie);

const machinesWith = async (cookie: string) =>
  readJson(
    Snapshot,
    await textOf(fetch(`${BASE}/api/machines`, { headers: { cookie } }))
  );

const open = async (token: string) => {
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}/api/spoke`, {
    headers: { authorization: `Bearer ${token}` },
  });

  const { promise, resolve, reject } = Promise.withResolvers<WebSocket>();
  socket.addEventListener("open", () => {
    resolve(socket);
  });
  socket.addEventListener("error", () => {
    reject(new Error("the socket did not open"));
  });

  return await promise;
};

const firstFrameOn = async (socket: WebSocket) => {
  const { promise, resolve } = Promise.withResolvers<unknown>();
  socket.addEventListener(
    "message",
    (event) => {
      resolve(event.data);
    },
    { once: true }
  );

  return await promise;
};

const closeCodeOf = async (socket: WebSocket) => {
  const { promise, resolve } = Promise.withResolvers<number>();
  socket.addEventListener("close", (event) => {
    resolve(event.code);
  });

  return await promise;
};

const untilSampled: (
  cookie: string,
  rounds: number
) => Promise<string | undefined> = async (cookie, rounds) => {
  const { history } = await machinesWith(cookie);
  const states = history.states["edge-7"];

  if (states !== undefined || rounds <= 1) {
    return states;
  }

  await Bun.sleep(2000);

  return await untilSampled(cookie, rounds - 1);
};

const untilNewest: (
  cookie: string,
  rounds: number
) => Promise<(typeof Snapshot.Type)["latest"]> = async (cookie, rounds) => {
  const { latest } = await machinesWith(cookie);

  if ((latest.t3 !== null && latest.t3os !== null) || rounds <= 1) {
    return latest;
  }

  await Bun.sleep(1000);

  return await untilNewest(cookie, rounds - 1);
};

const untilSilent: (
  cookie: string,
  name: string,
  rounds: number
) => Promise<(typeof Snapshot.Type)["machines"][number] | undefined> = async (
  cookie,
  name,
  rounds
) => {
  const { machines } = await machinesWith(cookie);
  const found = machines.find((m) => m.name === name);

  if ((found !== undefined && found.lastHeard !== null) || rounds <= 1) {
    return found;
  }

  await Bun.sleep(250);

  return await untilSilent(cookie, name, rounds - 1);
};

const untilHost: (
  cookie: string,
  rounds: number
) => Promise<typeof ServedHost.Type | undefined> = async (cookie, rounds) => {
  const { machines } = await machinesWith(cookie);
  const host = machines.find((m) => m.name === "edge-7")?.host;

  if (host !== undefined || rounds <= 1) {
    return host;
  }

  await Bun.sleep(250);

  return await untilHost(cookie, rounds - 1);
};

const sameHost = (served: typeof ServedHost.Type | undefined) => {
  if (served === undefined) {
    return false;
  }

  const { receivedAt, ...host } = served;

  return JSON.stringify(host) === JSON.stringify(HOST);
};

const sendHost = async (socket: WebSocket, cookie: string) => {
  check(
    new TextEncoder().encode(HOST_FRAME).length > MAX_ATTACHMENT_BYTES,
    "the host frame is longer than a socket's attachment holds"
  );

  const sentAt = Date.now();
  socket.send(HOST_FRAME);
  const host = await untilHost(cookie, 40);

  check(
    sameHost(host) && Date.parse(host?.receivedAt ?? "") >= sentAt - 1000,
    "GET /api/machines serves edge-7's host whole, with when the Worker received it",
    JSON.stringify(host)?.slice(0, 200)
  );

  return host?.receivedAt;
};

const saidBy = (answer: Response, headers: Readonly<Record<string, string>>) =>
  Object.entries(headers).every(
    ([name, value]) => answer.headers.get(name) === value
  );

const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>(?<code>.*?)<\/script>/gsu;

const isEachNamed = (html: string, policy: string) => {
  const scripts = [...html.matchAll(INLINE_SCRIPT)].map(
    ({ groups }) => groups?.code ?? ""
  );

  return (
    scripts.length > 0 &&
    scripts.every((code) =>
      policy.includes(
        `'sha256-${createHash("sha256").update(code).digest("base64")}'`
      )
    )
  );
};

const drivePage = async () => {
  const headers = pageHeaders(
    readFileSync(path.join(ROOT, "apps/hub/out", HEADERS_FILE), "utf-8")
  );

  const page = await fetch(`${BASE}/`);
  const html = await page.text();
  check(html.includes("<html"), "GET / serves the built page");

  const lost = await fetch(`${BASE}/nothing`, {
    headers: { "sec-fetch-mode": "navigate" },
  });

  const lostHtml = await lost.text();
  check(
    lost.status === 404 && lostHtml.includes("<html"),
    "an address with no file gets the page that says so"
  );

  const { script = "" } =
    /src="(?<script>\/_next\/static\/[^"]+\.js)"/u.exec(html)?.groups ?? {};

  const asset = await fetch(`${BASE}${script}`);

  check(
    [page, lost, asset].every((answer) => saidBy(answer, headers)),
    "Cloudflare sends the page, its scripts and its 404 with the headers of the build"
  );

  const policy = headers["content-security-policy"] ?? "";
  check(
    isEachNamed(html, policy) && isEachNamed(lostHtml, policy),
    "the policy names every script written into the page"
  );
};

const drive = async () => {
  await drivePage();

  const anonymous = await fetch(`${BASE}/api/machines`);
  check(anonymous.status === 401, "GET /api/machines needs a login");
  check(
    saidBy(anonymous, ANSWER_HEADERS),
    "what the Worker answers lets nothing run"
  );

  const way = await textOf(fetch(`${BASE}/api/login`));
  check(
    way.includes('"signIn":"ready"'),
    "GET /api/login says GitHub sign-in is ready",
    way
  );

  const bearer = await fetch(`${BASE}/api/machines`, {
    headers: { authorization: "Bearer made-up-login-token" },
  });

  check(bearer.status === 401, "a bearer is no way in");

  const login = await post("/api/login", { token: "made-up-login-token" });
  check(login.status === 405, "POST /api/login is not there: 405");

  const cookie = await signedInCookie(BASE);
  check(
    cookie.includes("session_token="),
    "signing in through the fake GitHub gives a session"
  );

  const enroll = await post("/api/enroll", { name: "edge-7" }, cookie);
  check(enroll.status === 201, "POST /api/enroll gives a one-time code");

  const { code } = readJson(
    Schema.Struct({ code: Schema.String }),
    await enroll.text()
  );

  const take = await post("/api/enroll/take", { code });
  check(take.status === 200, "POST /api/enroll/take gives a join token");

  const { token } = readJson(
    Schema.Struct({ token: Schema.String }),
    await take.text()
  );

  const again = await post("/api/enroll/take", { code });
  check(again.status === 403, "the code is spent after one use");

  const guessed = await fetch(`${BASE}/api/spoke`, {
    headers: { upgrade: "websocket", authorization: "Bearer made-up-guess" },
  });

  check(guessed.status === 401, "a socket with a wrong token is refused");

  const first = await open(token);
  const answered = firstFrameOn(first);
  first.send(REPORT);
  check(
    (await answered) === HEARD,
    "the Worker answers a report it keeps with the frame a spoke times it by"
  );

  const { machines } = await machinesWith(cookie);
  const edge = machines.find((m) => m.name === "edge-7");

  check(
    JSON.stringify(edge?.vitals) === JSON.stringify(VITALS) &&
      edge?.state === "online" &&
      edge.latencyMs === 7,
    "GET /api/machines shows edge-7 with its vitals, and its latency as its report timed the hub",
    JSON.stringify(edge)
  );

  const replaced = closeCodeOf(first);
  const second = await open(token);
  check((await replaced) === 4000, "a newer socket of edge-7 closes the older");
  second.send(REPORT);
  const hostReceivedAt = await sendHost(second, cookie);

  const snapshot = await machinesWith(cookie);
  check(
    snapshot.key === HUB_KEY && snapshot.enroll,
    "GET /api/machines serves the public half of HUB_KEY, and says this hub enrolls"
  );

  const untrusting = await post("/api/machines/edge-7/pair", {}, cookie);
  check(
    untrusting.status === 409,
    "a machine that does not trust the hub's key gets 409"
  );

  const saving = await fetch(`${BASE}/api/cloudflare`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ token: "made-up-cloudflare-token" }),
  });

  const savingBody = await saving.text();
  check(
    saving.status === 503 && savingBody.includes("HUB_STORE_KEY"),
    "saving a Cloudflare login without HUB_STORE_KEY answers 503 naming it",
    `${saving.status} ${savingBody}`
  );

  const forgetting = await fetch(`${BASE}/api/cloudflare`, {
    method: "DELETE",
    headers: { cookie },
  });

  check(forgetting.status === 204, "forgetting the Cloudflare login gives 204");

  const states = await untilSampled(cookie, 40);
  check(
    states?.trim() === "1",
    "the alarm samples edge-7 at the next minute",
    JSON.stringify(states)
  );

  const newest = await untilNewest(cookie, 15);
  check(
    newest.t3 === NEWEST_T3,
    "the alarm asks the registry for the newest T3 Code, and GET /api/machines names it",
    String(newest.t3)
  );
  check(
    newest.t3os === NEWEST_T3OS,
    "the alarm asks GitHub for the newest t3os, and GET /api/machines names it",
    String(newest.t3os)
  );

  const { watched } = await machinesWith(cookie);

  check(
    Date.parse(watched["edge-7"] ?? "") <= Date.now(),
    "GET /api/machines says since when the hub has watched edge-7",
    JSON.stringify(watched)
  );

  const month = readJson(
    Month,
    await textOf(fetch(`${BASE}/api/month`, { headers: { cookie } }))
  );

  const anonymousMonth = await fetch(`${BASE}/api/month`);

  check(
    month.vitals["edge-7"]?.load.average.length === 1 &&
      anonymousMonth.status === 401,
    "GET /api/month holds edge-7's hour so far, and needs a login"
  );
  second.close();

  const silent = await untilSilent(cookie, "edge-7", 40);

  check(
    silent?.state === "offline" &&
      Date.parse(silent.lastHeard ?? "") <= Date.now(),
    "edge-7 stays in GET /api/machines once its socket closes, offline, with when the hub last heard from it",
    JSON.stringify(silent)
  );
  check(
    sameHost(silent?.host) && silent?.host?.receivedAt === hostReceivedAt,
    "edge-7 keeps its last host once its socket closes, with when the Worker received it",
    JSON.stringify(silent?.host)?.slice(0, 200)
  );
};

const storedHostBytes = (dir: string) => {
  const found = new Bun.Glob("v3/do/devbox-Hub/*.sqlite").scanSync({
    cwd: dir,
  });

  return [...found].flatMap((file) => {
    if (path.basename(file) === "metadata.sqlite") {
      return [];
    }

    const db = new Database(path.join(dir, file), { readonly: true });

    try {
      const row = db
        .query("SELECT length(value) AS bytes FROM _cf_KV WHERE key = ?")
        .get("host:edge-7");

      return Option.toArray(Schema.decodeUnknownOption(Bytes)(row));
    } finally {
      db.close();
    }
  });
};

const untilReported: (
  cookie: string,
  name: string,
  rounds: number
) => Promise<(typeof Snapshot.Type)["machines"][number] | undefined> = async (
  cookie,
  name,
  rounds
) => {
  const { machines } = await machinesWith(cookie);
  const found = machines.find((m) => m.name === name);

  if (found?.vitals !== null && found !== undefined) {
    return found;
  }

  if (rounds <= 1) {
    return;
  }

  await Bun.sleep(250);

  return await untilReported(cookie, name, rounds - 1);
};

const SMOKE_RUN = {
  id: "20261202T100000000Z-5a0e01",
  what: "apply",
  startedAt: "2026-12-02T10:00:00.000Z",
  endedAt: "2026-12-02T10:01:00Z",
  status: "failed",
  tail: ["checking herdr", "herdr: install failed"],
} as const;

const TICKED_RUNS = [1, 2, 3, 4].map(
  (n) =>
    ({
      id: `20261202T09${n}000000Z-5a0e0${n}`,
      what: "update",
      startedAt: `2026-12-02T09:${n}0:00.000Z`,
      endedAt: `2026-12-02T09:${n}1:00Z`,
      status: "ok",
      tail: Array.from(
        { length: 20 },
        (_, i) => `\u2714 step ${n}.${i} ${"x".repeat(180)}`
      ),
    }) satisfies typeof Run.Type
);

const fakeT3 = async (home: string) => {
  const t3 = path.join(home, "t3");
  await writeFile(t3, `#!/bin/sh\necho "Token: ${PAIR_TOKEN}"\n`);
  await chmod(t3, 0o755);
  await mkdir(path.join(home, ".config", "devbox"), { recursive: true });
  await writeFile(
    path.join(home, ".config", "devbox", "machine.json"),
    JSON.stringify({
      t3,
      name: "smoke-spoke",
      url: T3_URL,
      port: 3773,
      data: home,
      baseDir: path.join(home, ".t3"),
    })
  );
};

const pastRun = async (runs: string, run: typeof Run.Type, code: number) => {
  await writeFile(
    path.join(runs, `${run.id}.json`),
    JSON.stringify({ what: run.what, startedAt: run.startedAt })
  );
  await writeFile(path.join(runs, `${run.id}.log`), `${run.tail.join("\n")}\n`);
  await writeFile(
    path.join(runs, `${run.id}.exit`),
    JSON.stringify({ code, endedAt: run.endedAt })
  );
};

const pastRuns = async (home: string) => {
  const runs = path.join(home, ".devbox-logs", "runs");
  await mkdir(runs, { recursive: true });
  await Promise.all([
    pastRun(runs, SMOKE_RUN, 1),
    ...TICKED_RUNS.map(async (run) => {
      await pastRun(runs, run, 0);
    }),
  ]);
};

const somethingInstalled = async (home: string) => {
  await mkdir(path.join(home, ".local", "bin"), { recursive: true });
  await writeFile(path.join(home, ".local", "bin", "codex"), "");
  await mkdir(
    path.join(home, ".local", "share", "mise", "installs", "go", "1.27.4"),
    { recursive: true }
  );
  await mkdir(path.join(home, ".config", "mise"), { recursive: true });
  await writeFile(
    path.join(home, ".config", "mise", "config.toml"),
    '[tools]\ngo = "1.27.4"\n'
  );
};

const checkFrame = (reported: Awaited<ReturnType<typeof untilReported>>) => {
  check(
    JSON.stringify(reported?.runs?.[0]) === JSON.stringify(SMOKE_RUN) &&
      (reported?.runs ?? [])
        .slice(1)
        .every(({ id, tail }) =>
          TICKED_RUNS.some(
            (run) =>
              run.id === id && run.tail.join("\n").endsWith(tail.join("\n"))
          )
        ),
    "the spoke reports its runs, trimmed to what a socket keeps though their lines hold \u2714, and they pass through the Worker to GET /api/machines",
    JSON.stringify(reported?.runs?.map(({ id, tail }) => [id, tail.length]))
  );
  check(
    JSON.stringify(reported?.chosen) ===
      JSON.stringify({
        agents: ["codex"],
        apps: [],
        tools: ["go"],
      }),
    "the spoke reports what it has chosen, and what the machine has when up saved nothing",
    JSON.stringify(reported?.chosen)
  );
  check(
    JSON.stringify(reported?.installed) ===
      JSON.stringify({ agents: ["codex"], tools: ["go"] }),
    "the spoke reports what is installed, from the files on its disk, and it passes through the Worker",
    JSON.stringify(reported?.installed)
  );
};

const OLD_TOKEN = "made-up-settings-token-0123456789-abcdef";

const askMcp = async (
  method: string,
  params: Schema.Json,
  headers: Readonly<Record<string, string>>
) => {
  const response = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  return { body: await response.text(), status: response.status };
};

const driveMcp = async (cookie: string) => {
  const old = { authorization: `Bearer ${OLD_TOKEN}` };
  const nowhere = await askMcp("tools/list", {}, old);

  const reader = await madeOnPage(BASE, cookie, {
    name: "reader",
    deploys: [],
  });

  const deployer = await madeOnPage(BASE, cookie, {
    name: "deployer",
    deploys: [{ machine: "edge-7", project: "web" }],
  });

  const refused = await askMcp("tools/list", {}, old);

  check(
    nowhere.status === 404 && refused.status === 401,
    "what HUB_READ_TOKEN and HUB_DEPLOY_TOKEN hold opens nothing",
    `${nowhere.status} ${refused.status}`
  );

  const headers = { authorization: `Bearer ${reader.token}` };

  const initialized = await askMcp(
    "initialize",
    {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "smoke", version: "1" },
    },
    headers
  );

  check(
    initialized.status === 200 &&
      initialized.body.includes('"protocolVersion":"2025-11-25"'),
    "POST /mcp with the token of an agent that reads initializes",
    `${initialized.status} ${initialized.body}`
  );

  const listed = await askMcp("tools/list", {}, headers);

  check(
    [
      "list_machines",
      "get_machine",
      "read_journal",
      "list_projects",
      "read_project_log",
    ].every((name) => listed.body.includes(`"name":"${name}"`)) &&
      !listed.body.includes("deploy_project"),
    "tools/list names that agent the five tools that read, and none that deploys",
    listed.body
  );

  const deploys = await askMcp(
    "tools/list",
    {},
    { authorization: `Bearer ${deployer.token}` }
  );

  check(
    ["list_projects", "deploy_project", "roll_back_project"].every((name) =>
      deploys.body.includes(`"name":"${name}"`)
    ),
    "tools/list names an agent that deploys the tools that deploy too",
    deploys.body
  );

  const machine = await askMcp(
    "tools/call",
    { name: "get_machine", arguments: { machine: "edge-7" } },
    headers
  );

  check(
    machine.body.includes('"isError":false') &&
      machine.body.includes("service-0.service"),
    "get_machine reads edge-7 and the services of the host the Worker kept",
    machine.body
  );

  const anonymous = await askMcp("tools/list", {}, {});
  const byCookie = await askMcp("tools/list", {}, { cookie });

  check(
    anonymous.status === 401 && byCookie.status === 401,
    "POST /mcp without a token is 401, with a GitHub session or without",
    `${anonymous.status} ${byCookie.status}`
  );

  const machines = await fetch(`${BASE}/api/machines`, { headers });
  const stream = await fetch(`${BASE}/mcp`, { headers });
  check(saidBy(stream, ANSWER_HEADERS), "so does what /mcp answers");

  check(
    machines.status === 401 && stream.status === 405,
    "an agent's token is refused on /api/machines, and GET /mcp is 405",
    `${machines.status} ${stream.status}`
  );

  return { deployer: deployer.token, reader: reader.token };
};

const Made = Schema.Struct({ id: Schema.String, token: Schema.String });

const driveAgentToken = async (cookie: string) => {
  const deploys = [{ machine: "edge-7", project: "web" }];

  const reply = await postJson(
    BASE,
    "/api/agent-tokens",
    { deploys, machines: "all", name: "smoke agent" },
    cookie
  );

  const { id, token } = readJson(Made, await reply.text());
  const bearer = { authorization: `Bearer ${token}` };
  const held = await askMcp("tools/list", {}, bearer);

  check(
    reply.status === 201 && held.body.includes('"name":"deploy_project"'),
    "an agent's token, made and kept in the Durable Object's own SQLite, opens /mcp",
    `${reply.status} ${held.status} ${held.body}`
  );

  const one = `${BASE}/api/agent-tokens/${id}`;

  const changed = await fetch(one, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ deploys: [], machines: ["edge-8"] }),
  });

  const reads = await askMcp("tools/list", {}, bearer);

  const hidden = await askMcp(
    "tools/call",
    { name: "get_machine", arguments: { machine: "edge-7" } },
    bearer
  );

  check(
    changed.status === 200 &&
      !reads.body.includes("deploy_project") &&
      hidden.body.includes("No machine has that name."),
    "a change to an agent's token holds at its next request",
    `${changed.status} ${reads.body} ${hidden.body}`
  );

  const replaced = await postJson(
    BASE,
    `/api/agent-tokens/${id}/replace`,
    { days: 30 },
    cookie
  );

  const { token: second } = readJson(Made, await replaced.text());
  const next = { authorization: `Bearer ${second}` };
  const before = await askMcp("tools/list", {}, bearer);
  const after = await askMcp("tools/list", {}, next);

  check(
    replaced.status === 200 && before.status === 401 && after.status === 200,
    "a new secret for an agent's token ends the one before",
    `${replaced.status} ${before.status} ${after.status}`
  );

  const removed = await fetch(one, { method: "DELETE", headers: { cookie } });
  const gone = await askMcp("tools/list", {}, next);

  check(
    removed.status === 200 && gone.status === 401,
    "an agent's token opens nothing once it is removed",
    `${removed.status} ${gone.status}`
  );

  return [token, second];
};

const driveAccess = async (cookie: string) => {
  const statusOf = async (
    method: string,
    pathname: string,
    asking = cookie,
    body: Schema.Json = null
  ) => {
    const { status } = await fetch(`${BASE}${pathname}`, {
      method,
      headers: { "content-type": "application/json", cookie: asking },
      body: body === null ? undefined : JSON.stringify(body),
    });

    return status;
  };

  const refused = await signedInCookie(BASE, STRANGER_ID);

  check(
    !refused.includes("session"),
    "a stranger gets no session while nothing lets them in"
  );

  const added = await post(
    "/api/access/allowed",
    { for: "example.com", role: "member" },
    cookie
  );

  const { id } = readJson(
    Schema.Struct({ id: Schema.String }),
    await added.text()
  );

  const stranger = await signedInCookie(BASE, STRANGER_ID);

  check(
    (await statusOf("GET", "/api/machines", stranger)) === 200,
    "a stranger comes in by the domain of their verified address"
  );
  check(
    (await statusOf("DELETE", `/api/access/allowed/${id}`)) === 200 &&
      (await statusOf("GET", "/api/machines", stranger)) === 401,
    "with the domain gone from the list, they are out at their next request"
  );
  check(
    (await statusOf("PUT", "/api/access", cookie, { door: "requests" })) ===
      200 &&
      (await statusOf("POST", "/api/access/ask", stranger, { note: "" })) ===
        201,
    "they ask to join once an owner lets people ask"
  );

  const request = `/api/access/requests/${STRANGER_ID}`;

  check(
    (await statusOf("PUT", request, cookie, { role: "viewer" })) === 200 &&
      (await statusOf("GET", "/api/machines", stranger)) === 200,
    "an owner lets them in"
  );
  check(
    (await statusOf("DELETE", `/api/people/${STRANGER_ID}`)) === 200 &&
      (await statusOf("GET", "/api/machines", stranger)) === 401 &&
      (await statusOf("POST", "/api/access/ask", stranger, { note: "" })) ===
        403,
    "somebody an owner took out is out, and may not ask again"
  );
  check(
    (await statusOf("PUT", "/api/access", cookie, { door: "invited" })) === 200,
    "an owner shuts the door again"
  );
};

const driveSpoke = async (cookie: string, home: string) => {
  const enroll = await fetch(`${BASE}/api/enroll`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "smoke-spoke" }),
  });

  check(enroll.status === 201, "the page's enroll call gives a one-time code");

  const { code } = readJson(
    Schema.Struct({ code: Schema.String }),
    await enroll.text()
  );

  const name = await Effect.runPromise(
    joinHub(BASE, code, hubJoinFile(home)).pipe(
      Effect.provide(Layer.mergeAll(Http.layer, BunServices.layer))
    )
  );

  const file = hubJoinFile(home);
  const token = readFileSync(file, "utf-8");
  check(
    Option.contains(name, "smoke-spoke") &&
      (statSync(file).mode & 0o777) === 0o600,
    "devbox up --join's trade saves the join token, readable by its owner alone"
  );

  const onlyId = path.join(home, "bin");
  await mkdir(onlyId);
  await symlink(Bun.which("id") ?? "/usr/bin/id", path.join(onlyId, "id"));

  const [listen, t3Port] = await Effect.runPromise(
    Effect.all([freePort, freePort])
  );

  const spoke = Bun.spawn(
    [
      process.execPath,
      CLI,
      "spoke",
      "--port",
      String(listen),
      `--trust=${HUB_KEY}`,
      "--hub-url",
      BASE,
      "--t3",
      NO_T3,
      "--t3-port",
      String(t3Port),
    ],
    {
      env: { HOME: home, PATH: onlyId },
      stdout: "pipe",
      stderr: "pipe",
    }
  );

  const reported = await untilReported(cookie, "smoke-spoke", 40);

  const paired = await post("/api/machines/smoke-spoke/pair", {}, cookie);
  const pairedBody = await paired.text();

  const updated = await post("/api/machines/smoke-spoke/update", {}, cookie);
  const updatedBody = await updated.text();

  const published = await post("/api/machines/smoke-spoke/tunnel", {}, cookie);
  const publishedBody = await published.text();

  const apply = async (
    body: Readonly<Record<string, string | readonly string[]>>
  ) => {
    const response = await post(
      "/api/machines/smoke-spoke/apply",
      body,
      cookie
    );

    return { body: await response.text(), status: response.status };
  };

  const appliedLoose = await apply({ agents: "claude" });

  const appliedUnknown = await apply({
    agents: ["claude"],
    apps: ["vim"],
    tools: [],
  });

  const applied = await apply({ agents: ["claude"], apps: [], tools: [] });

  spoke.kill();
  const said = await new Response(spoke.stderr).text();

  check(
    reported !== undefined && reported.state === "online",
    "a real devbox spoke dials the Worker, and GET /api/machines shows it with its vitals",
    `${JSON.stringify(reported)}\n${said}`
  );
  console.log(`    ${JSON.stringify(reported)}`);
  check(
    !existsSync("/proc/stat") ||
      Date.parse(reported?.vitals?.bootedAt ?? "") < Date.now(),
    "the spoke says when its Linux machine booted, and it passes through the Worker",
    JSON.stringify(reported?.vitals)
  );
  check(
    reported !== undefined && reported.daemon === undefined,
    "GET /api/machines serves no daemon for a machine a spoke reports",
    JSON.stringify(reported?.daemon)
  );
  check(
    said.includes(`spoke: reporting to ${BASE}`),
    "the spoke says it reports"
  );
  check(!said.includes(token), "the spoke never says its join token");
  check(
    reported?.spoke === "trusted",
    "the spoke that trusts the hub's key shows as trusted"
  );
  check(
    paired.status === 200 &&
      pairedBody.includes(`${T3_URL}/pair#token=${PAIR_TOKEN}`),
    "the hub signs pair over the socket, and the spoke's pairing link comes back",
    `${paired.status} ${said}`
  );
  check(
    said.includes("spoke: the hub asked for a pairing link"),
    "the spoke says it took the pair request"
  );
  check(
    updated.status === 409 && updatedBody.includes("Run devbox up on"),
    "an update the spoke refuses (no devbox up recorded here) gives 409 saying to run devbox up there once, and runs nothing",
    `${updated.status} ${updatedBody}`
  );
  checkFrame(reported);
  check(
    appliedLoose.status === 400 && appliedUnknown.status === 400,
    "an apply whose body is not three lists of known ids gives 400, before the spoke is asked",
    `${appliedLoose.status} ${appliedLoose.body} ${appliedUnknown.status} ${appliedUnknown.body}`
  );
  check(
    applied.status === 409 && applied.body.includes("Run devbox up on"),
    "an apply the spoke refuses (no devbox up recorded here) gives 409 saying to run devbox up there once, and runs nothing",
    `${applied.status} ${applied.body}`
  );
  check(
    published.status === 409 && publishedBody.includes("no Cloudflare login"),
    "publishing a trusted machine without a Cloudflare login gives 409",
    `${published.status} ${publishedBody}`
  );
  check(!said.includes(PEM_BODY), "the spoke never says the hub's private key");
};

const untilHostOf: (
  cookie: string,
  name: string,
  rounds: number
) => Promise<typeof ServedHost.Type | undefined> = async (
  cookie,
  name,
  rounds
) => {
  const { machines } = await machinesWith(cookie);
  const host = machines.find((m) => m.name === name)?.host;

  if (host !== undefined || rounds <= 1) {
    return host;
  }

  await Bun.sleep(250);

  return await untilHostOf(cookie, name, rounds - 1);
};

const Recorded = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      by: Schema.Struct({ kind: Schema.String }),
      machine: Schema.NullOr(Schema.String),
      outcome: Schema.String,
    })
  ),
});

const checkDaemonRefuses = async (cookie: string, agent: string) => {
  const rebooted = await post("/api/machines/smoke-daemon/reboot", {}, cookie);

  const rebootSaid = await rebooted.text();

  check(
    rebooted.status === 403 && rebootSaid.includes("does not allow reboot"),
    "a reboot, which smoke-daemon's daemon.json leaves out, comes back from devboxd through the Worker as 403",
    `${rebooted.status} ${rebootSaid}`
  );

  const rows = await textOf(
    fetch(`${BASE}/api/record`, { headers: { cookie } })
  );

  const [newest] = readJson(Recorded, rows).rows;

  check(
    newest?.action === "reboot" &&
      newest.machine === "smoke-daemon" &&
      newest.outcome === "refused" &&
      newest.by.kind === "person",
    "the Durable Object's own SQLite says who asked for that reboot, and that it did not happen",
    rows
  );

  const read = await fetch(
    `${BASE}/api/machines/smoke-daemon/journal?unit=devboxd.service&lines=5`,
    { headers: { cookie } }
  );

  const readSaid = await read.text();

  check(
    read.status === 500 &&
      readSaid.includes("could not write its action log, so it ran nothing"),
    "a journal read devboxd allows, signed and relayed by the Worker, is refused 500 by a devboxd that cannot write its action log",
    `${read.status} ${readSaid}`
  );

  const overMcp = await askMcp(
    "tools/call",
    {
      name: "read_journal",
      arguments: { machine: "smoke-daemon", unit: "devboxd.service" },
    },
    { authorization: `Bearer ${agent}` }
  );

  check(
    overMcp.body.includes('"isError":true') &&
      overMcp.body.includes("could not write its action log"),
    "read_journal over MCP reaches the same devboxd, and its refusal is the tool's error",
    `${overMcp.status} ${overMcp.body}`
  );
};

const checkServiceUsage = (host: typeof ServedHost.Type | undefined) => {
  check(
    (host?.os?.id ?? "") !== "",
    "GET /api/machines serves smoke-daemon's host.os with an id, from this machine's os-release",
    JSON.stringify(host?.os)
  );

  const measured = host?.services.filter(
    ({ memory }) => memory !== undefined && memory !== null
  );

  if (existsSync("/run/systemd/system")) {
    check(
      (measured?.length ?? 0) >= 1,
      "at least one of smoke-daemon's services carries the bytes its control group uses, read without root",
      JSON.stringify(host?.services.slice(0, 3))
    );
  } else {
    console.log(
      "    skip  a service's memory, since no systemd runs here, so devboxd lists no services"
    );
  }

  const listening = host?.services.filter(
    ({ ports }) => (ports?.length ?? 0) > 0
  );

  console.log(
    `    smoke-daemon: os ${JSON.stringify(host?.os)}, hardware ${JSON.stringify(host?.hardware ?? null)}, ${measured?.length ?? 0} services with memory, ${listening?.length ?? 0} with ports`
  );
};

const checkDaemonVersion = (
  machine: (typeof Snapshot.Type)["machines"][number] | undefined
) => {
  check(
    machine?.daemon?.version === daemonPackage.version,
    `GET /api/machines serves smoke-daemon's daemon.version, ${daemonPackage.version}, as devboxd sends it`,
    JSON.stringify(machine?.daemon)
  );
};

const driveDaemon = async (cookie: string, dir: string, agent: string) => {
  const etc = path.join(dir, "etc");
  const state = path.join(dir, "state");
  await mkdir(etc, { recursive: true });
  await writeFile(
    daemonConfigFile(etc),
    JSON.stringify({
      hubUrl: BASE,
      trust: [HUB_KEY],
      workspace: null,
      ops: ["journal"],
    })
  );

  await Effect.runPromise(
    joinHub(
      BASE,
      await joinCode(BASE, cookie, "smoke-daemon"),
      daemonJoinFile(state)
    ).pipe(Effect.provide(Layer.mergeAll(Http.layer, BunServices.layer)))
  );

  const token = readFileSync(daemonJoinFile(state), "utf-8");

  const daemon = Bun.spawn([DEVBOXD, "run", "--etc", etc, "--state", state], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const host = await untilHostOf(cookie, "smoke-daemon", 80);
  const { machines } = await machinesWith(cookie);
  const machine = machines.find((m) => m.name === "smoke-daemon");
  const root = process.getuid?.() === 0;

  if (root) {
    console.log(
      "    skip  the ops smoke-daemon refuses, since as root it would write /var/log/devbox/actions.log here"
    );
  } else {
    await checkDaemonRefuses(cookie, agent);
  }

  daemon.kill();
  const said = `${await new Response(daemon.stdout).text()}${await new Response(daemon.stderr).text()}`;

  check(
    machine?.state === "online" && machine.vitals !== null,
    "the compiled devboxd dials the Worker, and GET /api/machines shows smoke-daemon online with its vitals",
    `${JSON.stringify(machine)?.slice(0, 300)}\n${said}`
  );
  checkDaemonVersion(machine);
  check(
    (host?.disks.length ?? 0) >= 1 && (host?.processes.length ?? 0) >= 1,
    "devboxd sends its machine's inventory, and GET /api/machines serves smoke-daemon's host with at least one disk and one process",
    JSON.stringify(host)?.slice(0, 300)
  );
  check(
    host?.root === root,
    `smoke-daemon's host says root is ${root}, as the smoke runs`
  );
  check(
    JSON.stringify(host?.ops) === JSON.stringify(["journal"]),
    "GET /api/machines serves the ops smoke-daemon's daemon.json allows",
    JSON.stringify(host?.ops)
  );
  checkServiceUsage(host);
  console.log(
    `    smoke-daemon: ${host?.disks.length} disks, ${host?.processes.length} processes, ${host?.services.length} services, ${host?.ports.length} ports, updates ${JSON.stringify(host?.updates)}`
  );
  check(
    said.includes(`devboxd: reporting to ${BASE}`),
    "devboxd says it reports",
    said
  );
  check(!said.includes(token.trim()), "devboxd never says its join token");
};

const WORKSPACE_HALF = {
  devbox: { version: "0.3.0", commit: "a1b2c3d" },
  t3: null,
  platform: "linux",
  links: [],
  rex: null,
  apps: [],
  chosen: {
    agents: ["claude"],
    apps: [],
    tools: [],
    skills: null,
    skillRefs: [],
  },
  installed: { agents: ["claude"], tools: ["go"] },
  runs: [],
  settingUp: false,
  units: [],
} satisfies WorkspaceHalf;

const halfFrameOf = (half: WorkspaceHalf) =>
  Schema.encodeSync(WorkspaceFrame)({ kind: "workspace", workspace: half });

const fakeDevboxdReport = () =>
  JSON.stringify({
    name: "ws-7",
    kind: "vm",
    vitals: VITALS,
    hubMs: null,
    trusts: [],
    t3: null,
    platform: null,
    links: [],
    tailnet: null,
    devbox: { version: daemonPackage.version, commit: null },
    daemon: { version: daemonPackage.version },
    workspace: {
      user: "dev",
      heardAt: new Date().toISOString(),
      missing: null,
    },
  });

type ServedMachine = (typeof Snapshot.Type)["machines"][number];

const untilMachine: (
  cookie: string,
  ready: (machine: ServedMachine) => boolean,
  rounds: number
) => Promise<ServedMachine | undefined> = async (cookie, ready, rounds) => {
  const { machines } = await machinesWith(cookie);
  const found = machines.find((m) => m.name === "ws-7");

  if ((found !== undefined && ready(found)) || rounds <= 1) {
    return found;
  }

  await Bun.sleep(250);

  return await untilMachine(cookie, ready, rounds - 1);
};

const servesBothHalves = (machine: ServedMachine | undefined) =>
  [
    machine?.daemon?.version === daemonPackage.version,
    machine?.workspace?.user === "dev",
    JSON.stringify(machine?.vitals) === JSON.stringify(VITALS),
    machine?.devbox?.version === WORKSPACE_HALF.devbox.version,
    JSON.stringify(machine?.chosen?.agents) === JSON.stringify(["claude"]),
  ].every(Boolean);

const driveFakeDevboxd = async (cookie: string) => {
  const enroll = await post("/api/enroll", { name: "ws-7" }, cookie);

  const { code } = readJson(
    Schema.Struct({ code: Schema.String }),
    await enroll.text()
  );

  const take = await post("/api/enroll/take", { code });

  const { token } = readJson(
    Schema.Struct({ token: Schema.String }),
    await take.text()
  );

  const socket = await open(token);
  const answered = firstFrameOn(socket);
  socket.send(fakeDevboxdReport());
  check(
    (await answered) === HEARD,
    "the Worker keeps a report from a devboxd that keeps a workspace"
  );

  socket.send(halfFrameOf(WORKSPACE_HALF));
  const merged = await untilMachine(cookie, (m) => m.half !== undefined, 40);
  const { machines } = await machinesWith(cookie);

  check(
    machines.filter((m) => m.name === "ws-7").length === 1 &&
      servesBothHalves(merged) &&
      merged?.half?.passedOver === null &&
      merged.half.receivedAt !== null,
    "GET /api/machines shows ws-7 once, with devboxd's report and its workspace's half, which the Worker received over the same socket",
    JSON.stringify(merged)
  );

  const tooLong = halfFrameOf({
    ...WORKSPACE_HALF,
    units: Array.from({ length: 2000 }, (_, i) => ({
      unit: `made-up-${i}.service`,
      active: "active",
      restarts: 0,
    })),
  });

  const replied = firstFrameOn(socket);
  socket.send(tooLong);
  socket.send(fakeDevboxdReport());
  check(
    (await replied) === HEARD,
    "a half longer than the Worker reads leaves the socket open"
  );

  const passed = await untilMachine(
    cookie,
    (m) => m.half?.passedOver !== null && m.half?.passedOver !== undefined,
    40
  );

  check(
    passed?.half?.passedOver === HALF_TOO_LONG && servesBothHalves(passed),
    "GET /api/machines says the Worker passed over that half, and serves the one before",
    JSON.stringify(passed?.half)
  );
  socket.close();
};

exitUnlessBuilt();

const home = await mkdtemp(path.join(tmpdir(), "devbox-spoke-"));
const daemonDir = await mkdtemp(path.join(tmpdir(), "devbox-daemon-"));

await fakeT3(home);

await pastRuns(home);

await somethingInstalled(home);

const registry = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => Response.json({ version: NEWEST_T3 }),
});

const releases = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => Response.json({ tag_name: `v${NEWEST_T3OS}` }),
});

const worker = await startWorker(PORT, {
  HUB_KEY: PEM,
  HUB_READ_TOKEN: OLD_TOKEN,
  HUB_DEPLOY_TOKEN: OLD_TOKEN,
  HUB_T3_REGISTRY: registry.url.href,
  HUB_T3OS_RELEASES: releases.url.href,
});

try {
  check(worker.ready, "wrangler dev starts the Worker");
  await drive();
  const { deployer, reader } = await driveMcp(await signedInCookie(BASE));
  const agentTokens = await driveAgentToken(await signedInCookie(BASE));
  await driveAccess(await signedInCookie(BASE));
  await refuseDotfiles(BASE, await signedInCookie(BASE));
  await driveDotfiles({ HUB_KEY: PEM });
  await driveSpoke(await signedInCookie(BASE), home);
  await driveDaemon(await signedInCookie(BASE), daemonDir, reader);
  await driveFakeDevboxd(await signedInCookie(BASE));
  const [stored] = storedHostBytes(worker.state);
  check(
    stored !== undefined && stored.bytes <= MAX_HOST_FRAME_BYTES,
    "the Durable Object keeps edge-7's host, in under 256 KB",
    String(stored?.bytes)
  );
  console.log(
    `    the Durable Object stores ${stored?.bytes} bytes for edge-7's host, sent as a ${new TextEncoder().encode(HOST_FRAME).length} byte frame`
  );
  check(
    !worker.said().includes(PEM_BODY),
    "wrangler dev never says the hub's private key"
  );
  check(
    SIGN_IN_SECRETS.every((secret) => !worker.said().includes(secret)),
    "wrangler dev never says the client secret, the session key or an access token"
  );
  check(
    ![OLD_TOKEN, deployer, reader, ...agentTokens].some((token) =>
      worker.said().includes(token)
    ),
    "wrangler dev never says an agent's token, or what an old setting holds"
  );
  console.log("smoke passed");
} finally {
  await worker.stop();
  await registry.stop();
  await releases.stop();
  await rm(home, { recursive: true, force: true });
  await rm(daemonDir, { recursive: true, force: true });
}
