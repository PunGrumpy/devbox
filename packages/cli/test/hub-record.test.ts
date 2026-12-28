import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { notAllowed } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { databaseFile, databaseIn } from "../src/hub/database-file.ts";
import {
  MAX_RECORD_ROWS,
  RECORD_MS,
  RECORD_PAGE,
  recordIn,
} from "../src/hub/record.ts";
import type { Sql } from "../src/hub/record.ts";
import { SIGNED_OUT } from "./support/callers.ts";
import { machineOver, PROJECT, saying, workerOver } from "./support/devboxd.ts";
import type { Says } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { databaseOver, emptyRecord, memorySql } from "./support/record.ts";
import "./support/tmp.ts";
import { BOTH_TOKENS, DEPLOY_TOKEN } from "./support/tokens.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const EDGE = "/api/machines/edge-7";
const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const PERSON = { kind: "person", id: "4242", login: "user-4242" } as const;

const OWNER = { ...PERSON, role: "owner" } as const;

const REBOOT = {
  action: "reboot",
  machine: "edge-7",
  about: {},
} as const;

const NEW_MACHINE = {
  name: "edge-9",
  user: "made-up-user",
  host: "192.0.2.7",
  port: 22,
  jump: null,
  agents: [],
  apps: [],
  tools: [],
};

const DEPLOYING = saying(202, { project: "web", release: "5" });

