import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Report } from "@devbox/machine/fleet.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { withoutTags } from "@devbox/machine/same-accounts.ts";
import { fingerprint, publicKeyOf } from "@devbox/machine/signed.ts";
import type { Account, Copying } from "@devbox/machine/vitals.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { seeded } from "./search/search.ts";
import {
  durableObject,
  ORIGIN,
  pageCookie,
  spokeAt,
} from "./support/durable-object.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { HUB_PATHS } from "./support/hub-paths.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox, start, untilListening } from "./support/run.ts";
import { inTurn } from "./support/setup-hub.ts";
import { madeOnPage } from "./support/tokens.ts";

const [A, B, C, D] = ["a1b2c3d4", "b2c3d4e5", "c3d4e5f6", "d4e5f6a7"] as const;

const TAGS: readonly string[] = [A, B, C, D];

const untagged = (id: string) =>
  ({
    id,
    checkedAt: null,
    driver: "claudeAgent",
    limits: [],
    name: id,
    plan: null,
    signedIn: true,
  }) satisfies Account;

const account = (id: string, same: string) =>
  ({ ...untagged(id), same }) satisfies Account;

const NONE_OFF = { off: [], signsIn: true, unlisted: 0 } satisfies Copying;

interface Says {
  readonly accounts: readonly Account[];
  readonly copying: Copying;
}

const saidTo = (hub: string) =>
  ({
    "edge-7": {
      accounts: [account("claude_work", A), account("claude_2", B)],
      copying: {
        ...NONE_OFF,
        rest: [
          {
            id: "claude_late",
            driver: "claudeAgent",
            name: "Late",
            same: C,
            signedIn: true,
          },
        ],
        sameFor: hub,
        unlisted: 1,
      },
    },
    "edge-8": {
      accounts: [account("claude_2", A), account("claude_third", C)],
      copying: { ...NONE_OFF, sameFor: hub },
    },
    "of-another-hub": {
      accounts: [account("claude_work", D)],
      copying: { ...NONE_OFF, sameFor: "the-key-of-another-hub" },
    },
    "with-an-old-devbox": {
      accounts: [untagged("claude_work")],
      copying: { off: [], unlisted: 0 },
    },
  }) satisfies Readonly<Record<string, Says>>;

const NAMES = Object.keys(saidTo(""));

const VITALS = {
  cpu: null,
  disk: { total: 100, used: 61 },
  load: 0.12,
  memory: { total: 16_000_000_000, used: 5_100_000_000 },
  network: null,
};

const Named = Schema.Struct({
  id: Schema.String,
  sameAs: Schema.optional(Schema.Number),
});

const Listed = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      accounts: Schema.optional(Schema.Array(Named)),
      copying: Schema.optional(
        Schema.Struct({
          rest: Schema.optional(Schema.Array(Named)),
          unlisted: Schema.Number,
        })
      ),
    })
  ),
});

const calling = (name: string, args: Schema.Json) =>
  JSON.stringify({
    id: 1,
    jsonrpc: "2.0",
    method: "tools/call",
    params: { arguments: args, name },
  });

interface Told {
  readonly status: number;
  readonly text: string;
}

interface Open {
  readonly get: (pathname: string) => Promise<Told>;
  readonly tool: (name: string, args?: Schema.Json) => Promise<Told>;
  readonly logged: () => string;
  readonly stop: () => Promise<void>;
}

const toldBy = async (response: Response) =>
  ({
    status: response.status,
    text: await response.text(),
  }) satisfies Told;

const node = (name: string, ip: string) => ({
  DNSName: `${name}.tail1234.ts.net.`,
  HostName: name,
  OS: "linux",
  Online: true,
  TailscaleIPs: [ip],
});

const SPOKE_PORT = "3900";

