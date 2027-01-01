import { describe, expect, test } from "bun:test";

import { Http } from "@devbox/machine/http.ts";
import {
  MAX_SETUP_ACCOUNTS,
  MAX_SETUP_BYTES,
  MAX_SETUP_CHANGES,
  MAX_SETUP_MACHINES,
  MAX_SETUP_SKILLS,
} from "@devbox/machine/setup.ts";
import { Effect, Layer, Option, Schema } from "effect";

import { LISTED_TOOLS } from "../src/hub/mcp-tools.ts";
import { answerSetups } from "../src/hub/setups-answer.ts";
import type { SetupsAsk } from "../src/hub/setups-ask.ts";
import { freePort } from "../src/machine/proxy.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { noDotfiles } from "./support/dotfiles-store.ts";
import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { NO_GIVER } from "./support/giving.ts";
import { makeMachine } from "./support/host.ts";
import { KNOWN_MACHINE } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { nobody } from "./support/people.ts";
import { emptyRecord, fillingSql } from "./support/record.ts";
import { start, untilListening } from "./support/run.ts";
import {
  as,
  asked,
  inTurn,
  MACHINES,
  SETUP_HUBS,
  setupHub,
  SETUPS,
  tablesOf,
} from "./support/setup-hub.ts";

const GONE = "0123456789ab";
const WORK = "claudeAgent:claude_work";
const [ON, DESK, LAPTOP] = MACHINES;

const OTHER = {
  ...SIGNED_IN,
  user: { ...SIGNED_IN.user, id: "4343", login: "user-4343" },
};

const EMPTY = JSON.stringify({
  name: "Empty",
  machines: [],
  things: [],
  keeps: [],
});

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      by: Schema.Struct({ login: Schema.String }),
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

const many = <T>(length: number, one: (i: number) => T) =>
  Array.from({ length }, (_, i) => one(i));

const codexNo = (i: number) => asked("account", `codex:codex_${i}`);
const skillNo = (i: number) => asked("skill", `example/skills@s${i}`);

