import { describe, expect, test } from "bun:test";

import { MAX_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import {
  BACKUP_NOT_STARTED,
  BACKUP_SETTINGS_REFUSED,
  BACKUP_STILL_ON,
  BACKUP_UNOPENED,
  MOST_SEALED_CHARS,
  NO_BACKUP_SETTINGS,
  NO_BACKUP_TIMER,
} from "@devbox/machine/backup-settings.ts";
import {
  ALREADY_RUNNING,
  newNonce,
  notAllowed,
  signRequest,
} from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { recordIn } from "../src/hub/record.ts";
import { SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const BACKUP = "/api/machines/edge-7/backup-memory";

const SETTINGS = `B${"s".repeat(MOST_SEALED_CHARS - 1)}`;

const RUN = "20261230T030000000Z-a1b2c3";

const STARTED = saying(202, { asked: true, run: RUN });

const ErrorSaid = Schema.Struct({ error: Schema.String });

describe.each(HUBS)("the backups of agent memory, over %s", (_hub, hubOver) => {
  test("are turned on, started, brought back and turned off, and the hub signs what was asked and nothing else", async () => {
    const { ask, asked } = hubOver({ says: STARTED });

    const asks = [
      { act: "turn-on", settings: SETTINGS },
      { act: "turn-on" },
      { act: "run" },
      { act: "restore", snapshot: "1a2b3c4d" },
      { act: "turn-off" },
    ] as const;

    const replies = await Array.fromAsync(
      asks,
      async (body) => await ask("POST", BACKUP, { body: JSON.stringify(body) })
    );

    expect(
      replies.map(({ body, status }) => ({ status, text: String(body).trim() }))
    ).toEqual(
      asks.map(() => ({
        status: 202,
        text: JSON.stringify({ asked: true, run: RUN }),
      }))
    );
    expect(asked).toEqual(
      asks.map((each) => ({ do: "backup-memory", ...each }))
    );
  });

  test("take the longest settings a machine opens in a request a machine reads", () => {
    const { body } = signRequest(
      dashedHubKey(),
      new Date(),
      newNonce(),
      "backup-memory",
      { act: "turn-on", settings: SETTINGS }
    );

    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
  });

  test("are refused before anything is signed when a field is missing, odd or of another act", async () => {
    const { ask, asked } = hubOver({ says: STARTED });

    const bodies = [
      "",
      "null",
      ...[
        {},
        { act: "delete" },
        { act: "turn-on", settings: "" },
        { act: "turn-on", settings: "a b" },
        { act: "turn-on", settings: `${SETTINGS}s` },
        { act: "turn-on", settings: { password: "made-up" } },
        { act: "turn-on", repository: "s3:https://elsewhere.example.com/a" },
        { act: "run", settings: SETTINGS },
        { act: "run", snapshot: "1a2b3c4d" },
        { act: "restore" },
        { act: "restore", snapshot: "--target=/" },
        { act: "restore", snapshot: "" },
        { act: "restore", snapshot: "1a2b3c4d", folder: "/etc" },
        { act: "turn-off", by: "somebody-else" },
      ].map((body) => JSON.stringify(body)),
    ];

    const replies = await Array.fromAsync(
      bodies,
      async (body) => await ask("POST", BACKUP, { body })
    );

    expect(replies.map(({ status }) => status)).toEqual(bodies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("are only for who is signed in, and only a POST asks for them", async () => {
    const { ask, asked } = hubOver({ says: STARTED });
    const body = JSON.stringify({ act: "run" });

    expect(
      await ask("POST", BACKUP, { body, caller: SIGNED_OUT })
    ).toMatchObject({ status: 401 });
    expect(await ask("GET", BACKUP)).toMatchObject({ status: 405 });
    expect(asked).toEqual([]);
  });

  test.each([
    [409, BACKUP_UNOPENED, 409, "gets the new one within a minute"],
    [400, BACKUP_SETTINGS_REFUSED, 400, "Check each field, then try again."],
    [409, NO_BACKUP_SETTINGS, 409, "edge-7 has no backups set up."],
    [409, NO_BACKUP_TIMER, 409, "Run devbox backup run on it."],
    [502, BACKUP_NOT_STARTED, 502, "Run devbox backup run on it to see why."],
    [502, BACKUP_STILL_ON, 502, "its backups are still on. Try again."],
    [409, ALREADY_RUNNING, 409, "is already running something"],
    [400, "this spoke does not do that", 409, "devbox"],
    [
      403,
      notAllowed("backup-memory"),
      403,
      "does not allow backing up what agents remember",
    ],
  ])(
    "say what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });

      const reply = await ask("POST", BACKUP, {
        body: JSON.stringify({ act: "run" }),
      });

      expect(reply.status).toBe(replied);
      expect(readJson(ErrorSaid, String(reply.body)).error).toContain(says);
    }
  );

  test("leave in the record what was asked, and never the sealed settings", async () => {
    const sql = memorySql();

    const { ask } = hubOver({
      record: recordIn(databaseOver(sql)),
      says: STARTED,
    });

    await ask("POST", BACKUP, {
      body: JSON.stringify({ act: "turn-on", settings: SETTINGS }),
    });
    await ask("POST", BACKUP, {
      body: JSON.stringify({ act: "restore", snapshot: "1a2b3c4d" }),
    });

    const kept = JSON.stringify(sql("SELECT * FROM record"));
    expect(kept).toContain("backup-memory");
    expect(kept).toContain("turn-on");
    expect(kept).toContain("1a2b3c4d");
    expect(kept).not.toContain(SETTINGS.slice(0, 40));
  });
});
