import { describe, expect, test } from "bun:test";

import { MAX_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import {
  CLEAN_BUSY,
  CLEAN_LIST_OLD,
  CLEAN_NO_LINE,
  CLEAN_NOT_LOOKED,
  CLEAN_REFUSED,
  cleanAskOf,
} from "@devbox/machine/clean-ask.ts";
import {
  ALREADY_RUNNING,
  fingerprint,
  newNonce,
  notAllowed,
  publicKeyOf,
  signRequest,
} from "@devbox/machine/signed.ts";
import { CLEARED, MAX_LINES } from "@devbox/machine/storage.ts";
import type { Storage } from "@devbox/machine/storage.ts";
import { Down, MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Option, Result, Schema } from "effect";

import { lost } from "../src/hub/act.ts";
import { writeCleared } from "../src/hub/cleared.ts";
import { recordIn } from "../src/hub/record.ts";
import { SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const CLEAN = "/api/machines/edge-7/clean";

const LIST = "0123456789abcdef01234567";

const RUN = "20261230T030000000Z-a1b2c3";

const DAY_MS = 24 * 60 * 60 * 1000;

const ALL_LINES = Array.from({ length: MAX_LINES }, (_, i) => i + 1);

const PAGE = {
  list: LIST,
  at: "2026-12-30T03:00:00.000Z",
  total: 2,
  next: null,
  lines: [
    {
      line: 0,
      kind: "worktrees",
      name: "Speed up the search",
      repo: "atlas",
      merged: "squashed",
      pull: 412,
      thread: null,
      back: 300_000_000,
    },
    {
      line: 1,
      kind: "a-kind-of-tomorrow",
      name: "Something",
      repo: null,
      merged: null,
      pull: null,
      thread: null,
      back: null,
    },
  ],
};

const LAST = {
  run: RUN,
  at: "2026-12-30T03:01:00.000Z",
  back: 8_100_000_000,
  went: [
    { kind: "worktrees", count: 62, back: 8_000_000_000 },
    { kind: "bun", count: 1, back: null },
    { kind: "/home/dev/secret", count: 1, back: 0 },
    { kind: "npm", count: 0, back: 0 },
  ],
  stayed: [{ kind: "worktrees", name: "A private name", why: "changed" }],
  stayedCount: 1,
};

const STORAGE = {
  at: LAST.at,
  list: LIST,
  state: "ready",
  back: 0,
  partial: false,
  goes: [],
  stays: [],
  last: LAST,
} satisfies Storage;

const ErrorSaid = Schema.Struct({ error: Schema.String });

const CLEAR = { act: "clear", list: LIST, lines: ["worktrees", 12] };

const errorIn = (reply: { readonly body: string | Uint8Array }) =>
  readJson(ErrorSaid, String(reply.body)).error;

describe.each(HUBS)("what a machine can clear, over %s", (_hub, hubOver) => {
  test("is looked at, listed and cleared, and the hub signs what was asked and nothing else", async () => {
    const { ask, asked } = hubOver({
      says: saying(202, { asked: true, run: RUN }),
    });

    await Array.fromAsync(
      [{ act: "look" }, { act: "list", from: 50 }, CLEAR],
      async (body) => await ask("POST", CLEAN, { body: JSON.stringify(body) })
    );

    expect(asked).toEqual([
      { do: "clean", act: "look" },
      { do: "clean", act: "list", from: "50" },
      { do: "clean", act: "clear", list: LIST, lines: "worktrees,12" },
    ]);
  });

  test.each([
    [{ act: "look" }, 202, { looking: true }, 202],
    [{ act: "look" }, 200, { looked: LAST.at }, 200],
    [{ act: "list", from: 0 }, 200, PAGE, 200],
    [CLEAR, 202, { run: RUN }, 202],
  ])("answers %j as the machine does", async (body, status, says, replied) => {
    const { ask } = hubOver({ says: saying(status, says) });
    const reply = await ask("POST", CLEAN, { body: JSON.stringify(body) });

    expect(reply.status).toBe(replied);
    expect(readJson(Schema.Json, String(reply.body))).toEqual(says);
  });

  test("passes on no field of an answer that the page does not know", async () => {
    const { ask } = hubOver({
      says: saying(200, {
        ...PAGE,
        lines: PAGE.lines.map((line) => ({ ...line, path: "/home/dev/a" })),
      }),
    });

    const reply = await ask("POST", CLEAN, {
      body: JSON.stringify({ act: "list", from: 0 }),
    });

    expect(reply.status).toBe(200);
    expect(String(reply.body)).not.toContain("/home/dev");
  });

  test("is refused before anything is signed when a field is missing, odd or of another act", async () => {
    const { ask, asked } = hubOver({ says: saying(202, { run: RUN }) });

    const bodies = [
      "",
      "null",
      ...[
        {},
        { act: "delete" },
        { act: "look", from: 0 },
        { act: "look", path: "/etc" },
        { act: "list" },
        { act: "list", from: "0" },
        { act: "list", from: -1 },
        { act: "list", from: 1.5 },
        { act: "list", from: MAX_LINES + 1 },
        { act: "list", from: 0, list: LIST },
        { act: "clear" },
        { act: "clear", list: LIST },
        { act: "clear", list: LIST, lines: [] },
        { act: "clear", list: LIST, lines: "worktrees" },
        { act: "clear", list: LIST, lines: ["docker"] },
        { act: "clear", list: LIST, lines: ["/home/dev"] },
        { act: "clear", list: LIST, lines: ["worktrees,bun"] },
        { act: "clear", list: LIST, lines: ["worktrees", "worktrees"] },
        { act: "clear", list: LIST, lines: [3, 3] },
        { act: "clear", list: LIST, lines: ["3"] },
        { act: "clear", list: LIST, lines: [-3] },
        { act: "clear", list: LIST, lines: [1.5] },
        { act: "clear", list: LIST, lines: [1e21] },
        { act: "clear", list: LIST, lines: [MAX_LINES + 1] },
        { act: "clear", list: LIST.toUpperCase(), lines: [3] },
        { act: "clear", list: `${LIST}0`, lines: [3] },
        { act: "clear", list: `${LIST}\n`, lines: [3] },
        { act: "clear", list: "../../../../etc/passwd..", lines: [3] },
        { act: "clear", list: LIST, lines: [3], path: "/etc" },
        { act: "clear", list: LIST, lines: [3], by: "somebody-else" },
      ].map((body) => JSON.stringify(body)),
    ];

    const replies = await Array.fromAsync(
      bodies,
      async (body) => await ask("POST", CLEAN, { body })
    );

    expect(replies.map(({ status }) => status)).toEqual(bodies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("is only for who is signed in, and only a POST asks for it", async () => {
    const { ask, asked } = hubOver({ says: saying(202, { run: RUN }) });
    const body = JSON.stringify(CLEAR);

    expect(
      await ask("POST", CLEAN, { body, caller: SIGNED_OUT })
    ).toMatchObject({ status: 401 });
    expect(await ask("GET", CLEAN)).toMatchObject({ status: 405 });
    expect(asked).toEqual([]);
  });

  test.each([
    [409, CLEAN_LIST_OLD, 412, "so nothing went"],
    [409, CLEAN_NOT_LOOKED, 412, "has no list yet"],
    [409, CLEAN_NO_LINE, 412, "so nothing went"],
    [409, CLEAN_BUSY, 409, "is looking or clearing already"],
    [409, ALREADY_RUNNING, 409, "is already running something"],
    [400, CLEAN_REFUSED, 409, "Update it, then try again."],
    [400, "this spoke does not do that", 409, "Update it, then try again."],
    [403, notAllowed("clean"), 403, "does not allow clearing disk space"],
    [500, "/home/dev/work: made up", 502, "gave no answer this hub can read"],
  ])(
    "says what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });
      const reply = await ask("POST", CLEAN, { body: JSON.stringify(CLEAR) });

      expect(reply.status).toBe(replied);
      expect(errorIn(reply)).toContain(says);
      expect(errorIn(reply)).not.toContain("/home/dev");
    }
  );

  test("says that a clear may have started when no answer came, and that a look may be asked again", async () => {
    const { ask } = hubOver({ says: () => null });
    const cleared = await ask("POST", CLEAN, { body: JSON.stringify(CLEAR) });
    const looked = await ask("POST", CLEAN, { body: '{"act":"look"}' });

    expect(errorIn(cleared)).toContain("it may have started to clear");
    expect(errorIn(looked)).not.toContain("may have");
  });

  test("leaves one row for a clear, with its run and nothing of its list, and none for a look", async () => {
    const record = recordIn(databaseOver(memorySql()));
    const { ask } = hubOver({ record, says: saying(202, { run: RUN }) });

    await ask("POST", CLEAN, { body: '{"act":"look"}' });
    await ask("POST", CLEAN, { body: '{"act":"list","from":0}' });
    await ask("POST", CLEAN, { body: JSON.stringify(CLEAR) });

    expect(record.read(null, Date.now())).toMatchObject([
      { action: "clean", about: { run: RUN }, outcome: "started" },
    ]);
  });
});

describe("how a clear ended", () => {
  const cleared = async (run = RUN) => {
    const record = recordIn(databaseOver(memorySql()));
    const { ask } = machineOver({ record, says: saying(202, { run }) });
    await ask("POST", CLEAN, { body: JSON.stringify(CLEAR) });

    return record;
  };

  test("is written once its machine says so, by kind and number and never by name", async () => {
    const record = await cleared();
    writeCleared(record, () => STORAGE, Date.now());

    expect(record.read(null, Date.now())).toMatchObject([
      {
        about: {
          run: RUN,
          back: "8100000000",
          stayed: "1",
          went: "worktrees:62,bun:1",
        },
        outcome: "done",
      },
    ]);
    expect(JSON.stringify(record.read(null, Date.now()))).not.toMatch(
      /private|home/u
    );
  });

  test.each([
    ["says nothing", undefined],
    ["has cleared nothing", { ...STORAGE, last: null }],
    ["tells of another run", { ...STORAGE, last: { ...LAST, run: `${RUN}0` } }],
  ])("stays open while its machine %s", async (_what, storage) => {
    const record = await cleared();
    writeCleared(record, () => storage, Date.now());

    expect(record.read(null, Date.now())).toMatchObject([
      { about: { run: RUN }, outcome: "started" },
    ]);
  });

  test("is not looked for once it was written, or after a day", async () => {
    const record = await cleared();
    expect(record.clearing(Date.now())).toHaveLength(1);
    expect(record.clearing(Date.now() + DAY_MS + 1000)).toEqual([]);

    writeCleared(record, () => STORAGE, Date.now());
    expect(record.clearing(Date.now())).toEqual([]);
  });
});

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const Served = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      storage: Schema.optional(Schema.Json),
    })
  ),
});

