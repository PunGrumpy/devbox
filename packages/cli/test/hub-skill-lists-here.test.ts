import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { fingerprint } from "@devbox/machine/signed.ts";
import { SkillsList } from "@devbox/machine/skills-list.ts";
import { Effect, Schema } from "effect";

import { databaseFile } from "../src/hub/database-file.ts";
import { freePort } from "../src/machine/proxy.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, poll, start, untilListening } from "./support/run.ts";
import { answersWith, listNamed, summaryOf } from "./support/skill-lists.ts";

const SPOKE = "http://127.0.0.1:3900";
const PRIVATE = "zanzibar-harbour";
const PRIVATE_USE = "Moor the quillon ferry.";

const LIST = listNamed([PRIVATE, "boil-tea", "whistle"], (name) =>
  name === PRIVATE ? PRIVATE_USE : null
);

const Sent = Schema.Struct({
  do: Schema.String,
  from: Schema.optionalKey(Schema.String),
  list: Schema.optionalKey(Schema.String),
});

const TOLD = {
  act: "link",
  skills: 1,
  accounts: [{ at: 0, count: 1 }],
  left: {},
};

const LINKED = {
  ...listNamed([PRIVATE, "boil-tea"]),
  readAt: "2026-11-30T12:00:20.000Z",
};

const Read = Schema.Struct({
  machine: Schema.String,
  state: Schema.String,
  list: Schema.NullOr(SkillsList),
});

const m = makeMachine();
let base = "";
let list: SkillsList = LIST;
let hub: ReturnType<typeof start> | undefined;
let owner = {};

beforeAll(async () => {
  const made = await devbox({ HOME: m.home }, ["hub", "key"], { machine: m });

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
      skills: summaryOf(LIST),
    })
  );
  m.pages.set(
    `${SPOKE}/api/challenge`,
    JSON.stringify({ nonce: "edge-7-challenge-0001" })
  );
  m.answerPost = ({ body, url }) => {
    if (url !== `${SPOKE}/api/do`) {
      return;
    }

    const { do: asked, ...fields } = readJson(Sent, body);

    if (asked === "skills") {
      return answersWith(() => list)(fields);
    }

    if (asked === "link") {
      list = LINKED;

      return { status: 200, body: JSON.stringify(TOLD) };
    }

    return { status: 200, body: '{"left":true}' };
  };

  const port = await Effect.runPromise(freePort);
  base = `http://127.0.0.1:${port}`;
  hub = start(
    { HOME: m.home, ...githubSettings(base) },
    [
      "hub",
      "--port",
      String(port),
      "--spoke-port",
      "3900",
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

const kept = () => readFileSync(databaseFile(m.home), "utf-8");

const sending = (body?: string) => (body === undefined ? null : { body });

const get = async (at: string, method = "GET", body?: string) => {
  const answered = await fetch(`${base}${at}`, {
    method,
    headers: owner,
    ...sending(body),
  });

  return await answered.text();
};

const machineHere = async () => {
  const Named = Schema.Struct({
    machines: Schema.Array(Schema.Struct({ name: Schema.String })),
  });

  const { machines } = readJson(Named, await get("/api/machines"));

  return machines[0]?.name ?? "";
};

test("devbox hub asks a spoke for its skills, keeps them in a file only its owner reads, and logs no name and no description", async () => {
  const at = `/api/machines/${await machineHere()}/skills`;

  await poll(() => (kept().includes(PRIVATE) ? true : undefined), 100, 20);
  const read = readJson(Read, await get(at));

  expect(read).toMatchObject({ list: LIST, state: "current" });

  for (const text of [
    hub?.err(),
    hub?.out(),
    await get("/api/record"),
    await get("/api/machines"),
    m.posts.map(({ body, url }) => `${url} ${body}`).join("\n"),
  ]) {
    expect(text).not.toContain(PRIVATE);
    expect(text).not.toContain(PRIVATE_USE);
  }
});

test("devbox hub asks for the list at once after a press that linked skills", async () => {
  const name = await machineHere();

  await get(
    `/api/machines/${name}/link`,
    "POST",
    JSON.stringify({
      act: "link",
      list: LIST.rev,
      skills: "all",
      accounts: "all",
    })
  );

  const read = readJson(Read, await get(`/api/machines/${name}/skills`));
  expect(read).toMatchObject({ list: LINKED, state: "current" });
});

test("devbox hub drops the list of a machine that leaves it", async () => {
  const name = await machineHere();
  await get(`/api/machines/${name}/leave`, "POST");
  const read = readJson(Read, await get(`/api/machines/${name}/skills`));

  expect(read.list).toBeNull();
});
