import { describe, expect, test } from "bun:test";

import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import { requestStanding } from "@/lib/invite-standing";
import {
  inviteeIn,
  leftText,
  requestInvite,
  requestInvites,
  requestLook,
  requestTake,
  requestWithdrawal,
} from "@/lib/invites";

const TOKEN = "t".repeat(43);

const LOOK = {
  by: "hub-owner",
  expiresAt: "2026-07-31T00:00:00.000Z",
  login: "octocat",
  role: "member",
} as const;

const ACCOUNT = { id: "1", image: null, login: "octocat", name: "Mona" };

interface Said {
  readonly guest?: typeof ACCOUNT | null;
  readonly look?: Response;
  readonly take?: Response;
  readonly user?: (typeof ACCOUNT & { readonly role: string }) | null;
}

const hub = ({ guest = null, look, take, user = null }: Said) => {
  const asked: string[] = [];
  const bodies: string[] = [];

  const request: FetchLike = (url, init) => {
    asked.push(url);

    if (init?.body !== undefined) {
      bodies.push(z.string().parse(init.body));
    }

    if (url === "/api/login") {
      return Response.json({ guest, user, signIn: "ready" });
    }

    return (
      (url.endsWith("/take") ? take : look?.clone()) ?? Response.json(LOOK)
    );
  };

  return { asked, bodies, request };
};

const late: FetchLike = async () =>
  await Promise.reject(new DOMException("late", "TimeoutError"));

const refusal = (status: number, error = "The hub's own words.") =>
  Response.json({ error }, { status });

describe("who a line names", () => {
  test.each([
    ["octocat", "octocat"],
    [" @octocat ", "octocat"],
    ["https://github.com/octocat", "octocat"],
    ["github.com/octocat/", "octocat"],
    ["https://github.com/octocat?tab=repositories", "octocat"],
    ["friend@example.com", "friend@example.com"],
    ["mailto:friend@example.com", "friend@example.com"],
    ["A Friend <friend@example.com>", "friend@example.com"],
  ])("reads %p as %p", (typed, invited) => {
    expect(inviteeIn(typed)).toBe(invited);
  });

  test.each([
    "",
    "mona lisa",
    "a@b@c",
    "two words@example.com",
    "https://gitlab.com/octocat",
    `${"a".repeat(250)}@example.com`,
  ])("reads nobody in %p", (typed) => {
    expect(inviteeIn(typed)).toBeNull();
  });
});

test("says how long an invite is open in hours on its last day", () => {
  const now = Date.parse("2026-07-28T00:00:00.000Z");

  expect(leftText("2026-07-31T00:00:00.000Z", now)).toBe("3d left");
  expect(leftText("2026-07-28T05:00:00.000Z", now)).toBe("5h left");
  expect(leftText("2026-07-28T00:00:00.300Z", now)).toBe("1s left");
  expect(leftText("2026-07-28T00:00:00.000Z", now)).toBe("ran out");
  expect(leftText("2026-07-27T00:00:00.000Z", now)).toBe("ran out");
});

describe("what an owner asks", () => {
  test("lists, makes and withdraws", async () => {
    const invite = {
      expiresAt: LOOK.expiresAt,
      for: "octocat",
      id: "7",
      role: "member",
    } as const;

    const link = `https://hub.example.com/#/invite/${TOKEN}`;

    const answers = [
      Response.json({ invites: [invite] }),
      Response.json({ ...invite, link }, { status: 201 }),
      Response.json(invite),
    ];

    const asked: unknown[] = [];

    const request: FetchLike = (url, init) => {
      asked.push([init?.method ?? "GET", url, init?.body ?? null]);

      return answers.shift() ?? refusal(500);
    };

    expect(await requestInvites(request)).toEqual({
      ok: true,
      value: [invite],
    });
    expect(await requestInvite("octocat", "member", request)).toEqual({
      ok: true,
      value: { ...invite, link },
    });
    expect(await requestWithdrawal(invite, request)).toMatchObject({
      ok: true,
    });
    expect(asked).toEqual([
      ["GET", "/api/invites", null],
      ["POST", "/api/invites", '{"for":"octocat","role":"member"}'],
      ["DELETE", "/api/invites/7", null],
    ]);
  });

  test("says that an invite may be there when no answer came, and how to get its link", async () => {
    expect(await requestInvite("octocat", "member", late)).toMatchObject({
      message:
        "The hub did not answer in time, and may have invited octocat. The list shows whether it did, and New link there makes one you can copy.",
    });
  });
});

