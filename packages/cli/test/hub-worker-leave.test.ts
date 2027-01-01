import { describe, expect, test } from "bun:test";

import { Http } from "@devbox/machine/http.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import {
  handOut,
  newChallenges,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import { Down } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";

import { answerRequest } from "../src/hub/api.ts";
import type { Edge } from "../src/hub/api.ts";
import type { Kv } from "../src/hub/enroll.ts";
import type { Caller, Reply } from "../src/hub/login.ts";
import { Calls, signerOf } from "../src/hub/relay.ts";
import type { Line } from "../src/hub/relay.ts";
import { keepHost, tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { noDotfiles } from "./support/dotfiles-store.ts";
import { NO_GIVER } from "./support/giving.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { memoryKv } from "./support/kv.ts";
import { nobody } from "./support/people.ts";
import { noNoticePlaces } from "./support/places.ts";
import { emptyRecord } from "./support/record.ts";
import { statusOf } from "./support/run.ts";
import { NOTHING_SET } from "./support/settings.ts";
import { NO_TOKENS } from "./support/tokens.ts";

const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const RUN = "20261130T120030000Z-a1b2c3";

const SIGNER = Option.getOrThrow(
  signerOf(dashedHubKey().export({ format: "pem", type: "pkcs8" }))
);

const reporting = (name: string) =>
  ({
    name,
    latest: {
      report: {
        name,
        trusts: [SIGNER.fingerprint],
        kind: "computer" as const,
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
      },
      receivedAt: NOW,
    },
  }) satisfies Attachment;

const INVENTORY: Inventory = {
  root: true,
  disks: [],
  swap: null,
  processes: [],
  services: [],
  ports: [],
  updates: null,
};

const noHttp = Layer.succeed(Http, {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("the hub on Cloudflare dials nothing"),
});

const Shown = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      host: Schema.optional(Schema.Struct({ root: Schema.Boolean })),
    })
  ),
  history: Schema.Struct({
    states: Schema.Record(Schema.String, Schema.String),
  }),
});

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });
const Fields = Schema.Record(Schema.String, Schema.Unknown);

const bodyOf = (reply: Reply) => readJson(Schema.Unknown, String(reply.body));

const PUBLISHED = JSON.stringify({
  "edge-7": {
    hostname: "t3-edge-7.example.com",
    accountId: "made-up-account",
    zoneId: "made-up-zone",
    published: true,
  },
});

