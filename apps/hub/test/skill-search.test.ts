import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { installsWords, typedRef } from "@/lib/skill-found";
import { searchSkills, SearchFailedError } from "@/lib/skill-search";

import { refOf } from "./support/skills";

interface Answer {
  readonly status: number;
  readonly body: string;
}

interface HubAnswer {
  readonly error?: string;
  readonly found?: readonly never[];
  readonly skills?: readonly { installs: number; ref: string }[];
}

const answered = (body: HubAnswer, status = 200) =>
  ({ body: JSON.stringify(body), status }) satisfies Answer;

const NOTHING = answered({ skills: [] });

let asked: string[] = [];
let answers = new Map<string, Promise<Answer>>();

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const url = new URL(request.url);
          const answer = answers.get(url.searchParams.get("q") ?? "");

          asked.push(`${url.pathname}${url.search}`);

          const { body, status } = await (answer ?? NOTHING);

          return new window.Response(body, {
            headers: { "content-type": "application/json" },
            status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

afterEach(() => {
  asked = [];
  answers = new Map();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("what the page asks the hub for a search", () => {
  test("asks /api/skills with the trimmed text and keeps each result that is a ref", async () => {
    answers.set(
      "turbo",
      Promise.resolve(
        answered({
          skills: [
            { installs: 5, ref: "vercel/turborepo@turborepo" },
            { installs: 2, ref: "not a ref" },
          ],
        })
      )
    );

    const found = await searchSkills("  turbo  ", AbortSignal.timeout(1000));

    expect(asked).toEqual(["/api/skills?q=turbo"]);
    expect(found).toEqual([
      { installs: 5, ref: refOf("vercel/turborepo@turborepo") },
    ]);
  });

  test.each(["a", " a ", "x".repeat(65)])(
    "asks nothing for %p, which the hub would refuse",
    async (text) => {
      const found = await searchSkills(text, AbortSignal.timeout(1000));

      expect([found, asked]).toEqual([[], []]);
    }
  );

  test.each([
    [401, {}, true],
    [502, { error: "skills.sh did not answer the search." }, false],
    [200, { found: [] }, false],
  ])(
    "fails for a %d answer, saying whether the session ended",
    async (status, body, signedOut) => {
      answers.set("turbo", Promise.resolve(answered(body, status)));

      const search = searchSkills("turbo", AbortSignal.timeout(1000));

      expect(search).rejects.toBeInstanceOf(SearchFailedError);
      expect(search).rejects.toMatchObject({ signedOut });
      await search.catch(() => null);
    }
  );

  test.each([
    [96_303, "96k installs"],
    [3120, "3.1k installs"],
    [1_200_000, "1.2m installs"],
    [1, "1 install"],
    [0, "0 installs"],
  ])("counts %d installs as %p", (installs, words) => {
    expect(installsWords(installs)).toBe(words);
  });

  test.each([
    [" vercel/turborepo ", refOf("vercel/turborepo")],
    ["acme/kit@lint", refOf("acme/kit@lint")],
    ["turbo", null],
    ["acme/..", null],
  ])("reads %p as the typed ref %p", (text, ref) => {
    expect(typedRef(text)).toBe(ref);
  });
});