describe.each(SETUP_HUBS)("setups on %s", (_hub, over, sealer) => {
  test("are made, listed, changed, and end with the machines as they were", async () => {
    const { edit, listOf, make, one, send, setups, status } = setupHub(
      over,
      sealer
    );

    expect(await setups()).toEqual([]);

    const id = await make({
      machines: ["EDGE-7", DESK],
      things: [
        asked("agent", "codex"),
        asked("app", "t3"),
        asked("tool", "go"),
        asked("skill", "example/skills@review"),
        { ...asked("account", WORK), about: "#aabbcc" },
      ],
      keeps: [{ kind: "tool", id: "rust", machine: DESK, want: "has" }],
    });

    expect(await one(id)).toMatchObject({
      id,
      name: "Everyday",
      things: [
        ["agent", "codex", "Codex", null],
        ["app", "t3", "T3 Code", null],
        ["tool", "go", "Go", null],
        ["skill", "example/skills@review", "example/skills@review", null],
        ["account", WORK, "Work", "#aabbcc"],
      ].map(([kind, thing, name, about]) => ({
        kind,
        name,
        about,
        id: thing,
        by: "user-4242",
        state: "in",
      })),
      machines: [{ name: KNOWN_MACHINE }, { name: DESK }],
      keeps: [{ kind: "tool", id: "rust", machine: DESK, want: "has" }],
      waits: [],
      files: null,
    });

    const changed = await edit(id, {
      add: [asked("tool", "deno")],
      drop: [{ kind: "skill", id: "Example/Skills@review" }],
      keep: [
        { kind: "tool", id: "rust", machine: DESK, want: null },
        { kind: "tool", id: "go", machine: ON, want: "not" },
      ],
      join: [LAPTOP],
      leave: ["DESK-1"],
      name: "Every day",
    });

    const now = await one(id);

    expect(changed.status).toBe(200);
    expect(JSON.parse(changed.body)).toEqual(now);
    expect(now).toMatchObject({
      name: "Every day",
      machines: [{ name: KNOWN_MACHINE }, { name: LAPTOP }],
      keeps: [{ id: "go", machine: KNOWN_MACHINE, want: "not" }],
    });
    expect(Object.fromEntries(await listOf(id))).toEqual({
      codex: "in",
      deno: "in",
      "example/skills@review": "out",
      go: "in",
      t3: "in",
      [WORK]: "in",
    });

    expect(await send("DELETE", `${SETUPS}/${id}`)).toEqual({
      status: 200,
      body: `{"id":"${id}"}\n`,
    });
    expect(await setups()).toEqual([]);
    expect(await status("DELETE", `${SETUPS}/${id}`)).toBe(404);
  });

  test("take a role: the reads a viewer's, and a change an owner's", async () => {
    const { make, status } = setupHub(over, sealer);
    const id = await make();

    const requests = [
      ["GET", SETUPS, ""],
      ["GET", `${SETUPS}/${id}/changes`, ""],
      ["POST", SETUPS, EMPTY],
      ["PUT", `${SETUPS}/${id}`, '{"name":"Mine"}'],
      ["DELETE", `${SETUPS}/${id}`, ""],
    ] as const;

    const refused = await inTurn(requests, async ([method, url, body]) => [
      await status(method, url, { body, caller: as("viewer") }),
      await status(method, url, { body, caller: as("member") }),
      await status(method, url, { body, caller: SIGNED_OUT }),
    ]);

    expect(refused).toEqual(
      [200, 200, 403, 403, 403].map((code) => [code, code, 401])
    );

    const owners = await inTurn(
      requests,
      async ([method, url, body]) => await status(method, url, { body })
    );

    expect(owners).toEqual([200, 200, 201, 200, 200]);
  });

  test("both hold what two owners change at once, and the last wins on one thing", async () => {
    const { change, changes, edited, listOf, make } = setupHub(over, sealer);

    const id = await make({
      things: [asked("tool", "go"), asked("tool", "rust")],
    });

    await Promise.all([
      edited(id, { add: [asked("agent", "codex")] }),
      edited(id, { drop: [asked("tool", "go")] }, OTHER),
    ]);

    expect(Object.fromEntries(await listOf(id))).toEqual({
      codex: "in",
      go: "out",
      rust: "in",
    });

    await change(id, { drop: [asked("agent", "codex")] });
    await change(id, { add: [asked("agent", "codex")] }, OTHER);

    const { changes: log } = await changes(id);

    expect(await listOf(id)).toContainEqual(["codex", "in"]);

    const said = log.map(
      ({ by, what }) => `${by} ${Object.keys(what).toSorted().join(",")}`
    );

    expect([...said.slice(0, 2), ...said.slice(4)]).toEqual([
      "user-4343 add",
      "user-4242 drop",
      "user-4242 add,name,shares",
    ]);
    expect(said.slice(2, 4).toSorted()).toEqual([
      "user-4242 add",
      "user-4343 drop",
    ]);
  });

  test("say nothing in the log of what was so already", async () => {
    const { change, changes, make, one, sql } = setupHub(over, sealer);

    const id = await make({
      machines: [ON],
      things: [asked("tool", "go"), asked("account", WORK)],
      keeps: [{ kind: "tool", id: "rust", machine: ON, want: "has" }],
    });

    const before = [await one(id), tablesOf(sql)];

    await change(id, {
      add: [asked("tool", "go"), asked("account", WORK), asked("tool", "go")],
      drop: [asked("tool", "deno")],
      keep: [
        { kind: "tool", id: "rust", machine: "EDGE-7", want: "has" },
        { kind: "tool", id: "go", machine: ON, want: null },
      ],
      join: [ON],
      leave: [LAPTOP],
      name: "Everyday",
    });

    const { changes: log } = await changes(id);

    expect([await one(id), tablesOf(sql)]).toEqual(before);
    expect(log).toHaveLength(1);
  });

  test("keep the newest changes, a page at a time", async () => {
    const { change, changes, make, status } = setupHub(over, sealer);
    const id = await make();
    const names = many(MAX_SETUP_CHANGES + 20, (i) => `Everyday ${i}`);

    await inTurn(names, async (name) => {
      await change(id, { name });
    });

    const pagesFrom = async (
      before: string | null
    ): Promise<readonly unknown[]> => {
      if (before === null) {
        return [];
      }

      const page = await changes(id, before);
      const older = page.before === null ? null : `?before=${page.before}`;

      return [
        ...page.changes.map(({ what }) => what.name),
        ...(await pagesFrom(older)),
      ];
    };

    expect(await pagesFrom("")).toEqual(
      names.toReversed().slice(0, MAX_SETUP_CHANGES)
    );
    expect(
      await status("GET", `${SETUPS}/${id}/changes?before=1%20OR%201`)
    ).toBe(400);
  });

  test("have a machine in one of them only", async () => {
    const { add, edited, make, setups } = setupHub(over, sealer);
    await make({ machines: [ON] });

    const taken = await add({ name: "Other", machines: [DESK, "EDGE-7"] });

    expect(taken.status).toBe(409);
    expect(JSON.parse(taken.body)).toEqual({
      error: `Nothing was saved. ${KNOWN_MACHINE} shares Everyday already. Take it out of there first.`,
    });
    expect(await setups()).toHaveLength(1);

    const second = await make({ name: "Servers", machines: [DESK] });

    expect(await edited(second, { join: [ON] })).toBe(409);
    expect(await edited(second, { join: ["made-up"] })).toBe(422);
  });

  test("have one name each, also beside dotfiles", async () => {
    const { added, edited, make } = setupHub(over, sealer);
    const id = await make();
    await make({ name: "Servers" });

    const names = [
      "SERVERS",
      "devbox",
      "",
      " Mine",
      "Two\nlines",
      "x".repeat(61),
    ];

    const statuses = await inTurn(names, async (name) => [
      await edited(id, { name }),
      await added({ name }),
    ]);

    expect(statuses).toEqual([
      [409, 409],
      [409, 409],
      [422, 422],
      [422, 422],
      [422, 422],
      [422, 422],
    ]);
    expect(await edited(id, { name: "EVERYDAY" })).toBe(200);
  });

  test("take no more than fits", async () => {
    const machines = many(MAX_SETUP_MACHINES, (i) => `m-${i}`);

    const { added, edited, make, setups } = setupHub(over, sealer, {
      others: machines,
    });

    const id = await make();

    const statuses = await inTurn(
      [
        { things: many(MAX_SETUP_ACCOUNTS + 1, codexNo) },
        { things: many(MAX_SETUP_SKILLS + 1, skillNo) },
        { machines: [ON, ...machines] },
      ],
      async (given) => await added({ name: "Many", ...given })
    );

    expect(statuses).toEqual([409, 409, 409]);
    expect(
      await added({
        machines,
        name: "Many",
        things: [
          ...many(MAX_SETUP_ACCOUNTS, codexNo),
          ...many(MAX_SETUP_SKILLS, skillNo),
        ],
      })
    ).toBe(201);
    expect(
      await edited(id, {
        add: [
          asked("account", "codex:shared_1"),
          asked("account", "claudeAgent:Shared_1"),
        ],
      })
    ).toBe(409);

    await inTurn(
      many(18, (i) => `Setup ${i}`),
      async (name) => await make({ name })
    );

    expect(await setups()).toHaveLength(20);
    expect(await added({ name: "One more" })).toBe(409);
  });

  test.each([
    ["agent", "clippy"],
    ["agent", "codex; true"],
    ["app", "../t3"],
    ["tool", "go@latest"],
    ["skill", "not-a-ref"],
    ["skill", "example/skills@$(true)"],
    ["skill", "https://example.com/skills"],
    ["account", "claudeAgent:claudeAgent"],
    ["account", "codex:codex"],
    ["account", "claudeAgent:../../.ssh"],
    ["account", "cursor:cursor_2"],
    ["account", "claude_work"],
  ] as const)("hold no %s named %p", async (kind, id) => {
    const { add, edit, make, setups } = setupHub(over, sealer);
    const setup = await make({ machines: [ON] });
    const bad = asked(kind, id);

    const replies = [
      await add({ name: "Other", things: [bad] }),
      await edit(setup, { add: [bad] }),
      await edit(setup, { keep: [{ kind, id, machine: ON, want: "has" }] }),
      await edit(setup, { keep: [{ kind, id, machine: ON, want: "not" }] }),
    ];

    expect(replies.map(({ status }) => status)).toEqual([422, 422, 422, 422]);
    expect(replies.map(({ body }) => body).join("")).not.toContain(id);
    expect(await setups()).toMatchObject([{ things: [], keeps: [] }]);
  });

  test.each([
    [422, { name: "Two\nlines" }],
    [422, { name: "\u202Eevil" }],
    [422, { name: "" }],
    [422, { about: "red" }],
    [422, { about: "url(https://example.com)" }],
    [400, { home: "/home/made-up" }],
    [400, { email: "made-up@example.com" }],
  ])("answer %p to an account with %p", async (code, more) => {
    const { edited, make, setups } = setupHub(over, sealer);
    const id = await make();
    const account = { ...asked("account", WORK), ...more };

    expect(await edited(id, { add: [account] })).toBe(code);
    expect(await setups()).toMatchObject([{ things: [] }]);
  });

  test("put nothing in and out at once, and keep nothing for a stranger", async () => {
    const { change, edited, make, one } = setupHub(over, sealer);
    const id = await make({ machines: [ON] });
    const go = asked("tool", "go");
    const keep = [{ ...go, machine: DESK, want: "not" as const }];

    expect(await edited(id, { add: [go], drop: [go] })).toBe(422);
    expect(await edited(id, { join: [DESK], leave: ["DESK-1"] })).toBe(422);
    expect(await edited(id, { keep })).toBe(409);

    await change(id, { keep, join: [DESK] });

    expect(await one(id)).toMatchObject({ keeps: [{ machine: DESK }] });
  });

  test("answer what they are not asked for in words", async () => {
    const { make, status } = setupHub(over, sealer);
    const id = await make();

    const statuses = await inTurn(
      [
        ["PATCH", SETUPS, ""],
        ["GET", `${SETUPS}/${id}`, ""],
        ["POST", `${SETUPS}/${id}/changes`, ""],
        ["PUT", `${SETUPS}/${GONE}`, "{}"],
        ["PUT", `${SETUPS}/devbox`, "{}"],
        ["DELETE", `${SETUPS}/..%2F..`, ""],
        ["GET", `${SETUPS}/${GONE}/changes`, ""],
        ["POST", SETUPS, "{"],
        ["POST", SETUPS, '{"name":"Mine"}'],
        ["PUT", `${SETUPS}/${id}`, '{"things":[]}'],
      ] as const,
      async ([method, url, body]) => await status(method, url, { body })
    );

    expect(statuses).toEqual([
      405, 405, 405, 404, 404, 404, 404, 400, 400, 400,
    ]);
  });

  test("are in the record by who asked, with ids and no name of an account", async () => {
    const { change, edited, make, send } = setupHub(over, sealer);

    const id = await make({
      machines: [ON],
      things: [asked("account", WORK, "made-up@example.com")],
    });

    await change(id, { add: [asked("tool", "go")], leave: [ON] }, OTHER);
    await edited(id, { name: "Mine" }, as("member"));
    await send("DELETE", `${SETUPS}/${id}`);

    const { body } = await send("GET", "/api/record");
    const { rows } = readJson(Rows, body);

    expect(
      rows.map(({ about, action, by, outcome }) => [
        action,
        by.login,
        about,
        outcome,
      ])
    ).toEqual([
      ["remove-setup", "user-4242", { setup: "Everyday" }, "done"],
      [
        "change-setup",
        "user-4242",
        { setup: "Everyday", name: "Mine" },
        "refused",
      ],
      [
        "change-setup",
        "user-4343",
        { setup: "Everyday", added: "go", left: KNOWN_MACHINE },
        "done",
      ],
      [
        "add-setup",
        "user-4242",
        { setup: "Everyday", added: "claude_work", joined: KNOWN_MACHINE },
        "done",
      ],
    ]);
    expect(body).not.toContain("made-up@example.com");
  });

  test("change whole or not at all where the disk is full", async () => {
    const { fill, sql } = fillingSql();

    const { added, edited, make, one, status } = setupHub(over, sealer, {
      sql,
    });

    const id = await make({ things: [asked("tool", "go")] });
    const before = [await one(id), tablesOf(sql)];

    fill(true);

    expect([
      await edited(id, { drop: [asked("tool", "go")], join: [ON] }),
      await added({ name: "Other" }),
      await status("DELETE", `${SETUPS}/${id}`),
    ]).toEqual([503, 503, 503]);

    fill(false);

    expect([await one(id), tablesOf(sql)]).toEqual(before);
  });
});