const Rows = Schema.Struct({
  next: Schema.NullOr(Schema.Number),
  rows: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      at: Schema.String,
      by: Schema.Struct({
        kind: Schema.String,
        id: Schema.optionalKey(Schema.String),
        login: Schema.optionalKey(Schema.String),
      }),
      action: Schema.String,
      machine: Schema.NullOr(Schema.String),
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

const failing: Sql = () => {
  throw new Error("database or disk is full");
};

const home = () => mkdtempSync(path.join(tmpdir(), "hub-record-"));

const kept = (sql: Sql) => JSON.stringify(sql("SELECT * FROM record"));

describe.each(HUBS)("the record of who asked for what, on %s", (_hub, over) => {
  const playing = (says: Says = DEPLOYING, sql: Sql = memorySql()) => {
    const { ask, asked } = over({ says, record: recordIn(databaseOver(sql)) });

    const rows = async () => {
      const read = await ask("GET", "/api/record");

      return readJson(Rows, String(read.body)).rows;
    };

    const status = async (...asking: Parameters<typeof ask>) => {
      const reply = await ask(...asking);

      return reply.status;
    };

    return { ask, asked, rows, sql, status };
  };

  test("says who asked, for what, where, and how it went", async () => {
    const { ask, rows } = playing();
    await ask("POST", `${EDGE}/deploy`, { body: '{"project":"web"}' });

    expect(await rows()).toMatchObject([
      {
        by: PERSON,
        action: "deploy",
        machine: "edge-7",
        about: { project: "web" },
        outcome: "started",
      },
    ]);
  });

  test("has the row before the machine hears of it", async () => {
    const sql = memorySql();
    const heard: string[] = [];

    const { ask } = playing(() => {
      heard.push(kept(sql));

      return DEPLOYING();
    }, sql);

    await ask("POST", `${EDGE}/deploy`, { body: '{"project":"web"}' });

    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain('"action":"deploy"');
    expect(heard[0]).toContain('"status":null');
  });

  test("says under way until the machine answers, and not once the hub restarts", async () => {
    const sql = memorySql();
    const record = recordIn(databaseOver(sql));
    const seen: (string | undefined)[] = [];

    const { ask } = over({
      record,
      says: () => {
        seen.push(
          record.read(null, Date.now())[0]?.outcome,
          recordIn(databaseOver(sql)).read(null, Date.now())[0]?.outcome
        );

        return DEPLOYING();
      },
    });

    await ask("POST", `${EDGE}/deploy`, { body: '{"project":"web"}' });

    expect(seen).toEqual(["under-way", "unknown"]);
    expect(record.read(null, Date.now())[0]?.outcome).toBe("started");
  });

  test("asks the machine nothing when the row cannot be written", async () => {
    const { ask, asked, status: statusOf } = playing(DEPLOYING, failing);

    const { body, status } = await ask("POST", `${EDGE}/deploy`, {
      body: '{"project":"web"}',
    });

    expect(status).toBe(503);
    expect(String(body)).toContain("so it did nothing");
    expect(asked).toEqual([]);
    expect(await statusOf("GET", "/api/record")).toBe(503);
  });

  test("still reads a machine's journal then, and never writes a read down", async () => {
    const journal = saying(200, { unit: "ssh.service", lines: [], cut: false });
    const read = `${EDGE}/journal?unit=ssh.service&lines=5`;
    const unwritten = playing(journal, failing);
    expect(await unwritten.status("GET", read)).toBe(200);

    const { ask: again, rows } = playing(journal);
    await again("GET", read);
    expect(await rows()).toEqual([]);
  });

  test("tells a change the machine refused from one it never answered", async () => {
    const refused = playing(saying(403, { error: notAllowed("reboot") }));
    await refused.ask("POST", `${EDGE}/reboot`);
    expect(await refused.rows()).toMatchObject([{ outcome: "refused" }]);

    const dropped = playing(() => null);
    await dropped.ask("POST", `${EDGE}/reboot`);
    expect(await dropped.rows()).toMatchObject([{ outcome: "unknown" }]);
  });

  test("holds no value of a secret, no source of a project and no address of a new machine", async () => {
    const { ask, asked, rows, sql } = playing();
    const sealed = `B${"s".repeat(159)}`;

    await ask("POST", `${EDGE}/project-secret`, {
      body: JSON.stringify({ project: "web", name: "TOKEN", sealed }),
    });

    await ask("POST", `${EDGE}/project`, {
      body: JSON.stringify(PROJECT.spec),
    });

    await ask("POST", `${EDGE}/install`, {
      body: JSON.stringify(NEW_MACHINE),
    });

    expect(asked.map((each) => each.do)).toEqual([
      "project-secret",
      "project",
      "install",
    ]);

    const written = await rows();

    expect(written.map(({ about }) => about)).toEqual([
      { name: "edge-9" },
      { project: "web" },
      { project: "web", name: "TOKEN", act: "write" },
    ]);

    for (const hidden of [sealed, "source", "made-up-user", "192.0.2.7"]) {
      expect(kept(sql)).not.toContain(hidden);
    }
  });

  test("needs a sign-in, takes GET only, and an id it gave", async () => {
    const { status } = playing();
    const caller = SIGNED_OUT;
    expect(await status("GET", "/api/record", { caller })).toBe(401);
    expect(await status("DELETE", "/api/record")).toBe(405);
    expect(await status("GET", "/api/record?before=x")).toBe(400);
  });
});

describe("what only the hub on Cloudflare is asked", () => {
  test("a deploy by an agent is written down as an agent's", async () => {
    const record = emptyRecord();

    const { ask } = workerOver({
      record,
      says: DEPLOYING,
      tokens: BOTH_TOKENS,
    });

    await ask("POST", "/mcp", {
      caller: SIGNED_OUT,
      headers: { authorization: `Bearer ${DEPLOY_TOKEN}` },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "deploy_project",
          arguments: { machine: "edge-7", project: "web" },
        },
      }),
    });

    expect(record.read(null, Date.now())).toMatchObject([
      {
        by: { kind: "agent", name: "Deployer" },
        action: "deploy",
        about: { project: "web" },
      },
    ]);
  });

  test("a row from before each agent had a token of its own names no agent", () => {
    const sql = memorySql();
    const record = recordIn(databaseOver(sql));
    expect(record.read(null, Date.now())).toEqual([]);

    sql(
      "INSERT INTO record (at, action, machine, about, status) VALUES (?, 'deploy', 'edge-7', '{}', 202)",
      Date.now()
    );

    expect(record.read(null, Date.now())).toMatchObject([
      { by: { kind: "agent" }, action: "deploy", outcome: "started" },
    ]);
  });

  test("a machine's code and its removal are written down, without the code", async () => {
    const sql = memorySql();
    const record = recordIn(databaseOver(sql));
    const { ask } = workerOver({ record });

    const made = await ask("POST", "/api/enroll", {
      body: '{"name":"edge-9"}',
    });

    await ask("DELETE", "/api/machines/edge-9");

    const { code } = readJson(
      Schema.Struct({ code: Schema.String }),
      String(made.body)
    );

    expect(record.read(null, Date.now())).toMatchObject([
      { action: "forget", machine: "edge-9", outcome: "done" },
      { action: "enroll", machine: "edge-9", outcome: "done" },
    ]);
    expect(kept(sql)).not.toContain(code);
  });

  test.each([
    ["/api/enroll", { name: "edge-9" }],
    [`${EDGE}/install`, NEW_MACHINE],
  ])("makes no code for %s when the record takes no row", async (url, body) => {
    const kv = memoryKv();
    const { ask } = workerOver({ kv, record: recordIn(databaseOver(failing)) });
    const made = await ask("POST", url, { body: JSON.stringify(body) });

    expect(made.status).toBe(503);
    expect(kv.list("code:")).toEqual([]);
  });
});

