import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";

import { Effect, Schema } from "effect";

import {
  ANSWER_HEADERS,
  headersFile,
  pageHeaders,
} from "../src/hub/headers.ts";
import { freePort } from "../src/machine/proxy.ts";
import { durableObject, ORIGIN } from "./support/durable-object.ts";
import { githubSettings, hubAt, walkSignIn } from "./support/github.ts";
import type { Send } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { start, untilListening } from "./support/run.ts";

const PAGE_HEADERS = {
  "content-security-policy":
    "default-src 'none'; script-src 'self' 'sha256-made+up/='",
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
};

const saidBy = ({ headers }: Response) =>
  Object.fromEntries(
    Object.keys(PAGE_HEADERS).map((name) => [name, headers.get(name)])
  );

const FILES = {
  "app.js": "console.log(1)",
  "index.html": "<!doctype html><title>devbox hub</title>",
  "index.txt": "<script>alert(1)</script>",
};

const startHub = async (files: Readonly<Record<string, string>>) => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const base = `http://127.0.0.1:${port}`;
  const ui = mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-"));

  for (const [name, said] of Object.entries(files)) {
    writeFileSync(path.join(ui, name), said);
  }

  const hub = start(
    { HOME: m.home, ...githubSettings(base) },
    ["hub", "--port", String(port), "--ui", ui],
    { machine: m }
  );

  await untilListening(hub);

  return { base, hub, port };
};

const built = await startHub({ ...FILES, _headers: headersFile(PAGE_HEADERS) });
const older = await startHub(FILES);

const Made = Schema.Struct({ token: Schema.String });

const answersOf = async (send: Send, origin: string) => {
  const { cookie, returned, started } = await walkSignIn(send, origin);
  const page = { cookie, origin, "content-type": "application/json" };

  const made = await send(
    "POST",
    "/api/agent-tokens",
    page,
    JSON.stringify({ name: "reader", machines: "all", deploys: [] })
  );

  const { token } = readJson(Made, await made.clone().text());
  const agent = { authorization: `Bearer ${token}` };
  const ping = JSON.stringify({ id: 1, jsonrpc: "2.0", method: "ping" });

  return {
    "a sign-in that starts": started,
    "a sign-in that ends": returned,
    "a sign-in GitHub did not send": await send(
      "GET",
      "/api/auth/callback/github",
      {},
      ""
    ),
    "something made": made,
    "the machines": await send("GET", "/api/machines", page, ""),
    "the machines, to nobody": await send("GET", "/api/machines", {}, ""),
    "who is signed in": await send("GET", "/api/login", {}, ""),
    "a method it does not take": await send("POST", "/api/login", {}, ""),
    "a request from another site": await send(
      "POST",
      "/api/agent-tokens",
      { ...page, origin: "https://other.example.com" },
      ""
    ),
    "no such request": await send("GET", "/api/nothing", page, ""),
    "MCP to an agent": await send("POST", "/mcp", agent, ping),
    "MCP to nobody": await send("POST", "/mcp", {}, ping),
    "a sign-out": await send("POST", "/api/logout", { cookie, origin }, ""),
  };
};

const STATUSES = {
  "a sign-in that starts": 200,
  "a sign-in that ends": 302,
  "a sign-in GitHub did not send": 302,
  "something made": 201,
  "the machines": 200,
  "the machines, to nobody": 401,
  "who is signed in": 200,
  "a method it does not take": 405,
  "a request from another site": 403,
  "no such request": 404,
  "MCP to an agent": 200,
  "MCP to nobody": 401,
  "a sign-out": 200,
};

const expectShut = (answers: Readonly<Record<string, Response>>) => {
  for (const [what, answer] of Object.entries(answers)) {
    expect([what, saidBy(answer)]).toEqual([what, ANSWER_HEADERS]);
  }
};

const statusesOf = (answers: Readonly<Record<string, Response>>) =>
  Object.fromEntries(
    Object.entries(answers).map(([what, { status }]) => [what, status])
  );

describe("devbox hub", () => {
  afterAll(async () => {
    await Promise.all([built.hub.stop(), older.hub.stop()]);
  });

  test("sends every file of the page with the headers its build wrote", async () => {
    const answers = await Promise.all(
      ["", "app.js", "index.txt"].map(
        async (file) => await fetch(`${built.base}/${file}`)
      )
    );

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);

    for (const answer of answers) {
      expect(saidBy(answer)).toEqual(PAGE_HEADERS);
    }
  });

  test("still serves a page built before the build wrote headers", async () => {
    const answer = await fetch(older.base);

    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe(FILES["index.html"]);
    expect(saidBy(answer)).toEqual({
      ...PAGE_HEADERS,
      "content-security-policy":
        "base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    });
  });

  test("lets nothing run in its other answers", async () => {
    const answers = await answersOf(hubAt(built.base), built.base);

    expect(statusesOf(answers)).toEqual(STATUSES);
    expectShut(answers);
  });

  test("lets nothing run in its answer to an address with no file", async () => {
    const answers = {
      "no such file": await fetch(`${built.base}/nothing`),
      "the file of headers": await fetch(`${built.base}/_headers`),
      "a method no file takes": await fetch(built.base, { method: "POST" }),
    };

    expect(Object.values(statusesOf(answers))).toEqual([404, 404, 405]);
    expectShut(answers);
  });

  test("lets nothing run in its answer to what is no address", async () => {
    const socket = connect(built.port, "127.0.0.1");
    socket.write("GET // HTTP/1.1\r\nhost: hub\r\nconnection: close\r\n\r\n");
    const said = await text(socket);

    expect(said).toStartWith("HTTP/1.1 400");

    for (const [name, value] of Object.entries(ANSWER_HEADERS)) {
      expect(said.toLowerCase()).toContain(`${name}: ${value}`);
    }
  });
});

test("the hub on Cloudflare lets nothing run in what the Worker answers", async () => {
  const { send } = durableObject();
  const answers = await answersOf(send, ORIGIN);

  expect(statusesOf(answers)).toEqual(STATUSES);
  expectShut({ ...answers, "no file": await send("GET", "/nothing", {}, "") });
});

test("a file of headers reads back as it was written", () => {
  expect(pageHeaders(headersFile(PAGE_HEADERS))).toEqual(PAGE_HEADERS);
});