const onAMachine = async () => {
  const m = makeMachine();

  const { out } = await devbox({ HOME: m.home }, ["hub", "key"], {
    machine: m,
  });

  const hubKey = fingerprint(out.trim());

  const nodes = Object.entries(saidTo(hubKey)).map(([name, says], i) => {
    const ip = `100.64.0.${21 + i}`;
    m.pages.set(
      `http://${ip}:${SPOKE_PORT}/api/spoke`,
      JSON.stringify({ ...says, kind: "vm", trusts: [hubKey], vitals: VITALS })
    );

    return node(name, ip);
  });

  m.binaries.add("tailscale");
  m.respond = (argv) =>
    argv[0] === "tailscale"
      ? {
          code: 0,
          stderr: "",
          stdout: JSON.stringify({
            Peer: Object.fromEntries(nodes.map((peer, i) => [String(i), peer])),
            Self: node("hub-1", "100.64.0.9"),
          }),
        }
      : undefined;

  const port = await Effect.runPromise(freePort);
  const base = `http://127.0.0.1:${port}`;

  const hub = start(
    { HOME: m.home, ...githubSettings(base) },
    [
      "hub",
      "--port",
      String(port),
      "--spoke-port",
      SPOKE_PORT,
      "--ui",
      mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-")),
    ],
    { machine: m }
  );

  await untilListening(hub);
  const cookie = await signedInCookie(base);
  const { token } = await madeOnPage(base, cookie, { deploys: [], name: "R" });

  return {
    get: async (pathname) =>
      await toldBy(await fetch(`${base}${pathname}`, { headers: { cookie } })),
    logged: () => hub.err() + hub.out(),
    stop: hub.stop,
    tool: async (name, args = {}) =>
      await toldBy(
        await fetch(`${base}/mcp`, {
          body: calling(name, args),
          headers: { authorization: `Bearer ${token}` },
          method: "POST",
        })
      ),
  } satisfies Open;
};

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const reportOf = (name: string, hubKey: string) =>
  ({
    name,
    kind: "vm",
    links: [],
    platform: null,
    t3: null,
    tailnet: null,
    trusts: [hubKey],
    vitals: VITALS,
  }) satisfies Report;

const HOST = {
  disks: [],
  ports: [],
  processes: [],
  root: true,
  services: [],
  swap: null,
  updates: null,
} satisfies Inventory;

const onCloudflare = async () => {
  const key = dashedHubKey();
  const publicKey = publicKeyOf(key);
  const hubKey = fingerprint(publicKey);

  const spies = (["error", "info", "log", "warn"] as const).map((level) =>
    spyOn(console, level)
  );

  const hub = durableObject({
    HUB_KEY: key.export({ format: "pem", type: "pkcs8" }),
  });

  const cookie = await pageCookie(hub.send);

  const page = async (method: string, pathname: string, body = "") =>
    await toldBy(
      await hub.send(method, pathname, { cookie, origin: ORIGIN }, body)
    );

  const ends: ReturnType<typeof spokeAt>[] = [];

  await inTurn(Object.entries(saidTo(hubKey)), async ([name, says], i) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));

    const taken = await hub.send(
      "POST",
      "/api/enroll/take",
      {},
      JSON.stringify({ code: readJson(Code, made.text).code })
    );

    const { token } = readJson(Token, await taken.text());
    const { end } = await hub.dial(token);

    if (end === null) {
      throw new Error("the hub took no socket");
    }

    ends.push(spokeAt(end, () => [publicKey]));

    if (i % 2 === 0) {
      end.say(JSON.stringify({ ...reportOf(name, hubKey), ...says }));

      return;
    }

    const workspace = {
      heardAt: new Date().toISOString(),
      missing: null,
      user: "dev",
    };

    end.say(JSON.stringify({ ...reportOf(name, hubKey), workspace }));
    end.say(JSON.stringify({ host: HOST, kind: "host" }));
    end.say(JSON.stringify({ kind: "workspace", workspace: says }));
  });

  const { text } = await page(
    "POST",
    "/api/agent-tokens",
    JSON.stringify({ deploys: [], machines: "all", name: "R" })
  );

  const { token } = readJson(Token, text);

  const answering = setInterval(() => {
    for (const end of ends) {
      end.answer();
    }
  }, 5);

  return {
    get: async (pathname) => await page("GET", pathname),
    logged: () => JSON.stringify(spies.map((spy) => spy.mock.calls)),
    stop: async () => {
      clearInterval(answering);

      for (const spy of spies) {
        spy.mockRestore();
      }

      await hub.settle();
    },
    tool: async (name, args = {}) =>
      await toldBy(
        await hub.send(
          "POST",
          "/mcp",
          { authorization: `Bearer ${token}` },
          calling(name, args)
        )
      ),
  } satisfies Open;
};

const HUBS = [
  ["devbox hub", await onAMachine()],
  ["the hub on Cloudflare", await onCloudflare()],
] as const;

afterAll(async () => {
  await Promise.all(
    HUBS.map(async ([, { stop }]) => {
      await stop();
    })
  );
});

const holding = (text: string) =>
  [...TAGS, "sameFor", '"same"', "the-key-of-another-hub"].filter((each) =>
    text.includes(each)
  );

const OURS = "the-key-of-this-hub";