const hubWithEdge7 = async () => {
  const memory = memoryKv();
  const storage = { takes: true };

  const writes = (write: () => void) => {
    if (!storage.takes) {
      throw new Error("the storage takes no write");
    }

    write();
  };

  const kv: Kv = {
    ...memory,
    put: (key, value) => {
      writes(() => {
        memory.put(key, value);
      });
    },
    delete: (key) => {
      writes(() => {
        memory.delete(key);
      });
    },
  };

  const calls = new Calls();
  let open: Attachment[] = [reporting("edge-7"), reporting("edge-8")];
  const closed: string[] = [];
  const spoke = { trusts: true, takes: true };

  const challenges = newChallenges();

  const answer = (down: Down) => {
    if (down.ask === "challenge") {
      return { id: down.id, nonce: handOut(challenges, NOW) } satisfies Up;
    }

    const verdict = verifyRequest(
      down,
      spoke.trusts ? [SIGNER.key] : [],
      { wall: NOW, steady: NOW },
      challenges
    );

    if (!verdict.ok) {
      return {
        id: down.id,
        status: 403,
        body: JSON.stringify({ error: verdict.why }),
      } satisfies Up;
    }

    if (!spoke.takes) {
      return { id: down.id, status: 500, body: "{}" } satisfies Up;
    }

    spoke.trusts = false;

    return {
      id: down.id,
      status: 202,
      body: JSON.stringify({ asked: true, run: RUN }),
    } satisfies Up;
  };

  const line: Line = {
    send: (text) => {
      const up = answer(Schema.decodeUnknownSync(Down)(text));
      queueMicrotask(() => {
        calls.answer(line, up);
      });
    },
  };

  const dotfiles = noDotfiles();

  const edge: Edge = {
    kv,
    calls,
    dotfiles,
    signer: SIGNER,
    sealer: Option.none(),
    tokens: NO_TOKENS,
    settings: NOTHING_SET,
    attachments: () => open,
    listSkills: () => Effect.void,
    linesOf: (name) => (open.some((a) => a.name === name) ? [line] : []),
    close: (name) => {
      closed.push(name);
      open = open.filter((a) => a.name !== name);
    },
    atomically: (write) => write(),
    give: NO_GIVER,
    tunnels: Semaphore.makeUnsafe(1),
    record: emptyRecord(),
    people: nobody(),
    github: Option.none(),
    noticePlaces: noNoticePlaces(),
    now: () => NOW,
  };

  const ask = async (
    method: string,
    url: string,
    body: string,
    authorization: string,
    caller: Caller = SIGNED_OUT
  ) =>
    await Effect.runPromise(
      answerRequest(
        {
          method,
          url,
          body,
          caller,
          headers: { authorization, upgrade: "websocket" },
        },
        edge
      ).pipe(Effect.provide(noHttp))
    );

  const reply = async (method: string, url: string, body = "") => {
    const answered = await ask(method, url, body, "", SIGNED_IN);

    if ("accept" in answered) {
      throw new Error("a page's request opened a socket");
    }

    return answered;
  };

  const dials = async (token: string) =>
    await ask("GET", "/api/spoke", "", `Bearer ${token}`);

  const makeCode = async (name: string) => {
    const made = await reply("POST", "/api/enroll", JSON.stringify({ name }));

    return readJson(Code, String(made.body)).code;
  };

  const joinAs = async (name: string) => {
    const code = await makeCode(name);

    const taken = await reply(
      "POST",
      "/api/enroll/take",
      JSON.stringify({ code })
    );

    return readJson(Token, String(taken.body)).token;
  };

  const shown = async () => {
    const machines = await reply("GET", "/api/machines");

    return readJson(Shown, String(machines.body));
  };

  const historyOf = async () => {
    const { history } = await shown();

    return Object.keys(history.states);
  };

  const token = await joinAs("edge-7");
  const other = await joinAs("edge-8");
  tick(kv, open, NOW);

  return {
    kv,
    spoke,
    storage,
    closed,
    token,
    other,
    reply,
    dials,
    shown,
    historyOf,
    joinAs,
    makeCode,
    setups: dotfiles.setups,
  };
};

