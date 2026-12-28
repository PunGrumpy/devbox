import { describe, expect, test } from "bun:test";

import {
  addedText,
  allowedAbout,
  disallowQuestion,
  domainQuestion,
  noteIn,
  refuseQuestion,
  requestJoining,
} from "@/lib/access";
import type { Allowed } from "@/lib/access";
import { ROLES } from "@/lib/roles";

const row = (kind: Allowed["kind"], named: string, people: number) =>
  ({ kind, people, for: named, id: "1", role: "member" }) satisfies Allowed;

const DOMAIN = row("domain", "example.com", 3);
const EMAIL = row("email", "friend@example.com", 1);
const ACCOUNT = row("account", "octocat", 1);

describe("what the page says of who may come in", () => {
  test("a domain asks first, with who it lets in, the role and what a public mail service means", () => {
    for (const role of ROLES) {
      const asked = domainQuestion("example.com", role).toLowerCase();

      expect(asked).toContain("everybody with a verified address");
      expect(asked).toContain("example.com");
      expect(asked).toContain(role);
      expect(asked).toContain("public mail service");
    }
  });

  test("each row says what it lets in and how many are in by it", () => {
    expect([DOMAIN, EMAIL, ACCOUNT].map(allowedAbout)).toEqual([
      "Everybody with a verified address there · 3 people in by it",
      "Whoever has this verified address · 1 person in by it",
      "GitHub account",
    ]);
    expect(allowedAbout({ ...EMAIL, people: 0 })).toEndWith(
      "nobody is in by it yet"
    );
  });

  test("a login is in at once, and an email or a domain at the next sign-in", () => {
    expect(addedText(ACCOUNT)).toBe("octocat is in as Member.");
    expect(addedText(EMAIL)).toContain("at their next sign-in");
    expect(addedText(DOMAIN)).toStartWith("Everybody at example.com");
  });

  test("taking a row off says who loses the hub, you by name", () => {
    expect(disallowQuestion(DOMAIN, false)).toContain("3 people are in by it");
    expect(disallowQuestion(EMAIL, false)).toContain("1 person is in by it");
    expect(disallowQuestion({ ...EMAIL, people: 0 }, false)).toEndWith(
      "Nobody is in by it."
    );
    expect(disallowQuestion(ACCOUNT, true)).toContain("takes you out");
  });

  test("somebody whose login the hub does not know is asked about by id", () => {
    const waiting = {
      askedAt: "2026-12-28T10:00:00Z",
      expiresAt: "2027-01-11T10:00:00Z",
      id: "10",
      login: "",
      note: "",
    };

    expect(refuseQuestion(waiting)).toStartWith("Say no to GitHub id 10?");
  });
});

describe("a note", () => {
  test.each([
    [" Jo \n", "Jo"],
    ["a\r\n\tb", "a b"],
    ["\u202Eevil\u2069", "evil"],
    ["cut \uD83D", "cut"],
    ["👩‍👩‍👧‍👦 ok", "👩‍👩‍👧‍👦 ok"],
  ])("%j is sent as %j", (typed, sent) => {
    expect(noteIn(typed)).toBe(sent);
  });

  test("that finds the hub full or away stays, with what the hub says", async () => {
    const full = await requestJoining("Jo", async () => {
      await Promise.resolve();

      return Response.json({ error: "Too many people wait." }, { status: 503 });
    });

    expect(full).toMatchObject({ message: "Too many people wait.", ok: false });
  });
});
