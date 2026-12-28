import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

const NAMED = [
  ["octocat", "account"],
  ["@octocat", "account"],
  ["https://github.com/octocat", "account"],
  ["example.com", "domain"],
  ["@Example.COM", "domain"],
  ["xn--nxasmq6b.example", "domain"],
  ["friend@example.com", "email"],
  ["A Friend <friend@example.com>", "email"],
  ["o'neil+devbox@example.com", "email"],
  ["", null],
  ["no body", null],
  ["example.com/path", null],
  ["*.example.com", null],
  [".example.com", null],
  ["example..com", null],
  ["-bad-.example", null],
  ["friend@", null],
  ["friend@localhost", null],
  ["ex\u00E4mple.com", null],
  ["fri\u0435nd@example.com", null],
  [`${"a".repeat(64)}.example`, null],
  [`${"a.".repeat(130)}example`, null],
] as const;

const NOTES = [
  "",
  "W".repeat(200),
  "two\nlines",
  "\u202Eback to front",
  "\u2028\u2029\u0000",
  "ขอเข้าร่วมด้วยครับ 👩‍👩‍👧‍👦",
  "👋".repeat(100),
];

const saidSchema = z.record(z.string(), z.unknown());

let said: z.infer<typeof saidSchema> = {};

beforeAll(async () => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "access.ts")],
    {
      stdin: Response.json({
        notes: NOTES,
        typed: NAMED.map(([text]) => text),
      }),
    }
  );

  said = saidSchema.parse(await new Response(ran.stdout).json());
});

const JO = { id: "7", login: "made-up-7", note: "Jo from the web team" };
const SAM = { id: "8", login: "made-up-8", note: "" };
const ROW = { for: "example.com", kind: "domain", people: 0, role: "member" };

const yes = (value: string | typeof ROW) => ({ value, ok: true });

describe("the page and the hub's own rules for who may come in", () => {
  test("the page reads each answer", () => {
    expect(said).toMatchObject({
      accepted: yes("member"),
      added: yes(ROW),
      again: { ok: false },
      allowed: [ROW],
      asked: { allowed: [], door: "requests", requests: [JO, SAM] },
      closed: yes("again"),
      door: yes("requests"),
      first: { allowed: [], door: "invited", requests: [] },
      last: { allowed: [], door: "requests", requests: [] },
      late: { ok: false },
      refused: yes("8"),
      sent: yes("sent"),
      standing: "refused",
      takenOff: { ok: true },
      twice: yes("again"),
    });
  });

  test("the page takes what the hub takes for the allow list, and nothing else", () => {
    expect(said.named).toEqual(
      NAMED.map(([text, kind]) => ({ kind, text, isRead: kind !== null }))
    );
  });

  test("the hub takes every note as the page sends it", () => {
    expect(said.noted).toEqual(NOTES.map((note) => ({ note, ok: true })));
  });
});