const askedTimes = (times: number, now = NOW, sql: Sql = memorySql()) => {
  const record = recordIn(databaseOver(sql));

  for (let i = 0; i < times; i += 1) {
    record.begin(OWNER, REBOOT, now);
  }

  return record;
};

describe("how much the record keeps", () => {
  test("is read a page at a time, newest first, until there is no more", async () => {
    const { ask } = workerOver({
      record: askedTimes(RECORD_PAGE + 1, Date.now()),
    });

    const pageAt = async (url: string) => {
      const read = await ask("GET", url);

      return readJson(Rows, String(read.body));
    };

    const first = await pageAt("/api/record");
    expect(first.rows.map(({ id }) => id)).toEqual(
      Array.from({ length: RECORD_PAGE }, (_, i) => RECORD_PAGE + 1 - i)
    );
    expect(first.next).toBe(2);

    const last = await pageAt(`/api/record?before=${first.next}`);
    expect(last.rows.map(({ id }) => id)).toEqual([1]);
    expect(last.next).toBeNull();
  });

  test("drops what is older than 90 days, and never shows it meanwhile", () => {
    const sql = memorySql();
    const record = askedTimes(1, NOW, sql);
    const later = NOW + RECORD_MS + 1;
    expect(record.read(null, later)).toEqual([]);

    record.begin(OWNER, REBOOT, later);
    expect(sql("SELECT id FROM record")).toEqual([{ id: 2 }]);
  });

  test("past its cap drops the oldest rows of whoever has the most, and gives no id twice", () => {
    const sql = memorySql();
    const record = recordIn(databaseOver(sql));
    const busy = { ...OWNER, id: "7", login: "busy" };
    record.begin(OWNER, REBOOT, NOW);
    record.begin(busy, REBOOT, NOW);

    sql(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
       INSERT INTO record (at, person, login, action, about)
       SELECT ?, '7', 'busy', 'reboot', '{}' FROM n`,
      MAX_RECORD_ROWS - 2,
      NOW
    );

    expect(record.begin(busy, REBOOT, NOW)).toBe(MAX_RECORD_ROWS + 1);
    expect(sql("SELECT COUNT(*) AS rows FROM record")).toEqual([
      { rows: MAX_RECORD_ROWS },
    ]);
    expect(sql("SELECT id FROM record ORDER BY id LIMIT 2")).toEqual([
      { id: 1 },
      { id: 3 },
    ]);
  });
});

describe("the record of a hub on a machine", () => {
  test("outlives the hub, in a file only its owner reads", () => {
    const file = databaseFile(home());
    recordIn(databaseIn(file)).begin(OWNER, REBOOT, NOW);

    expect(recordIn(databaseIn(file)).read(null, NOW)).toMatchObject([
      { by: PERSON, action: "reboot", outcome: "unknown" },
    ]);
    expect(statSync(file).mode % 0o1000).toBe(0o600);
  });

  test("takes rows again once its file can be opened", () => {
    const file = databaseFile(home());
    const folder = path.dirname(file);
    mkdirSync(path.dirname(folder), { recursive: true });
    writeFileSync(folder, "in the way");
    const record = recordIn(databaseIn(file));
    expect(() => record.begin(OWNER, REBOOT, NOW)).toThrow();

    rmSync(folder);
    expect(record.begin(OWNER, REBOOT, NOW)).toBe(1);
  });
});