test("a clear is written down by the minute after its machine told how it ended, and the page reads the same", async () => {
  const key = dashedHubKey();

  const hub = durableObject({
    HUB_KEY: key.export({ format: "pem", type: "pkcs8" }),
  });

  const cookie = await pageCookie(hub.send);

  const page = async (method: string, pathname: string, body = "") => {
    const headers = { cookie, origin: ORIGIN };
    const reply = await hub.send(method, pathname, headers, body);

    return await reply.text();
  };

  const { code } = readJson(
    Code,
    await page("POST", "/api/enroll", '{"name":"edge-7"}')
  );

  const taken = await hub.send(
    "POST",
    "/api/enroll/take",
    {},
    JSON.stringify({ code })
  );

  const { end } = await hub.dial(readJson(Token, await taken.text()).token);

  end?.say(
    JSON.stringify({
      name: "edge-7",
      trusts: [fingerprint(publicKeyOf(key))],
      kind: "computer",
      vitals: {
        load: 0.1,
        memory: { used: 1, total: 2 },
        disk: { used: 61, total: 100 },
        cpu: null,
        network: null,
      },
      t3: null,
      platform: "linux",
      links: [],
      tailnet: null,
      daemon: { version: "0.5.0", ops: ["workspace"] },
      workspace: { user: "dev", heardAt: LAST.at, missing: null },
    })
  );

  const answering = setInterval(() => {
    const down = Schema.decodeUnknownOption(Down)(end?.heard.at(-1));

    if (Option.isSome(down)) {
      const { ask, id } = down.value;

      end?.say(
        JSON.stringify(
          ask === "challenge"
            ? { id, nonce: newNonce() }
            : { id, status: 202, body: JSON.stringify({ run: RUN }) }
        )
      );
    }
  }, 1);

  try {
    await page("POST", CLEAN, JSON.stringify(CLEAR));
  } finally {
    clearInterval(answering);
  }

  await hub.ring();
  expect(await page("GET", "/api/record")).toContain('"started"');

  end?.say(
    JSON.stringify({ kind: "workspace", workspace: { storage: STORAGE } })
  );
  await hub.ring();

  const told = await page("GET", "/api/record");
  expect(told).toContain('"went":"worktrees:62,bun:1"');
  expect(told).toContain('"done"');

  expect(readJson(Served, await page("GET", "/api/machines"))).toEqual({
    machines: [{ name: "edge-7", storage: STORAGE }],
  });
});

