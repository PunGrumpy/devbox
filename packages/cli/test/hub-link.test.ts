import { describe, expect, test } from "bun:test";

import { MAX_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import {
  ALREADY_RUNNING,
  newNonce,
  notAllowed,
  signRequest,
  WORKSPACE_NOT_ALLOWED,
} from "@devbox/machine/signed.ts";
import {
  LINK_REFUSED,
  linkAskOf,
  linkFields,
  LINKS_UNREADABLE,
  LINKS_UNWRITTEN,
  MOST_PLACES_CHARS,
} from "@devbox/machine/skill-link.ts";
import { MOST_SKILLS, SKILLS_CHANGED } from "@devbox/machine/skills-list.ts";
import { Result, Schema } from "effect";

import { recordIn } from "../src/hub/record.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const LINK = "/api/machines/edge-7/link";

const REV = "0123456789ab";

const PRESS = { act: "link", list: REV, skills: "all", accounts: "all" };

const TOLD = {
  act: "link",
  skills: 61,
  accounts: [
    { at: 1, count: 61 },
    { at: 2, count: 12 },
  ],
  left: { own: 2, seen: 40 },
};

const NOTHING_DONE = { ...TOLD, skills: 0, accounts: [] };

const ErrorSaid = Schema.Struct({ error: Schema.String });

const errorIn = (reply: { readonly body: string | Uint8Array }) =>
  readJson(ErrorSaid, String(reply.body)).error;

describe.each(HUBS)("linking skills, over %s", (_hub, hubOver) => {
  test("signs the places a person picked and nothing else", async () => {
    const { ask, asked } = hubOver({ says: saying(200, TOLD) });

    await Array.fromAsync(
      [PRESS, { ...PRESS, act: "unlink", skills: [0, 12], accounts: [1] }],
      async (body) => await ask("POST", LINK, { body: JSON.stringify(body) })
    );

    expect(asked).toEqual([
      { do: "link", act: "link", list: REV, lines: "all", accounts: "all" },
      { do: "link", act: "unlink", list: REV, lines: "0,12", accounts: "1" },
    ]);
  });

  test("answers the machine's counts, and passes on no field the hub does not know", async () => {
    const { ask } = hubOver({
      says: saying(200, { ...TOLD, names: ["a-private-skill"] }),
    });

    const reply = await ask("POST", LINK, { body: JSON.stringify(PRESS) });

    expect(reply.status).toBe(200);
    expect(readJson(Schema.Json, String(reply.body))).toEqual(TOLD);
  });

  test("is refused before anything is signed when a field is missing, odd or too long", async () => {
    const { ask, asked } = hubOver({ says: saying(200, TOLD) });

    const bodies = [
      "",
      "null",
      ...[
        {},
        { ...PRESS, act: "delete" },
        { act: "link", skills: "all", accounts: "all" },
        { list: REV, skills: "all", accounts: "all" },
        { ...PRESS, list: `${REV}\n` },
        { ...PRESS, list: "../../etc" },
        { act: "link", list: REV, accounts: "all" },
        { act: "link", list: REV, skills: "all" },
        { ...PRESS, skills: [] },
        { ...PRESS, skills: "every" },
        { ...PRESS, skills: ["a-private-skill"] },
        { ...PRESS, skills: [-1] },
        { ...PRESS, skills: [1.5] },
        { ...PRESS, skills: [1000] },
        { ...PRESS, skills: [3, 3] },
        { ...PRESS, skills: Array.from({ length: 950 }, (_, i) => i) },
        { ...PRESS, accounts: ["/home/dev"] },
        { ...PRESS, by: "somebody-else" },
      ].map((body) => JSON.stringify(body)),
    ];

    const replies = await Array.fromAsync(
      bodies,
      async (body) => await ask("POST", LINK, { body })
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
      async (caller) => await ask("POST", LINK, { body, caller })
    );

    expect(replies.map(({ status }) => status)).toEqual([401, 403, 403]);
    expect(await ask("GET", LINK)).toMatchObject({ status: 405 });
    expect(asked).toEqual([]);
  });

  test.each([
    [409, SKILLS_CHANGED, 412, "so nothing was done"],
    [409, ALREADY_RUNNING, 409, "is already running something"],
    [409, LINKS_UNREADABLE, 409, "so nothing was done"],
    [500, LINKS_UNWRITTEN, 502, "could not write down"],
    [400, LINK_REFUSED, 409, "Update it, then try again."],
    [400, "this spoke does not do that", 409, "Update it, then try again."],
    [403, WORKSPACE_NOT_ALLOWED, 403, "and ask nothing else of it"],
    [403, notAllowed("link"), 403, "does not allow linking skills"],
    [500, "/home/dev/a: made up", 502, "gave no answer this hub can read"],
  ])(
    "says what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });
      const reply = await ask("POST", LINK, { body: JSON.stringify(PRESS) });

      expect(reply.status).toBe(replied);
      expect(errorIn(reply)).toContain(says);
      expect(errorIn(reply)).not.toContain("/home/dev");
    }
  );

  test("says that it may be done when no answer came", async () => {
    const { ask } = hubOver({ says: () => null });
    const reply = await ask("POST", LINK, { body: JSON.stringify(PRESS) });

    expect(errorIn(reply)).toContain("it may have done it");
  });

  test.each([
    ["link", TOLD, { accounts: "2", act: "link", skills: "61" }],
    ["unlink", NOTHING_DONE, { accounts: "0", act: "unlink", skills: "0" }],
  ])(
    "leaves one row for a press to %s, with counts and no place and no name",
    async (act, says, about) => {
      const record = recordIn(databaseOver(memorySql()));
      const { ask } = hubOver({ record, says: saying(200, { ...says, act }) });

      await ask("POST", LINK, { body: JSON.stringify({ ...PRESS, act }) });

      expect(record.read(null, Date.now())).toMatchObject([
        { about, action: "link", outcome: "done" },
      ]);
    }
  );
});

describe("a request to link, as the machine reads it", () => {
  test("fits a machine's read with the most places it can name", () => {
    const places = Array.from({ length: 926 }, (_, i) => i);
    const accounts = "all";

    const fields = linkFields({
      accounts,
      act: "unlink",
      rev: REV,
      skills: places,
    });

    const { body } = signRequest(
      dashedHubKey(),
      new Date(),
      newNonce(),
      "link",
      fields
    );

    expect(fields.lines.length + accounts.length).toBeLessThanOrEqual(
      MOST_PLACES_CHARS
    );
    expect(Result.isSuccess(linkAskOf(fields))).toBe(true);
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(MOST_SKILLS).toBe(1000);
  });
});
