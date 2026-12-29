import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import { connectionsHere } from "@devbox/daemon/connections/connections.ts";
import { RUNS_NOTHING } from "@devbox/daemon/ops.ts";
import { Connections, NOT_LOOKED } from "@devbox/machine/connections.ts";
import type { Report } from "@devbox/machine/fleet.ts";
import {
  AGENT_NOT_CONNECTED,
  NO_WORKSPACE,
  WORKSPACE_NOT_ALLOWED,
  ASKED_TOO_OFTEN,
  BUSY,
  fingerprint,
  publicKeyOf,
} from "@devbox/machine/signed.ts";
import type { RootOp } from "@devbox/machine/signed.ts";
import { Down } from "@devbox/machine/wire.ts";
import { Effect, Option, Schema } from "effect";

import { SIGNED_OUT } from "./support/callers.ts";
import { containing, holding } from "./support/connections.ts";
import { saying, workerOver } from "./support/devboxd.ts";
import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import type { MachineEnd } from "./support/durable-object.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { runWith } from "./support/run.ts";
import { BOTH_TOKENS, DEPLOY_TOKEN, READ_TOKEN } from "./support/tokens.ts";

const HUB_KEY = dashedHubKey();
const PUBLIC_KEY = publicKeyOf(HUB_KEY);
const CONNECTIONS = "/api/machines/edge-7/connections";

const ErrorSaid = Schema.Struct({ error: Schema.String });
const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const OLDER =
  "The devboxd on edge-7 is too old for telling what it talks to, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.";

const OUTSIDE = "198.51.100.9";
const VISITOR = "203.0.113.7";
const INSIDE = ["100.64.0.23", "100.64.0.24", "100.64.0.22"];

const talking = () => {
  const m = makeMachine();

  holding(m, [
    { pid: 1, namespace: "machine", name: "systemd" },
    {
      pid: 300,
      namespace: "proxy",
      sockets: [
        { local: "0.0.0.0 443" },
        { local: "100.64.0.22 443", remote: `${VISITOR} 50001` },
      ],
    },
    {
      pid: 400,
      namespace: "web",
      sockets: [
        { local: "100.64.0.23 41000", remote: "100.64.0.24 5432" },
        { local: "100.64.0.23 41002", remote: `${OUTSIDE} 443` },
      ],
    },
    {
      pid: 500,
      namespace: "main",
      sockets: [
        { local: "0.0.0.0 5432" },
        { local: "100.64.0.24 5432", remote: "100.64.0.23 41000" },
      ],
    },
  ]);

  containing(m, {
    "devbox-proxy": 300,
    "devbox-web-3": 400,
    "devbox--db-main": 500,
  });

  return m;
};

const REPORT = JSON.stringify({
  name: "edge-7",
  trusts: [fingerprint(PUBLIC_KEY)],
  kind: "computer",
  vitals: {
    load: 0.1,
    memory: { used: 5_100_000_000, total: 16_000_000_000 },
    disk: { used: 61, total: 100 },
    cpu: null,
    network: null,
  },
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
} satisfies Report);

const joined = async () => {
  const hub = durableObject({
    HUB_KEY: HUB_KEY.export({ format: "pem", type: "pkcs8" }),
  });

  const cookie = await pageCookie(hub.send);

  const page = async (method: string, pathname: string, body = "") =>
    await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const made = await page(
    "POST",
    "/api/enroll",
    JSON.stringify({ name: "edge-7" })
  );

  const { code } = readJson(Code, await made.text());

  const taken = await hub.send(
    "POST",
    "/api/enroll/take",
    {},
    JSON.stringify({ code })
  );

  const { end } = await hub.dial(readJson(Token, await taken.text()).token);

  if (end === null) {
    throw new Error("the hub took no socket");
  }

  end.say(REPORT);

  return { end, hub, page };
};

const devboxdAt = async <A>(
  m: FakeMachine,
  end: MachineEnd,
  ops: readonly RootOp[],
  use: () => Promise<A>
) => {
  const program = Effect.scoped(
    Effect.gen(function* () {
      const connections = yield* connectionsHere;

      const answer = answerer({
        ops,
        trust: [PUBLIC_KEY],
        log: actionLogFile(m.base),
        runs: { ...RUNS_NOTHING, connections },
      });

      let read = 0;

      const round = Effect.gen(function* () {
        const downs = end.heard.slice(read);
        read = end.heard.length;

        for (const frame of downs) {
          const down = Schema.decodeUnknownOption(Down)(frame);

          if (Option.isSome(down)) {
            end.say(JSON.stringify(yield* answer(down.value)));
          }
        }

        yield* Effect.sleep(1);
      });

      yield* Effect.forkScoped(Effect.forever(round));

      return yield* Effect.promise(use);
    })
  );

  const { value } = await runWith(m, program);

  return value;
};

