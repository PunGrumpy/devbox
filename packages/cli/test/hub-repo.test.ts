import { describe, expect, test } from "bun:test";

import { Effect, Option, Schema } from "effect";

import { namesIn, portIn } from "../src/hub/repo.ts";
import { SIGNED_OUT } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import { CLIENT_ID, CLIENT_SECRET } from "./support/github.ts";
import { readJson } from "./support/json.ts";

const API = "https://api.github.com";
const WEB = "https://github.com/example/web";
const APP = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");

const Said = Schema.Struct({
  branch: Schema.String,
  dockerfile: Schema.Boolean,
  env: Schema.Array(Schema.String),
  port: Schema.NullOr(Schema.Int),
});

const Refused = Schema.Struct({ error: Schema.String });

interface Told {
  readonly status: number;
  readonly body: string;
}

type Pages = Readonly<Record<string, Told>>;

const ok = (body: Schema.Json) =>
  ({ status: 200, body: JSON.stringify(body) }) satisfies Told;

const raw = (body: string) => ({ body, status: 200 }) satisfies Told;

const file = (name: string) => ({ name, type: "file" });

const REPO = `${API}/repos/example/web`;
const ABOUT = ok({ default_branch: "trunk", private: false });

const at = (pathname: string, branch = "trunk") =>
  `${REPO}/contents/${pathname}?ref=${branch}`;

const WHOLE = {
  [REPO]: ABOUT,
  [at("")]: ok([
    file("Dockerfile"),
    file(".env.example"),
    { name: "src", type: "dir" },
  ]),
  [at("Dockerfile")]: raw("FROM oven/bun\nEXPOSE 8080\n"),
  [at(".env.example")]: raw("DATABASE_URL=postgres://a-real-one\nPORT=1\n"),
} satisfies Pages;

const HUBS = [
  ["Cloudflare", workerOver],
  ["a machine", machineOver],
] as const;