test("two accounts have one number exactly where they have one agent and one tag made for this hub", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = seeded(seed);

    const tag = () =>
      random.pick([A, B, C, "", "A1B2C3D4", `${A}0`, "../../x"]);

    const machines = Array.from({ length: 1 + random.int(5) }, () => {
      const sameFor = random.pick([OURS, OURS, "another"]);

      const accounts = Array.from({ length: random.int(6) }, (_, i) => ({
        ...account(`claude_${i}`, tag()),
        driver: random.pick(["claudeAgent", "claudeAgent", "other"]),
      }));

      const cut = random.int(accounts.length + 1);

      return {
        accounts: accounts.slice(0, cut),
        copying: { ...NONE_OFF, sameFor, rest: accounts.slice(cut) },
      } satisfies Says;
    });

    const show = withoutTags(OURS);

    const pairs = machines.flatMap((machine) => {
      const { accounts = [], copying } = show(machine);
      const shown = [...accounts, ...(copying?.rest ?? [])];
      expect(JSON.stringify([accounts, copying])).not.toMatch(
        /"same"|sameFor/u
      );

      return [...machine.accounts, ...machine.copying.rest].map(
        ({ driver, same }, i) => ({
          number: shown[i]?.sameAs ?? null,
          who:
            machine.copying.sameFor === OURS && TAGS.includes(same)
              ? `${driver} ${same}`
              : null,
        })
      );
    });

    const numbers = new Map(pairs.map(({ number, who }) => [who, number]));
    const known = pairs.filter(({ who }) => who !== null);
    expect(pairs.every(({ number, who }) => numbers.get(who) === number)).toBe(
      true
    );
    expect(new Set(known.map(({ number }) => number)).size).toBe(
      new Set(known.map(({ who }) => who)).size
    );
    expect(numbers.get(null) ?? null).toBeNull();
  }
});

test("a hub with no key gives no numbers", () => {
  const show = withoutTags(undefined);
  const { accounts, copying } = show(saidTo("")["edge-7"]);

  expect(JSON.stringify([accounts, copying])).not.toMatch(/same/u);
});

describe.each(HUBS)("which accounts are the same, on %s", (_, hub) => {
  test("is what the page gets, as numbers, for the tags made for this hub alone", async () => {
    const { text } = await hub.get("/api/machines");
    const { machines } = readJson(Listed, text);

    const numberOf = (name: string, id: string) => {
      const machine = machines.find((each) => each.name === name);

      return [
        ...(machine?.accounts ?? []),
        ...(machine?.copying?.rest ?? []),
      ].find((each) => each.id === id)?.sameAs;
    };

    const [work, second, late] = ["claude_work", "claude_2", "claude_late"].map(
      (id) => numberOf("edge-7", id)
    );

    expect(new Set([work, second, late]).size).toBe(3);
    expect([work, second, late]).not.toContain(undefined);
    expect(numberOf("edge-8", "claude_2")).toBe(work ?? 0);
    expect(numberOf("edge-8", "claude_third")).toBe(late ?? 0);
    expect(numberOf("of-another-hub", "claude_work")).toBeUndefined();
    expect(numberOf("with-an-old-devbox", "claude_work")).toBeUndefined();
    expect(
      machines.find(({ name }) => name === "edge-7")?.copying?.unlisted
    ).toBe(1);
  });

  test("shows no tag at any address the page reads, nor in the log", async () => {
    const paths = [
      ...HUB_PATHS,
      ...NAMES.map((name) => `/api/machines/${name}`),
    ];

    const answers = await Promise.all(
      paths.map(async (pathname) => {
        const { status, text } = await hub.get(pathname);

        return { held: holding(text), pathname, status };
      })
    );

    expect(answers.filter(({ held }) => held.length > 0)).toEqual([]);
    expect(
      answers.filter(({ status }) => status === 200).length
    ).toBeGreaterThan(5);
    expect(holding(hub.logged())).toEqual([]);
  });

  test("tells an agent's token neither a tag nor which are the same", async () => {
    const answers = await Promise.all([
      hub.tool("list_machines"),
      hub.tool("list_projects"),
      ...NAMES.map(
        async (name) => await hub.tool("get_machine", { machine: name })
      ),
    ]);

    expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 200));
    expect(answers.some(({ text }) => text.includes("edge-8"))).toBe(true);
    expect(
      answers.flatMap(({ text }) => [
        ...holding(text),
        ...(text.includes("sameAs") ? ["sameAs"] : []),
      ])
    ).toEqual([]);
  });
});