describe("removing a machine from the hub on Cloudflare", () => {
  test("the machine leaves, its socket closes, its join token stops and its history goes", async () => {
    const hub = await hubWithEdge7();
    expect(await hub.historyOf()).toContain("edge-7");

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(200);
    expect(bodyOf(left)).toEqual({ left: true, run: RUN });
    expect(hub.closed).toEqual(["edge-7"]);
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });

    const { machines } = await hub.shown();
    expect(machines.map((m) => m.name)).toEqual(["edge-8"]);
    expect(await hub.historyOf()).toEqual(["edge-8"]);
    expect(await hub.dials(hub.other)).toEqual({ accept: "edge-8" });
  });

  test("a machine that already left answers the same", async () => {
    const hub = await hubWithEdge7();
    hub.spoke.trusts = false;

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(200);
    expect(bodyOf(left)).toEqual({ left: true, run: null });
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });
  });

  test("a spoke that does not take the leave keeps its place, and the page is told", async () => {
    const hub = await hubWithEdge7();
    hub.spoke.takes = false;

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(502);
    expect(hub.closed).toEqual([]);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });

  test("a machine that is public is not removed until it is unpublished", async () => {
    const hub = await hubWithEdge7();
    hub.kv.put("store:tunnels", PUBLISHED);

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(409);
    expect(bodyOf(left)).toEqual({
      error:
        "edge-7 is public at https://t3-edge-7.example.com. Unpublish it first, then remove it.",
    });
    expect(hub.spoke.trusts).toBe(true);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });

  test("forgetting a machine on the hub alone stops its token and its codes, and asking twice answers the same", async () => {
    const hub = await hubWithEdge7();
    const code = await hub.makeCode("edge-7");

    const forgot = await hub.reply("DELETE", "/api/machines/edge-7");

    expect(forgot.status).toBe(204);
    expect(hub.spoke.trusts).toBe(true);
    expect(hub.closed).toEqual(["edge-7"]);
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });
    expect(
      await statusOf(
        hub.reply("POST", "/api/enroll/take", JSON.stringify({ code }))
      )
    ).toBe(403);
    expect(await hub.historyOf()).toEqual(["edge-8"]);
    expect(await statusOf(hub.reply("DELETE", "/api/machines/edge-7"))).toBe(
      204
    );
    expect(await statusOf(hub.reply("DELETE", "/api/machines/edge-9"))).toBe(
      204
    );
  });

  test("a machine the hub cannot forget keeps its socket", async () => {
    const hub = await hubWithEdge7();
    hub.storage.takes = false;

    const [forgot] = await Promise.allSettled([
      hub.reply("DELETE", "/api/machines/edge-7"),
    ]);

    expect(forgot.status).toBe("rejected");
    expect(hub.closed).toEqual([]);

    hub.storage.takes = true;
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });

  test("forgetting takes DELETE alone, and a name no machine could have is 404", async () => {
    const hub = await hubWithEdge7();

    expect(await statusOf(hub.reply("POST", "/api/machines/edge-7"))).toBe(405);
    expect(
      await statusOf(hub.reply("DELETE", "/api/machines/not%20a%20name"))
    ).toBe(404);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });
});

const takes = async (
  hub: Awaited<ReturnType<typeof hubWithEdge7>>,
  code: string,
  replaces?: string
) =>
  await hub.reply(
    "POST",
    "/api/enroll/take",
    JSON.stringify(replaces === undefined ? { code } : { code, replaces })
  );

const Joined = Schema.Struct({ name: Schema.String, token: Schema.String });

test("a machine that joins again under its name shows no inventory until its agent sends one, as a spoke never does", async () => {
  const hub = await hubWithEdge7();

  const hostOf = async (name: string) => {
    const { machines } = await hub.shown();

    return machines.find((m) => m.name === name)?.host;
  };

  keepHost(hub.kv, "edge-7", INVENTORY, NOW);
  keepHost(hub.kv, "edge-8", INVENTORY, NOW);
  expect(await hostOf("edge-7")).toBeDefined();

  await takes(hub, "made-up-code");
  expect(await hostOf("edge-7")).toBeDefined();

  await takes(hub, await hub.makeCode("edge-7"));
  expect(await hostOf("edge-7")).toBeUndefined();
  expect(await hostOf("edge-8")).toBeDefined();
});

test("what the agent before it sends between the trade and the first dial goes at that dial, and a later dial drops nothing", async () => {
  const hub = await hubWithEdge7();
  const taken = await takes(hub, await hub.makeCode("edge-7"));
  const { token } = readJson(Joined, String(taken.body));

  const hostOf = async () => {
    const { machines } = await hub.shown();

    return machines.find((m) => m.name === "edge-7")?.host;
  };

  keepHost(hub.kv, "edge-7", INVENTORY, NOW);
  await hub.dials(token);
  expect(await hostOf()).toBeUndefined();

  keepHost(hub.kv, "edge-7", INVENTORY, NOW);
  await hub.dials(token);
  expect(await hostOf()).toBeDefined();
});

