import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { readJson } from "./support/json.ts";
import { textOf } from "./support/run.ts";

const ROOT = path.resolve(import.meta.dir, "../../..");
const TOKEN = "made-up-hub-token";
const PORT = await Effect.runPromise(freePort);
const BASE = `http://127.0.0.1:${PORT}`;

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
};

const REPORT = JSON.stringify({
  name: "edge-7",
  kind: "computer",
  vitals: VITALS,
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

const Snapshot = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      state: Schema.String,
      vitals: Schema.NullOr(
        Schema.Struct({
          load: Schema.Number,
          memory: Schema.Struct({ used: Schema.Number, total: Schema.Number }),
          disk: Schema.Struct({ used: Schema.Number, total: Schema.Number }),
        })
      ),
    })
  ),
  history: Schema.Struct({
    states: Schema.Record(Schema.String, Schema.String),
  }),
});

const check = (ok: boolean, step: string, detail = "") => {
  if (!ok) {
    throw new Error(`${step} ${detail}`);
  }

  console.log(`ok  ${step}`);
};

const post = async (
  pathname: string,
  body: Readonly<Record<string, string>>,
  cookie = ""
) =>
  await fetch(`${BASE}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });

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

const drive = async () => {
  const page = await textOf(fetch(`${BASE}/`));
  check(page.includes("<html"), "GET / serves the built page");

  const anonymous = await fetch(`${BASE}/api/machines`);
  check(anonymous.status === 401, "GET /api/machines needs a login");

  const login = await post("/api/login", { token: TOKEN });
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  check(login.status === 204 && cookie !== "", "POST /api/login sets a cookie");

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
  first.send(REPORT);
  await Bun.sleep(300);

  const { machines } = await machinesWith(cookie);
  const edge = machines.find((m) => m.name === "edge-7");

  check(
    JSON.stringify(edge?.vitals) === JSON.stringify(VITALS) &&
      edge?.state === "online",
    "GET /api/machines shows edge-7 with its vitals",
    JSON.stringify(edge)
  );

  const replaced = closeCodeOf(first);
  const second = await open(token);
  check((await replaced) === 4000, "a newer socket of edge-7 closes the older");
  second.send(REPORT);

  const action = await post("/api/machines/edge-7/pair", {}, cookie);
  check(action.status === 501, "a machine action answers 501 for now");

  const states = await untilSampled(cookie, 40);
  check(states === "1", "the alarm samples edge-7 at the next minute", states);
  second.close();
};

if (!existsSync(path.join(ROOT, "apps/hub/out/index.html"))) {
  console.error("Build the page first: bun run build");
  process.exit(1);
}

const state = await mkdtemp(path.join(tmpdir(), "devbox-worker-"));

const wrangler = Bun.spawn(
  [
    process.execPath,
    "x",
    "wrangler",
    "dev",
    "--ip",
    "127.0.0.1",
    "--port",
    String(PORT),
    "--persist-to",
    state,
    "--var",
    `HUB_TOKEN:${TOKEN}`,
    "--show-interactive-dev-session=false",
  ],
  { cwd: ROOT, stdout: "pipe", stderr: "inherit" }
);

const started = Promise.withResolvers<boolean>();
let said = "";

void wrangler.stdout
  .pipeTo(
    new WritableStream({
      write: (chunk) => {
        said += new TextDecoder().decode(chunk);

        if (said.includes("Ready on")) {
          started.resolve(true);
        }
      },
    })
  )
  .finally(() => {
    started.resolve(false);
  });

try {
  check(await started.promise, "wrangler dev starts the Worker");
  await drive();
  console.log("smoke passed");
} finally {
  wrangler.kill();
  await rm(state, { recursive: true, force: true });
}