describe("the body of a setup", () => {
  const LONG = " ".repeat(MAX_SETUP_BYTES + 1);
  const FITS = EMPTY.padEnd(MAX_SETUP_BYTES);

  test("is read up to its limit by the hub on Cloudflare", async () => {
    const hub = durableObject(githubSettings(ORIGIN));
    const cookie = await pageCookie(hub.send);

    const codes = await inTurn([LONG, FITS], async (body) => {
      const answered = await hub.fetch(
        new Request(`${ORIGIN}${SETUPS}`, {
          body,
          method: "POST",
          headers: { cookie, host: new URL(ORIGIN).host },
        })
      );

      return answered.status;
    });

    expect(codes).toEqual([413, 201]);
  });

  test("is read up to its limit by devbox hub", async () => {
    const port = await Effect.runPromise(freePort);
    const base = `http://127.0.0.1:${port}`;
    const m = makeMachine();

    const hub = start(
      { HOME: m.home, ...githubSettings(base) },
      ["hub", "--port", String(port), "--ui", m.home],
      { machine: m }
    );

    await untilListening(hub);
    const cookie = await signedInCookie(base);

    const codes = await inTurn([LONG, FITS], async (body) => {
      const answered = await fetch(`${base}${SETUPS}`, {
        body,
        headers: { cookie },
        method: "POST",
      });

      return answered.status;
    });

    await hub.stop();

    expect(codes).toEqual([413, 201]);
  });
});