describe("a machine that joins under a new name and names the token it replaces", () => {
  test("leaves its old name: that token stops, its socket closes and the hub forgets it, and no other machine is touched", async () => {
    const hub = await hubWithEdge7();
    const taken = await takes(hub, await hub.makeCode("edge-9"), hub.other);

    expect(taken.status).toBe(200);
    const { name, token } = readJson(Joined, String(taken.body));
    expect(name).toBe("edge-9");
    expect(await hub.dials(token)).toEqual({ accept: "edge-9" });
    expect(await hub.dials(hub.other)).toMatchObject({ status: 401 });
    expect(hub.closed).toEqual(["edge-8"]);

    const { machines } = await hub.shown();
    expect(machines.map((m) => m.name)).toEqual(["edge-7"]);
    expect(await hub.historyOf()).toEqual(["edge-7"]);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });

  test("takes the name of a machine it replaces, whose token stops while its open socket stays until the new one dials", async () => {
    const hub = await hubWithEdge7();
    const taken = await takes(hub, await hub.makeCode("edge-7"), hub.other);

    const { token } = readJson(Joined, String(taken.body));
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });
    expect(await hub.dials(hub.other)).toMatchObject({ status: 401 });
    expect(await hub.dials(token)).toEqual({ accept: "edge-7" });
    expect(hub.closed).toEqual(["edge-8"]);
    expect(await hub.historyOf()).toEqual(["edge-7"]);
  });

  test("with a code that is spent or unknown changes nothing, whatever token it names", async () => {
    const hub = await hubWithEdge7();
    const spent = await hub.makeCode("edge-9");
    await takes(hub, spent);

    expect(await statusOf(takes(hub, spent, hub.other))).toBe(403);
    expect(await statusOf(takes(hub, "made-up-code", hub.other))).toBe(403);

    expect(hub.closed).toEqual([]);
    expect(await hub.dials(hub.other)).toEqual({ accept: "edge-8" });
    expect(await hub.historyOf()).toEqual(["edge-7", "edge-8"]);
  });

  test("under the name it already holds keeps that machine's history and closes nothing", async () => {
    const hub = await hubWithEdge7();
    const taken = await takes(hub, await hub.makeCode("Edge-8"), hub.other);

    expect(taken.status).toBe(200);
    expect(hub.closed).toEqual([]);
    expect(await hub.dials(hub.other)).toMatchObject({ status: 401 });
    expect(await hub.historyOf()).toEqual(["edge-7", "edge-8"]);
  });

  test("naming a token that stopped long ago never forgets the machine that holds its name now", async () => {
    const hub = await hubWithEdge7();
    const second = await takes(hub, await hub.makeCode("edge-8"));
    const { token } = readJson(Joined, String(second.body));

    const naming = async (replaces: string) =>
      await statusOf(takes(hub, await hub.makeCode("edge-9"), replaces));

    expect(await naming(hub.other)).toBe(200);
    expect(await naming("made-up-token")).toBe(200);

    expect(hub.closed).toEqual([]);
    expect(await hub.dials(token)).toEqual({ accept: "edge-8" });
    expect(await hub.historyOf()).toEqual(["edge-7", "edge-8"]);
  });

  test("a trade that names none answers the name and the token alone, and forgets no machine", async () => {
    const hub = await hubWithEdge7();
    const taken = await takes(hub, await hub.makeCode("edge-9"));

    expect(taken.status).toBe(200);
    expect(Object.keys(readJson(Fields, String(taken.body)))).toEqual([
      "name",
      "token",
    ]);
    expect(hub.closed).toEqual([]);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
    expect(await hub.dials(hub.other)).toEqual({ accept: "edge-8" });
  });
});

