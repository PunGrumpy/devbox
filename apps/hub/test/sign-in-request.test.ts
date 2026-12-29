import { describe, expect, test } from "bun:test";

import type { FetchLike } from "@/lib/auth";
import { pastedCode, SIGN_IN_SECONDS } from "@/lib/sign-in-ask";
import { requestSignIn } from "@/lib/sign-in-request";
import type { SignInAsk } from "@/lib/sign-in-request";
import { garbled } from "@/lib/wait";

const LINK = "https://claude.ai/oauth/authorize?code=true&state=made-up";
const PAGE = "https://auth.openai.com/codex/device";
const CODE = "made-up-code#made-up-state";

const START = {
  account: "claudeAgent_2",
  act: "start",
} satisfies SignInAsk;

type Said = Readonly<Record<string, number | string>>;

const answering = async (body: Said, status = 200, ask: SignInAsk = START) => {
  const asked: { body: unknown; method?: string; url: string }[] = [];

  const request: FetchLike = async (url, init) => {
    await Promise.resolve();
    asked.push({ body: init?.body, method: init?.method, url });

    return Response.json(body, { status });
  };

  return { asked, answer: await requestSignIn("build 2", ask, request) };
};

const claude = (link: string, over = {}) => ({
  at: "waiting",
  driver: "claudeAgent",
  link,
  secondsLeft: 900,
  ...over,
});

const codex = (over = {}) => ({
  at: "waiting",
  code: "ABCD-12345",
  driver: "codex",
  link: PAGE,
  secondsLeft: 900,
  ...over,
});

describe("asking a machine about a sign-in", () => {
  test("names an account and nothing else, and keeps the code out of the address", async () => {
    const { asked } = await answering({ at: "checking" }, 202, {
      account: "claudeAgent_2",
      act: "code",
      code: CODE,
    });

    expect(asked).toEqual([
      {
        body: JSON.stringify({
          account: "claudeAgent_2",
          act: "code",
          code: CODE,
        }),
        method: "POST",
        url: "/api/machines/build%202/sign-in",
      },
    ]);
  });

  test("reads how it goes, whatever the status", async () => {
    const states = [
      [{ at: "asking" }, 202],
      [claude(LINK), 202],
      [codex(), 202],
      [{ at: "checking" }, 202],
      [{ at: "signed-in" }, 200],
      [{ at: "signed-in", same: "claudeAgent_3" }, 200],
      [{ at: "failed", why: "wrong-code" }, 409],
    ] satisfies [Said, number][];

    const read = await Promise.all(
      states.map(async ([state, status]) => await answering(state, status))
    );

    for (const [index, { answer }] of read.entries()) {
      expect(answer).toMatchObject({
        kind: "state",
        state: states[index]?.[0],
      });
    }
  });

  test.each([
    [
      "another site",
      claude("https://claude.ai.example.com/oauth/authorize?a=b"),
    ],
    ["another path", claude("https://claude.ai/login?a=b")],
    ["no TLS", claude(LINK.replace("https:", "http:"))],
    ["somebody in it", claude("https://me@claude.ai/oauth/authorize?a=b")],
    ["a page of its own", claude("data:text/html,made-up")],
    ["Codex's page for Claude Code", claude(PAGE)],
    ["Claude's page for Codex", codex({ link: LINK })],
    ["more after Codex's page", codex({ link: `${PAGE}?next=made-up` })],
    ["a code of another shape", codex({ code: "<b>ABCD</b>" })],
    [
      "more time than there is",
      claude(LINK, { secondsLeft: SIGN_IN_SECONDS + 1 }),
    ],
  ])("shows no link with %s", async (_, state) => {
    const { answer } = await answering(state, 202);

    expect(answer).toEqual({ kind: "elsewhere" });
  });

  test("tells a sign-in that is gone from a machine that says no, and from a hub that forgot the person", async () => {
    const answers = await Promise.all([
      answering({ error: "That sign-in no longer waits on build 2." }, 404),
      answering({ error: "build 2 did not answer in time. Try again." }, 504),
      answering({ error: "" }, 401),
      answering({ at: "made-up" }, 502),
    ]);

    expect(answers.map(({ answer }) => answer)).toEqual([
      { kind: "gone", message: "That sign-in no longer waits on build 2." },
      { kind: "unsure", message: "build 2 did not answer in time. Try again." },
      { kind: "signed-out" },
      { kind: "unsure", message: garbled() },
    ]);
  });
});

describe("what a person pasted", () => {
  test("is the code without the spaces and line ends around and in it", () => {
    expect(pastedCode(`  ${CODE}\n`)).toBe(CODE);
    expect(pastedCode("made-up-code\r\n#made-up-state")).toBe(CODE);
  });

  test("is a code whatever signs the halves are made of", () => {
    expect(pastedCode("a.~/+=%#b.~/+=%")).toBe("a.~/+=%#b.~/+=%");
  });

  test("is no code without both of its halves, or with what no key types", () => {
    expect(
      [
        "",
        "made-up-code",
        "#made-up",
        "a#b#c",
        "\u001B[Aa#b",
        LINK,
        `${"a".repeat(513)}#b`,
      ].map(pastedCode)
    ).toEqual([null, null, null, null, null, null, null]);
  });
});