describe("an agent's token", () => {
  test.each([
    { ask: "setups" },
    { ask: "setup-changes", id: GONE, before: null },
    { ask: "add-setup", name: "Mine", first: {} },
    { ask: "change-setup", id: GONE, edit: {} },
    { ask: "remove-setup", id: GONE },
    {
      ask: "give",
      id: GONE,
      asked: { machines: ["edge-7"], things: [], restart: false },
    },
    { ask: "cancel-wait", id: GONE, wait: GONE },
  ] satisfies SetupsAsk[])("gets nothing of $ask", async (ask) => {
    const reply = await Effect.runPromise(
      answerSetups(ask, {
        dotfiles: noDotfiles(),
        give: NO_GIVER,
        atomically: (write) => write(),
        record: emptyRecord(),
        people: nobody(),
        by: Option.some({
          kind: "agent",
          held: {
            id: "1",
            name: "Made up",
            machines: "all",
            deploys: [],
            madeBy: null,
            madeAt: null,
            endsAt: null,
            usedAt: null,
            ended: false,
          },
        }),
        now: () => 0,
        machines: () => [],
      }).pipe(Effect.provide(Layer.succeed(Http, makeMachine().http)))
    );

    expect(reply.status).toBe(403);
  });

  test("has no tool that says a word of them", () => {
    expect(JSON.stringify(LISTED_TOOLS)).not.toMatch(/setup/iu);
  });
});