describe("the setup of a machine that the hub on Cloudflare forgets", () => {
  const SETUP = "0123456789ab";

  const sharing = async () => {
    const hub = await hubWithEdge7();

    hub.setups.make(
      SETUP,
      "Everyday",
      {
        join: ["edge-7", "edge-8"],
        keep: [
          { id: "rust", kind: "tool", machine: "edge-7", want: "has" },
          { id: "go", kind: "tool", machine: "edge-8", want: "not" },
        ],
      },
      { at: NOW, by: "user-4242" }
    );

    const held = () => {
      const setup = hub.setups.all().find(({ id }) => id === SETUP);

      return {
        keeps: setup?.keeps.map(({ machine }) => machine),
        machines: setup?.machines.map(({ name }) => name),
      };
    };

    const log = (id = SETUP) =>
      hub.setups
        .changes(id, null)
        .slice(0, -1)
        .map(({ by, what }) => ({ by, what }));

    return { ...hub, held, log };
  };

  const BOTH = {
    keeps: ["edge-7", "edge-8"],
    machines: ["edge-7", "edge-8"],
  };

  const EIGHT = { keeps: ["edge-8"], machines: ["edge-8"] };

  test.each([
    ["removed", "DELETE", "/api/machines/edge-7"],
    ["removed by another case", "DELETE", "/api/machines/EDGE-7"],
    ["asked to leave", "POST", "/api/machines/edge-7/leave"],
  ])("loses one that is %s, and says who did it", async (_how, method, url) => {
    const hub = await sharing();
    await hub.reply(method, url);

    expect(hub.held()).toEqual(EIGHT);
    expect(hub.log()).toEqual([
      { by: SIGNED_IN.user.login, what: { leave: ["edge-7"] } },
    ]);
  });

  test("does not have a new machine of the same name", async () => {
    const hub = await sharing();
    await hub.reply("DELETE", "/api/machines/edge-7");
    await takes(hub, await hub.makeCode("edge-7"));

    expect(hub.held()).toEqual(EIGHT);
  });

  test("keeps one that did not take the leave", async () => {
    const hub = await sharing();
    hub.spoke.takes = false;
    await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(hub.held()).toEqual(BOTH);
    expect(hub.log()).toEqual([]);
  });

  test("keeps one that joins again, and says nothing of it", async () => {
    const hub = await sharing();
    await takes(hub, await hub.makeCode("edge-7"), hub.token);

    expect(hub.held()).toEqual(BOTH);
    expect(hub.log()).toEqual([]);
  });

  test("has one that joins under a new name share it by that one, with what it keeps", async () => {
    const hub = await sharing();
    await takes(hub, await hub.makeCode("edge-9"), hub.other);

    expect(hub.held()).toEqual({
      keeps: ["edge-7", "edge-9"],
      machines: ["edge-7", "edge-9"],
    });
    expect(hub.log().map(({ what }) => what)).toEqual([
      { renamed: { from: "edge-8", to: "edge-9" } },
    ]);
  });

  test("loses the old name of one that takes the name of another that shares one", async () => {
    const hub = await sharing();
    await takes(hub, await hub.makeCode("edge-7"), hub.other);

    expect(hub.held()).toEqual({ keeps: ["edge-7"], machines: ["edge-7"] });
    expect(hub.log().map(({ what }) => what)).toEqual([
      { leave: ["edge-8"], renamed: { from: "edge-8", to: "edge-7" } },
    ]);
  });

  test("says so in the setup of a name that one of another setup, or of none, takes", async () => {
    const hub = await sharing();
    const work = "ba9876543210";
    const token = await hub.joinAs("edge-9");

    hub.setups.make(
      work,
      "Work",
      { join: ["edge-9"] },
      { at: NOW, by: "user-4242" }
    );
    await takes(hub, await hub.makeCode("edge-7"), token);
    await takes(hub, await hub.makeCode("edge-8"), await hub.joinAs("desk-1"));

    expect(hub.held()).toEqual(BOTH);
    expect(hub.log().map(({ what }) => what)).toEqual([
      { renamed: { from: "desk-1", to: "edge-8" } },
      { renamed: { from: "edge-9", to: "edge-7" } },
    ]);
    expect(hub.log(work).map(({ what }) => what)).toEqual([
      { leave: ["edge-9"], renamed: { from: "edge-9", to: "edge-7" } },
    ]);
  });

  test("says nothing of one that shares none", async () => {
    const hub = await sharing();
    await hub.joinAs("edge-9");
    await hub.reply("DELETE", "/api/machines/edge-9");

    expect(hub.held()).toEqual(BOTH);
    expect(hub.log()).toEqual([]);
  });
});