describe("a request to clear, as the machine reads it", () => {
  test("fits a machine's read with every line and every kind named", () => {
    const fields = {
      act: "clear",
      list: LIST,
      lines: [...CLEARED, ...ALL_LINES].join(","),
    };

    const { body } = signRequest(
      dashedHubKey(),
      new Date(),
      newNonce(),
      "clean",
      fields
    );

    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(Result.isSuccess(cleanAskOf(fields))).toBe(true);
  });

  test.each([
    { act: "clear", list: LIST, lines: "" },
    { act: "clear", list: LIST, lines: "worktrees," },
    { act: "clear", list: LIST, lines: "worktrees, bun" },
    { act: "clear", list: LIST, lines: "007" },
    { act: "clear", list: LIST, lines: "+7" },
    { act: "clear", list: LIST, lines: "7", unit: "ssh.service" },
    { act: "look", from: "0" },
    { act: "list", from: "" },
    { act: "constructor" },
    {},
  ])("does nothing for %j", (fields) => {
    expect(cleanAskOf(fields)).toEqual(Result.fail(CLEAN_REFUSED));
  });

  test("is lost without its list or its lines, and never clears more for it", () => {
    const whole = { act: "clear", list: LIST, lines: "worktrees,3" };

    for (const name of ["act", "list", "lines"] as const) {
      const { [name]: _lost, ...rest } = whole;
      expect(Result.isFailure(cleanAskOf(rest))).toBe(true);
    }
  });
});

test("a page of the longest lines fits one answer", () => {
  const page = {
    ...PAGE,
    lines: Array.from({ length: 50 }, (_, line) => ({
      line: 700 + line,
      kind: "worktrees",
      name: "n".repeat(60),
      repo: "r".repeat(39),
      merged: "no-commits",
      pull: 99_999,
      thread: null,
      back: 300_000_000,
    })),
  };

  expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(MAX_FRAME_BYTES);
});

test("only a clear may have done something when its answer is lost", () => {
  expect(lost("clean", "edge-7 did not answer", { act: "clear" })).toContain(
    "may have"
  );
  expect(lost("clean", "edge-7 did not answer", { act: "list" })).toBe(
    "edge-7 did not answer. Try again."
  );
});
