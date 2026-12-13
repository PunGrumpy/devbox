import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { start, untilListening } from "./support/run.ts";

const SEARCH = "https://skills.sh/api/search";

const Found = Schema.Struct({
  skills: Schema.Array(
    Schema.Struct({ ref: Schema.String, installs: Schema.Number })
  ),
});

const Refused = Schema.Struct({ error: Schema.String });

const m = makeMachine();
let base = "";
let hub: ReturnType<typeof start> | undefined;
let owner = {};

beforeAll(async () => {
  const port = await Effect.runPromise(freePort);
  base = `http://127.0.0.1:${port}`;
  hub = start(
    { HOME: m.home, ...githubSettings(base) },
    [
      "hub",
      "--port",
      String(port),
      "--ui",
      mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-")),
    ],
    { machine: m }
  );
  await untilListening(hub);
  owner = { cookie: await signedInCookie(base) };
});

afterAll(async () => {
  await hub?.stop();
});

beforeEach(() => {
  m.pages.clear();
  m.fetches.length = 0;
});

const searchUrl = (q: string) =>
  `${SEARCH}?${new URLSearchParams({ q, limit: "20" }).toString()}`;

const upstream = (q: string, body: string) => {
  m.pages.set(searchUrl(q), body);
};

const ask = async (query: string, method = "GET") =>
  await fetch(`${base}/api/skills${query}`, {
    method,
    headers: owner,
  });

const answerOf = async (query: string) => {
  const answered = await ask(query);

  return { answered, body: await answered.text() };
};

const searches = () => m.fetches.filter((url) => url.startsWith(SEARCH));

describe("a search of skills.sh through the hub on a machine", () => {
  test("needs a login", async () => {
    upstream("turborepo", JSON.stringify({ skills: [] }));
    const answered = await fetch(`${base}/api/skills?q=turborepo`);

    expect(answered.status).toBe(401);
    expect(searches()).toEqual([]);
  });

  test("takes GET only", async () => {
    const answered = await ask("?q=turborepo", "POST");

    expect(answered.status).toBe(405);
    expect(answered.headers.get("allow")).toBe("GET");
    expect(searches()).toEqual([]);
  });

  test("refuses a search shorter than 2 characters or longer than 64, once trimmed", async () => {
    const answers = await Promise.all(
      ["", "  a  ", "x".repeat(65)].map(
        async (q) => await answerOf(`?q=${encodeURIComponent(q)}`)
      )
    );

    for (const { answered, body } of answers) {
      expect(answered.status).toBe(400);
      expect(readJson(Refused, body).error).toContain("2 to 64 characters");
    }

    expect(searches()).toEqual([]);
  });

  test("asks skills.sh for the trimmed text and 20 results, and nothing else from the request", async () => {
    upstream("turbo repo", JSON.stringify({ skills: [] }));

    const answered = await ask(
      `?q=${encodeURIComponent("  turbo repo ")}&limit=99&token=made-up`
    );

    expect(answered.status).toBe(200);
    expect(searches()).toEqual([searchUrl("turbo repo")]);
  });

  test("answers each ref once, in skills.sh's order, with its installs", async () => {
    upstream(
      "turborepo",
      JSON.stringify({
        count: 5,
        skills: [
          {
            id: "vercel/turborepo/turborepo",
            source: "vercel/turborepo",
            skillId: "turborepo",
            name: "turborepo",
            installs: 96_303,
          },
          { source: "acme/skills", skillId: "grill-me" },
          { source: "Vercel/Turborepo", skillId: "turborepo", installs: 7 },
          { source: "acme/sk ills", skillId: "x", installs: 3 },
          { source: "acme/skills", skillId: "Grilling", installs: 3 },
        ],
      })
    );
    const answered = await ask("?q=turborepo");

    expect(answered.status).toBe(200);
    expect(answered.headers.get("content-type")).toBe(
      "application/json; charset=utf-8"
    );
    expect(answered.headers.get("cache-control")).toBe("no-store");
    expect(readJson(Found, await answered.text())).toEqual({
      skills: [
        { ref: "vercel/turborepo@turborepo", installs: 96_303 },
        { ref: "acme/skills@grill-me", installs: 0 },
      ],
    });
  });

  test("counts a skill's installs as 0 when skills.sh gives no whole number of them, and keeps the skill", async () => {
    upstream(
      "counts",
      JSON.stringify({
        skills: [-1, 1.5, null, "many"].map((installs, i) => ({
          source: "acme/skills",
          skillId: `skill-${i}`,
          installs,
        })),
      })
    );
    const { answered, body } = await answerOf("?q=counts");

    expect(answered.status).toBe(200);
    expect(readJson(Found, body).skills).toEqual(
      Array.from({ length: 4 }, (_, i) => ({
        ref: `acme/skills@skill-${i}`,
        installs: 0,
      }))
    );
  });

  test("reads the 20 entries it asked for and no more of a longer answer", async () => {
    upstream(
      "long",
      JSON.stringify({
        skills: Array.from({ length: 40 }, (_, i) => ({
          source: "acme/skills",
          skillId: i < 20 ? `skill-${i % 15}` : `later-${i}`,
          installs: i,
        })),
      })
    );
    const { body } = await answerOf("?q=long");

    expect(readJson(Found, body).skills.map(({ ref }) => ref)).toEqual(
      Array.from({ length: 15 }, (_, i) => `acme/skills@skill-${i}`)
    );
  });

  test("answers 20 refs at most", async () => {
    upstream(
      "many",
      JSON.stringify({
        skills: Array.from({ length: 30 }, (_, i) => ({
          source: "acme/skills",
          skillId: `skill-${i}`,
          installs: i,
        })),
      })
    );
    const { body } = await answerOf("?q=many");
    const found = readJson(Found, body);

    expect(found.skills.map(({ ref }) => ref)).toEqual(
      Array.from({ length: 20 }, (_, i) => `acme/skills@skill-${i}`)
    );
  });

  test("says skills.sh did not answer when it fails or answers something else, and passes none of it on", async () => {
    upstream("odd", JSON.stringify({ skills: "made-up-upstream-text" }));
    upstream("page", "<html>made-up-upstream-text</html>");

    const answers = await Promise.all(
      ["gone", "odd", "page"].map(async (q) => await answerOf(`?q=${q}`))
    );

    for (const { answered, body } of answers) {
      expect(answered.status).toBe(502);
      expect(answered.headers.get("content-type")).toBe(
        "application/json; charset=utf-8"
      );
      expect(readJson(Refused, body).error).toBe(
        "skills.sh did not answer the search."
      );
      expect(body).not.toContain("made-up-upstream-text");
    }
  });
});