describe("what a link does", () => {
  test("sends the token in a body and never in an address", async () => {
    const { asked, bodies, request } = hub({
      guest: ACCOUNT,
      take: Response.json({ role: "member" }),
    });

    await requestStanding({ isWanted: true, token: TOKEN }, request);

    expect(asked.toSorted()).toEqual([
      "/api/invites/look",
      "/api/invites/take",
      "/api/login",
    ]);
    expect(asked.join(" ")).not.toContain(TOKEN);
    expect(bodies).toEqual([
      JSON.stringify({ token: TOKEN }),
      JSON.stringify({ token: TOKEN }),
    ]);
  });

  test.each([
    [200, { kind: "in" }],
    [409, { kind: "in" }],
    [401, { kind: "signed-out" }],
    [403, { kind: "other-account" }],
    [404, { kind: "gone" }],
    [503, { kind: "failed", message: "The hub's own words." }],
  ] as const)("a %p to taking it is %p", async (status, taken) => {
    expect(
      await requestTake(TOKEN, hub({ take: refusal(status) }).request)
    ).toEqual(taken);
  });

  test("tells a dead link from a hub that does not answer", async () => {
    expect(
      await requestLook(TOKEN, hub({ look: refusal(404) }).request)
    ).toEqual({ kind: "gone" });
    expect(
      await requestLook(TOKEN, hub({ look: refusal(503) }).request)
    ).toEqual({ kind: "unread", message: "The hub's own words." });
  });
});

const standing = async (
  { request }: ReturnType<typeof hub>,
  isWanted = false
) => await requestStanding({ isWanted, token: TOKEN }, request);

describe("where somebody with a link stands", () => {
  test("signed out", async () => {
    expect(await standing(hub({}))).toEqual({ kind: "signed-out", look: LOOK });
  });

  test("takes nothing before a press, also for a guest it is for", async () => {
    const asking = hub({ guest: ACCOUNT });

    expect(await standing(asking)).toMatchObject({ kind: "ready" });
    expect(asking.asked).not.toContain("/api/invites/take");
  });

  test("a login is the same in any case, and an invite that names none is anybody's", async () => {
    const shouted = hub({ guest: { ...ACCOUNT, login: "OctoCat" } });

    const anybodys = hub({
      guest: { ...ACCOUNT, login: "hubot" },
      look: Response.json({ ...LOOK, login: null }),
    });

    expect(await standing(shouted)).toMatchObject({ kind: "ready" });
    expect(await standing(anybodys)).toMatchObject({ kind: "ready" });
  });

  test("as another account, a guest or not", async () => {
    const other = { ...ACCOUNT, login: "hubot" };

    expect(await standing(hub({ guest: other }))).toMatchObject({
      isMember: false,
      kind: "other-account",
      login: "hubot",
    });
    expect(
      await standing(hub({ user: { ...other, role: "viewer" } }))
    ).toMatchObject({ isMember: true, kind: "other-account" });
  });

  test("lets the hub decide for a guest who wants it, since a login can change", async () => {
    const guest = { ...ACCOUNT, login: "octocat-2" };
    const take = Response.json({ role: "member" });

    expect(await standing(hub({ guest, take }), true)).toEqual({ kind: "in" });
    expect(
      await standing(hub({ guest, take: refusal(403) }), true)
    ).toMatchObject({ kind: "other-account", login: "octocat-2" });
  });

  test("leaves the invite alone for somebody who has a role", async () => {
    const asking = hub({ user: { ...ACCOUNT, role: "viewer" } });

    expect(await standing(asking, true)).toMatchObject({
      kind: "member",
      role: "viewer",
    });
    expect(asking.asked).not.toContain("/api/invites/take");
  });

  test("a dead link says so to everybody", async () => {
    const look = refusal(404);

    expect(await standing(hub({ look }))).toEqual({ kind: "gone" });
    expect(await standing(hub({ look, guest: ACCOUNT }), true)).toEqual({
      kind: "gone",
    });
  });
});