describe("an Owner who asks what a machine talks to", () => {
  test("gets who talks to whom there, and neither the hub nor devboxd's log keeps an address", async () => {
    const spies = (["debug", "error", "info", "log", "warn"] as const).map(
      (method) => spyOn(console, method)
    );

    try {
      const m = talking();
      const { end, hub, page } = await joined();

      const reply = await devboxdAt(m, end, ["connections"], async () => {
        const answered = await page("GET", CONNECTIONS);

        return { status: answered.status, body: await answered.text() };
      });

      expect(reply.status).toBe(200);
      expect(reply.body).not.toContain(VISITOR);

      const { connections, cut, unread } = readJson(Connections, reply.body);

      expect({ cut, unread }).toEqual({ cut: false, unread: [] });

      expect(connections.map(({ lastSeen: _, ...told }) => told)).toEqual([
        {
          direction: "out",
          of: { kind: "project", name: "web" },
          open: 1,
          peer: { here: { kind: "database", name: "main" } },
          port: 5432,
        },
        {
          direction: "in",
          of: { kind: "proxy", name: "devbox-proxy" },
          open: 1,
          peer: { visitors: 1 },
          port: 443,
        },
        {
          direction: "out",
          of: { kind: "project", name: "web" },
          open: 1,
          peer: { address: OUTSIDE },
          port: 443,
        },
      ]);

      await hub.ring();
      hub.wake();
      const record = await page("GET", "/api/record");
      const machines = await page("GET", "/api/machines");
      const actions = readFileSync(actionLogFile(m.base), "utf-8");

      const kept = [
        hub.stored(),
        await record.text(),
        await machines.text(),
        actions,
        JSON.stringify(spies.map(({ mock }) => mock.calls)),
        ...hub.uncaught,
      ].join("\n");

      expect(hub.stored()).toContain("edge-7");
      expect(actions).toContain("told 3 connections");

      for (const address of [OUTSIDE, VISITOR, ...INSIDE]) {
        expect(kept).not.toContain(address);
      }
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  test("of a machine whose daemon.json was written before connections gets 403 with what root does there", async () => {
    const { end, page } = await joined();

    const reply = await devboxdAt(talking(), end, ["journal"], async () => {
      const answered = await page("GET", CONNECTIONS);

      return { status: answered.status, body: await answered.text() };
    });

    expect(reply.status).toBe(403);

    expect(readJson(ErrorSaid, reply.body).error).toBe(
      "edge-7 does not allow telling what it talks to, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how."
    );
  });

  test.each([
    [
      503,
      NOT_LOOKED,
      503,
      "edge-7 has not looked at its connections yet. Try again in a minute.",
    ],
    [
      503,
      BUSY,
      503,
      "edge-7 is busy with as many requests as it takes at once, so it did nothing. Try again in a moment.",
    ],
    [
      429,
      ASKED_TOO_OFTEN,
      429,
      "edge-7 was asked for more in a minute than it takes, so it did nothing. Try again in a minute.",
    ],
    [409, NO_WORKSPACE, 409, OLDER],
    [409, AGENT_NOT_CONNECTED, 409, OLDER],
    [403, WORKSPACE_NOT_ALLOWED, 409, OLDER],
    [
      400,
      "this spoke does not do that",
      409,
      "edge-7 does not run devboxd, which a hub needs for telling what it talks to, so nothing was done. docs/daemon.md says how to install it.",
    ],
  ])(
    "whose machine answers %d %j gets %d",
    async (status, error, page, told) => {
      const { ask } = workerOver({ says: saying(status, { error }) });
      const reply = await ask("GET", CONNECTIONS);

      expect(reply.status).toBe(page);
      expect(readJson(ErrorSaid, String(reply.body)).error).toBe(told);
    }
  );

  test("gets 502 and none of the text where the machine's answer is not one it can read", async () => {
    const { ask } = workerOver({
      says: saying(200, { connections: [OUTSIDE] }),
    });

    const reply = await ask("GET", CONNECTIONS);

    expect(reply.status).toBe(502);
    expect(String(reply.body)).not.toContain(OUTSIDE);
  });
});

describe("an agent's token", () => {
  test.each([
    ["read", READ_TOKEN],
    ["deploy", DEPLOY_TOKEN],
  ])(
    "to %s opens no connections, neither at the page's address nor as a tool, and no machine is asked",
    async (_, token) => {
      const { ask, asked } = workerOver({ tokens: BOTH_TOKENS });

      const as = {
        caller: SIGNED_OUT,
        headers: { authorization: `Bearer ${token}` },
      };

      const page = await ask("GET", CONNECTIONS, as);

      const tools = await ask("POST", "/mcp", {
        ...as,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });

      const called = await ask("POST", "/mcp", {
        ...as,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "connections", arguments: { machine: "edge-7" } },
        }),
      });

      expect(page.status).toBe(401);
      expect(String(tools.body)).toContain("read_journal");
      expect(String(tools.body)).not.toMatch(/connections/iu);
      expect(String(called.body)).toContain("has no tool of that name");
      expect(asked).toEqual([]);
    }
  );
});
