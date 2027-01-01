import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { fingerprint } from "@devbox/machine/signed.ts";
import { Effect, Schema } from "effect";

import { databaseFile } from "../src/hub/database-file.ts";
import { freePort } from "../src/machine/proxy.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { TAKES_ANY } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { devbox, poll, start, untilListening } from "./support/run.ts";

const SPOKE = "http://127.0.0.1:3900";
const NONCE = "edge-7-challenge-0001";
const RUN = "20261130T120030000Z-a1b2c3";
const GO = { kind: "tool", id: "go" } as const;

const Machines = Schema.Struct({
  machines: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const Setups = Schema.Struct({
  setups: Schema.Array(
    Schema.Struct({
      waits: Schema.Array(
        Schema.Struct({ state: Schema.String, by: Schema.String })
      ),
    })
  ),
});

const Copy = Schema.Struct({
  do: Schema.String,
  tools: Schema.optionalKey(Schema.String),
  restart: Schema.optionalKey(Schema.String),
});

test("devbox hub gives a machine what waited, also after it starts again, and once", async () => {
  const m = makeMachine();
  const made = await devbox({ HOME: m.home }, ["hub", "key"], { machine: m });
  const ui = mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-"));

  const saysNow = (tools: readonly string[], status: string | null) => {
    m.pages.set(
      `${SPOKE}/api/spoke`,
      JSON.stringify({
        kind: "computer",
        vitals: {
          load: 0.12,
          memory: { used: 1, total: 2 },
          disk: { used: 61, total: 100 },
        },
        trusts: [fingerprint(made.out.trim())],
        chosen: { ...TAKES_ANY, tools },
        installed: { tools, agents: [] },
        copying: { off: [], unlisted: 0, signsIn: true },
        runs:
          status === null
            ? []
            : [
                {
                  status,
                  id: RUN,
                  what: "copy",
                  startedAt: "2026-11-30T12:00:30.000Z",
                  endedAt: null,
                  tail: [],
                },
              ],
      })
    );
  };

  m.pages.set(`${SPOKE}/api/challenge`, JSON.stringify({ nonce: NONCE }));
  m.answerPost = ({ url }) =>
    url === `${SPOKE}/api/do`
      ? { status: 202, body: JSON.stringify({ asked: true, run: RUN }) }
      : undefined;

  const kept = () => readFileSync(databaseFile(m.home), "utf-8");

  const copies = () =>
    m.posts.flatMap(({ body, url }) => {
      const asked = url === `${SPOKE}/api/do` ? readJson(Copy, body) : null;

      return asked?.do === "copy" ? [asked] : [];
    });

  const during = async <T>(
    run: (
      ask: (at: string, method?: string, body?: string) => Promise<string>
    ) => Promise<T>
  ) => {
    const port = await Effect.runPromise(freePort);
    const base = `http://127.0.0.1:${port}`;

    const hub = start(
      { HOME: m.home, ...githubSettings(base) },
      ["hub", "--port", `${port}`, "--spoke-port", "3900", "--ui", ui],
      { machine: m }
    );

    await untilListening(hub);
    const cookie = await signedInCookie(base);

    const used = await run(async (at, method = "GET", body = "") => {
      const answered = await fetch(`${base}${at}`, {
        method,
        headers: { cookie },
        ...(body !== "" && { body }),
      });

      return await answered.text();
    });

    await hub.stop();
    expect(`${hub.out()}${hub.err()}`).not.toContain(NONCE);

    return used;
  };

  const before = await during(async (ask) => {
    const { machines } = readJson(Machines, await ask("/api/machines"));
    const name = machines[0]?.name ?? "";

    const { id } = readJson(
      Schema.Struct({ id: Schema.String }),
      await ask(
        "/api/setups",
        "POST",
        JSON.stringify({
          name: "Everyday",
          machines: [name],
          things: [GO],
          keeps: [],
        })
      )
    );

    await ask(
      `/api/setups/${id}/give`,
      "POST",
      JSON.stringify({
        machines: [name],
        things: [GO],
        restart: true,
      })
    );

    return await ask("/api/setups");
  });

  expect(readJson(Setups, before).setups[0]?.waits).toEqual([
    { state: "waits", by: "user-4242" },
  ]);
  expect(copies()).toEqual([]);

  saysNow([], null);
  await during(async () => {
    await poll(() => copies()[0], 100, 20);
  });

  const after = await during(async (ask) => await ask("/api/setups"));

  expect(copies()).toEqual([{ do: "copy", tools: "go", restart: "no" }]);
  expect(readJson(Setups, after).setups[0]?.waits).toMatchObject([
    { state: "going" },
  ]);
  expect(kept()).not.toContain(NONCE);

  saysNow(["go"], "ok");

  const done = await during(async (ask) => {
    await poll(() => (kept().includes('"waited"') ? true : undefined), 50, 20);

    return [await ask("/api/record"), await ask("/api/setups")];
  });

  expect(copies()).toHaveLength(1);
  expect(done[0]).toContain('"given"');
  expect(readJson(Setups, done[1] ?? "").setups[0]?.waits).toEqual([]);
});
