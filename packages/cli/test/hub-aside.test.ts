import { describe, expect, test } from "bun:test";

import {
  ALREADY_RUNNING,
  notAllowed,
  WORKSPACE_NOT_ALLOWED,
} from "@devbox/machine/signed.ts";
import {
  ASIDE_FAILED,
  ASIDE_HALFWAY,
  ASIDE_REFUSED,
  ASIDE_TAKEN,
} from "@devbox/machine/skill-aside.ts";
import { SKILLS_CHANGED } from "@devbox/machine/skills-list.ts";
import { Schema } from "effect";

import { recordIn } from "../src/hub/record.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const ASIDE = "/api/machines/edge-7/aside";

const REV = "0123456789ab";

const PRESS = { act: "off", list: REV, at: 12 };

const TOLD = { act: "off", links: 3, left: 0 };

const ErrorSaid = Schema.Struct({ error: Schema.String });

const errorIn = (reply: { readonly body: string | Uint8Array }) =>
  readJson(ErrorSaid, String(reply.body)).error;

describe.each(HUBS)("taking a skill off, over %s", (_hub, hubOver) => {
  test("signs the act, the list and the place, and nothing else", async () => {
    const { ask, asked } = hubOver({ says: saying(200, TOLD) });

    await Array.fromAsync(
      [PRESS, { ...PRESS, act: "back", at: 0 }],
      async (body) => await ask("POST", ASIDE, { body: JSON.stringify(body) })
    );

    expect(asked).toEqual([
      { do: "aside", act: "off", list: REV, lines: "12" },
      { do: "aside", act: "back", list: REV, lines: "0" },
    ]);
  });

  test("answers the machine's counts, and passes on no field the hub does not know", async () => {
    const { ask } = hubOver({
      says: saying(200, { ...TOLD, name: "a-private-skill" }),
    });

    const reply = await ask("POST", ASIDE, { body: JSON.stringify(PRESS) });

    expect(reply.status).toBe(200);
    expect(readJson(Schema.Json, String(reply.body))).toEqual(TOLD);
  });

  test("is refused before anything is signed when a field is missing, odd or too many", async () => {
    const { ask, asked } = hubOver({ says: saying(200, TOLD) });

    const bodies = [
      "",
      "null",
      ...[
        {},
        { ...PRESS, act: "delete" },
        { act: "off", at: 12 },
        { act: "off", list: REV },
        { list: REV, at: 12 },
        { ...PRESS, list: "../../etc" },
        { ...PRESS, at: "a-private-skill" },
        { ...PRESS, at: "12" },
        { ...PRESS, at: [12] },
        { ...PRESS, at: "all" },
        { ...PRESS, at: -1 },
        { ...PRESS, at: 1.5 },
        { ...PRESS, at: 1000 },
        { ...PRESS, name: "a-private-skill" },
      ].map((body) => JSON.stringify(body)),
    ];

    const replies = await Array.fromAsync(
      bodies,
      async (body) => await ask("POST", ASIDE, { body })
    );

    expect(replies.map(({ status }) => status)).toEqual(bodies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("is for an owner alone, and only a POST asks for it", async () => {
    const { ask, asked } = hubOver({ says: saying(200, TOLD) });
    const body = JSON.stringify(PRESS);

    const replies = await Array.fromAsync(
      [
        SIGNED_OUT,
        { ...SIGNED_IN, role: "viewer" } as const,
        { ...SIGNED_IN, role: "member" } as const,
      ],
      async (caller) => await ask("POST", ASIDE, { body, caller })
    );

    expect(replies.map(({ status }) => status)).toEqual([401, 403, 403]);
    expect(await ask("GET", ASIDE)).toMatchObject({ status: 405 });
    expect(asked).toEqual([]);
  });

  test.each([
    [409, SKILLS_CHANGED, 412, "so nothing was done"],
    [409, ALREADY_RUNNING, 409, "is already running something"],
    [409, ASIDE_TAKEN, 409, "so nothing was put back"],
    [500, ASIDE_FAILED, 502, "everything is as it was"],
    [500, ASIDE_HALFWAY, 502, "Nothing is lost"],
    [400, ASIDE_REFUSED, 409, "Update it, then try again."],
    [400, "this spoke does not do that", 409, "Update it, then try again."],
    [403, WORKSPACE_NOT_ALLOWED, 403, "and ask nothing else of it"],
    [403, notAllowed("aside"), 403, "does not allow taking skills off"],
    [500, "/home/dev/a: made up", 502, "gave no answer this hub can read"],
  ])(
    "says what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });
      const reply = await ask("POST", ASIDE, { body: JSON.stringify(PRESS) });

      expect(reply.status).toBe(replied);
      expect(errorIn(reply)).toContain(says);
      expect(errorIn(reply)).not.toContain("/home/dev");
    }
  );

  test("says that it may be done when no answer came", async () => {
    const { ask } = hubOver({ says: () => null });
    const reply = await ask("POST", ASIDE, { body: JSON.stringify(PRESS) });

    expect(errorIn(reply)).toContain("it may have done it");
  });

  test.each(["off", "back"])(
    "leaves one row for a press with %s, with no place and no name",
    async (act) => {
      const record = recordIn(databaseOver(memorySql()));
      const { ask } = hubOver({ record, says: saying(200, { ...TOLD, act }) });

      await ask("POST", ASIDE, { body: JSON.stringify({ ...PRESS, act }) });

      expect(record.read(null, Date.now())).toMatchObject([
        { about: { act }, action: "aside", outcome: "done" },
      ]);
    }
  );
});