describe.each(HUBS)("a look into a repo, on %s", (_hub, over) => {
  const github = (pages: Partial<Pages>) => {
    const heard: string[] = [];
    const logins = new Set<string | undefined>();

    const hub = over({
      request: (url, { headers }) => {
        heard.push(url);
        logins.add(headers?.authorization);

        return Effect.succeed(Option.fromUndefinedOr(pages[url]));
      },
    });

    const look = async (query: Readonly<Record<string, string>>) =>
      await hub.ask(
        "GET",
        `/api/repo?${new URLSearchParams(query).toString()}`
      );

    return { heard, hub, logins, look };
  };

  test("says the branch, the Dockerfile, its port, and names without their values", async () => {
    const { heard, logins, look } = github(WHOLE);
    const reply = await look({ url: WEB });

    expect(reply.status).toBe(200);
    expect(readJson(Said, String(reply.body))).toEqual({
      branch: "trunk",
      dockerfile: true,
      env: ["DATABASE_URL"],
      port: 8080,
    });
    expect(String(reply.body)).not.toContain("a-real-one");
    expect(new Set(heard)).toEqual(new Set(Object.keys(WHOLE)));
    expect([...logins]).toEqual([`Basic ${APP}`]);
  });

  test("reads the branch it is asked for", async () => {
    const { heard, look } = github({
      [REPO]: ABOUT,
      [at("", "feat%2Fnew")]: ok([file("package.json")]),
    });

    const reply = await look({ branch: "feat/new", url: `${WEB}.git` });

    expect(readJson(Said, String(reply.body))).toEqual({
      branch: "feat/new",
      dockerfile: false,
      env: [],
      port: null,
    });
    expect(heard).toEqual([REPO, at("", "feat%2Fnew")]);
  });

  test("a folder named Dockerfile is not one", async () => {
    const { look } = github({
      [REPO]: ABOUT,
      [at("")]: ok([{ name: "Dockerfile", type: "dir" }]),
    });

    const reply = await look({ url: WEB });

    expect(readJson(Said, String(reply.body)).dockerfile).toBe(false);
  });

  test.each([
    ["Dockerfile", 429, 429],
    [".env.example", 500, 502],
    [".env.example", 404, 404],
  ])(
    "says it when GitHub lists %s and answers %d for it",
    async (name, theirs, ours) => {
      const { look } = github({
        ...WHOLE,
        [at(name)]: { body: "{}", status: theirs },
      });

      const reply = await look({ url: WEB });

      expect(reply.status).toBe(ours);
    }
  );

  test.each([
    [404, 404, "no public repo at example/web"],
    [301, 404, "has moved"],
    [403, 429, "wait"],
    [429, 429, "wait"],
    [500, 502, "did not answer"],
  ])("GitHub's %d is a %d", async (theirs, ours, words) => {
    const { look } = github({ [REPO]: { body: "{}", status: theirs } });
    const reply = await look({ url: WEB });

    expect(reply.status).toBe(ours);
    expect(readJson(Refused, String(reply.body)).error).toContain(words);
  });

  test("says when the branch is not there, and when GitHub is silent", async () => {
    const missing = await github({
      [REPO]: ABOUT,
      [at("", "gone")]: { body: "{}", status: 404 },
    }).look({ branch: "gone", url: WEB });

    expect(missing.status).toBe(404);
    expect(String(missing.body)).toContain("branch named gone");

    const silent = await github({}).look({ url: WEB });

    expect(silent.status).toBe(502);
  });

  test.each([
    "",
    "example/web",
    "http://github.com/example/web",
    "https://github.com/example",
    "https://github.com/example/web/tree/main",
    "https://github.com/../user",
    "https://github.com/example/..",
    "https://someone@github.com/example/web",
    "https://:made-up@github.com/example/web",
    "https://gitlab.com/example/web",
    "https://github.com.example.org/example/web",
    "https://127.0.0.1/example/web",
    "git@github.com:example/web.git",
  ])("asks GitHub nothing about %p", async (url) => {
    const { heard, look } = github(WHOLE);
    const reply = await look({ url });

    expect(reply.status).toBe(400);
    expect(heard).toEqual([]);
  });

  test("names the GitHub it reads when asked for another host", async () => {
    const { look } = github(WHOLE);
    const reply = await look({ url: "https://gitlab.com/example/web" });

    expect(String(reply.body)).toContain("only repos on https://github.com");
  });

  test("needs a sign-in, and takes GET alone", async () => {
    const { heard, hub } = github(WHOLE);
    const path = `/api/repo?${new URLSearchParams({ url: WEB }).toString()}`;
    const out = await hub.ask("GET", path, { caller: SIGNED_OUT });
    const post = await hub.ask("POST", path);

    expect([out.status, post.status]).toEqual([401, 405]);
    expect(heard).toEqual([]);
  });
});

describe("what a repo's files say", () => {
  test.each([
    ["FROM a\nEXPOSE 3000", 3000],
    ["from a\nexpose 3000/tcp 9000", 3000],
    ["FROM a\nEXPOSE 53/udp 8053", 8053],
    ["FROM a AS build\nEXPOSE 1\nFROM b\nEXPOSE 80\r\n", 80],
    ["FROM a AS build\nEXPOSE 3000\nFROM b\n", null],
    ["FROM a\nEXPOSE $PORT", null],
    ["FROM a\n# EXPOSE 3000", null],
    ["FROM a\nEXPOSE 0 70000", null],
    ["", null],
  ])("the port in %j is %p", (text, port) => {
    expect(portIn(text)).toBe(port);
  });

  test("an env file gives each name once, and no comment, value or PORT", () => {
    expect(
      namesIn(
        [
          "# SECRET=no",
          "DATABASE_URL=postgres://x?a=b",
          "export API_KEY = 'k'",
          "API_KEY=again",
          "PORT=3000",
          "1BAD=x",
          "with space=x",
          `${"A".repeat(65)}=x`,
          "",
        ].join("\r\n")
      )
    ).toEqual(["DATABASE_URL", "API_KEY"]);
  });
});
