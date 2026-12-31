import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { attention } from "@/lib/attention";
import { snapshotSchema } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { createModelHub } from "./search/page/model-hub";

const sharedSchema = z.object({
  setups: z.array(
    z.object({ machines: z.array(z.object({ name: z.string() })) })
  ),
});

interface Ask {
  readonly body?: unknown;
  readonly method: string;
  readonly path: string;
}

interface AskAs extends Ask {
  readonly role: Role | "nobody";
}

const READS = [
  "access",
  "agent-tokens",
  "dotfiles",
  "invites",
  "login",
  "machines",
  "month",
  "notice-places",
  "people",
  "projects",
  "record",
  "settings",
  "setups",
].map((name) => ({ method: "GET", path: `/api/${name}` }));

const PLACE = {
  address: "https://hooks.example.com/devbox",
  kinds: ["machines"],
  name: "ops",
};

const DOTFILES = {
  agents: [],
  files: [{ path: ".zshrc", runs: false, text: "alias gs='git status'\n" }],
  name: "made here",
  skills: [],
  tools: [],
  what: "",
};

const FOR_OWNERS = [
  { body: DOTFILES, method: "POST", path: "/api/dotfiles" },
  { method: "GET", path: "/api/dotfiles/devbox/1" },
  { method: "POST", path: "/api/dotfiles/devbox/1/code" },
  {
    body: { ...DOTFILES, from: 1 },
    method: "PUT",
    path: "/api/dotfiles/0123456789ab",
  },
  { method: "DELETE", path: "/api/dotfiles/0123456789ab" },
  {
    body: { keeps: [], machines: [], name: "made here too", things: [] },
    method: "POST",
    path: "/api/setups",
  },
  { body: {}, method: "PUT", path: "/api/setups/0123456789ab" },
  { method: "DELETE", path: "/api/setups/0123456789ab" },
  { body: { name: "edge-20" }, method: "POST", path: "/api/enroll" },
  {
    body: { login: "octocat", role: "viewer" },
    method: "POST",
    path: "/api/people",
  },
  {
    body: { for: "friend@example.com", role: "viewer" },
    method: "POST",
    path: "/api/invites",
  },
  { method: "DELETE", path: "/api/invites/999" },
  { body: { door: "invited" }, method: "PUT", path: "/api/access" },
  {
    body: { for: "example.com", role: "viewer" },
    method: "POST",
    path: "/api/access/allowed",
  },
  { method: "DELETE", path: "/api/access/allowed/999" },
  {
    body: { role: "viewer" },
    method: "PUT",
    path: "/api/access/requests/999",
  },
  { method: "DELETE", path: "/api/access/requests/999" },
  { body: { role: "viewer" }, method: "PUT", path: "/api/people/1" },
  { method: "DELETE", path: "/api/people/1" },
  {
    body: { deploys: [], machines: "all", name: "made here" },
    method: "POST",
    path: "/api/agent-tokens",
  },
  { method: "DELETE", path: "/api/cloudflare" },
  { method: "DELETE", path: "/api/machines/edge-7" },
  { method: "POST", path: "/api/machines/edge-7/reboot" },
  { method: "POST", path: "/api/machines/edge-7/updates" },
  ...[
    { act: "turn-on" },
    { act: "turn-off" },
    { act: "restore", snapshot: "1a2b3c4d" },
  ].map((body) => ({
    body,
    method: "POST",
    path: "/api/machines/edge-7/backup-memory",
  })),
];

const SEARCHED = new Set([
  ...READS.flatMap(({ path: at }) =>
    ["/api/dotfiles", "/api/month", "/api/setups"].includes(at)
      ? []
      : [`GET ${at}`]
  ),
  ...[
    "backup-database",
    "backup-project",
    "database",
    "deploy",
    "apply",
    "copy",
    "project",
    "project-secret",
  ].map((act) => `POST /api/machines/edge-7/${act}`),
  "DELETE /api/access/allowed/999",
  "DELETE /api/access/requests/999",
  "DELETE /api/invites/999",
  "DELETE /api/notice-places/none",
  "DELETE /api/people/1",
  "POST /api/access/allowed",
  "POST /api/invites",
  "POST /api/notice-places",
  "POST /api/notice-places/none/test",
  "PUT /api/access",
  "PUT /api/access/requests/999",
  "PUT /api/notice-places/none",
  "PUT /api/people/1",
]);

const isSearched = ({ method, path: at }: Ask) =>
  SEARCHED.has(`${method} ${at}`);

const TOKEN = { token: "x".repeat(43) };

const LOOK = { body: TOKEN, method: "POST", path: "/api/invites/look" };

const FOR_MEMBERS = [
  {
    body: { project: "web" },
    method: "POST",
    path: "/api/machines/edge-7/deploy",
  },
  {
    body: { project: "web" },
    method: "POST",
    path: "/api/machines/edge-7/backup-project",
  },
  {
    body: { act: "run" },
    method: "POST",
    path: "/api/machines/edge-7/backup-memory",
  },
];

const WRONG = [
  { body: {}, method: "POST", path: "/api/dotfiles" },
  { method: "GET", path: "/api/dotfiles/0123456789ab/1" },
  { method: "DELETE", path: "/api/dotfiles/devbox" },
  { body: {}, method: "POST", path: "/api/dotfiles/take" },
  { body: {}, method: "POST", path: "/api/agent-tokens" },
  { body: {}, method: "PUT", path: "/api/agent-tokens/none" },
  { method: "DELETE", path: "/api/agent-tokens/none" },
  { body: {}, method: "POST", path: "/api/agent-tokens/none/replace" },
  { body: {}, method: "POST", path: "/api/notice-places" },
  { body: PLACE, method: "PUT", path: "/api/notice-places/none" },
  { method: "DELETE", path: "/api/notice-places/none" },
  { method: "POST", path: "/api/notice-places/none/test" },
  { body: {}, method: "POST", path: "/api/people" },
  { body: { role: "none" }, method: "PUT", path: "/api/people/1" },
  { body: {}, method: "POST", path: "/api/invites" },
  { body: { door: "open" }, method: "PUT", path: "/api/access" },
  { body: {}, method: "POST", path: "/api/access/allowed" },
  {
    body: { for: "example.com", role: "owner" },
    method: "POST",
    path: "/api/access/allowed",
  },
  {
    body: { role: "none" },
    method: "PUT",
    path: "/api/access/requests/999",
  },
  { body: {}, method: "POST", path: "/api/enroll" },
  { body: { name: "edge 20" }, method: "POST", path: "/api/enroll" },
  { method: "GET", path: "/api/cloudflare" },
  { method: "DELETE", path: "/api/machines/nowhere" },
  { method: "GET", path: "/api/record?before=x" },
  { method: "GET", path: "/api/skills?q=a" },
  { method: "GET", path: "/api/repo?url=nope" },
  { method: "GET", path: "/api/machines/nowhere/log?run=x" },
  { body: {}, method: "POST", path: "/api/machines/nowhere/apply" },
  { method: "GET", path: "/api/machines/edge-7/journal" },
  { method: "GET", path: "/api/machines/nowhere/connections" },
  ...[
    "project",
    "deploy",
    "project-secret",
    "database",
    "backup-database",
    "backup-memory",
    "clean",
    "link",
  ].map((act) => ({
    body: {},
    method: "POST",
    path: `/api/machines/edge-7/${act}`,
  })),
  ...[
    { act: "restore" },
    { act: "restore", snapshot: "--help" },
    { act: "run", settings: "x" },
  ].map((body) => ({
    body,
    method: "POST",
    path: "/api/machines/edge-7/backup-memory",
  })),
  { method: "GET", path: "/api/nothing" },
];

const as = (role: AskAs["role"], asks: readonly Ask[]) =>
  asks.map((ask) => ({ ...ask, role }) satisfies AskAs);

const SIGNED_IN = [
  ...as("viewer", [...READS, LOOK, ...FOR_OWNERS, ...FOR_MEMBERS]),
  ...as("member", [...READS, ...FOR_OWNERS]),
  ...as("owner", [
    ...READS,
    ...WRONG,
    { body: { name: "edge-20" }, method: "POST", path: "/api/enroll" },
    {
      body: { deploys: [], machines: "all", name: "made here" },
      method: "POST",
      path: "/api/agent-tokens",
    },
    { method: "DELETE", path: "/api/cloudflare" },
  ]),
];

const SIGNED_OUT = as("nobody", [
  ...READS,
  LOOK,
  { ...LOOK, path: "/api/invites/take" },
  {
    body: { code: "made-up" },
    method: "POST",
    path: "/api/dotfiles/take",
  },
  { body: { note: "" }, method: "POST", path: "/api/access/ask" },
  ...FOR_OWNERS,
  ...FOR_MEMBERS,
]);

const saidSchema = z.object({ body: z.string(), status: z.number() });
const jsonSchema = z.json();
const fieldsSchema = z.record(z.string(), z.unknown());

const answer = (
  { method, path: at, role }: AskAs,
  { body, status }: z.infer<typeof saidSchema>
) => ({
  ask: `${role}: ${method} ${at}`,
  fields:
    body === ""
      ? []
      : Object.keys(fieldsSchema.parse(JSON.parse(body))).toSorted(),
  status,
});

const askReal = async (asks: readonly AskAs[]) => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "answers.ts")],
    { stdin: Response.json(asks) }
  );

  const said = z.array(saidSchema).parse(await new Response(ran.stdout).json());

  return asks.map((ask, index) => answer(ask, saidSchema.parse(said[index])));
};

const freePort = async () => {
  const taken = Bun.serve({
    fetch: () => new Response(),
    hostname: "127.0.0.1",
    port: 0,
  });

  const { port } = taken;

  await taken.stop(true);

  return port;
};

const fakeOn = (port: number | undefined) => ({
  at: `http://127.0.0.1:${port}`,
  ran: Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "../dev/fake-hub.ts")],
    { env: { ...process.env, FAKE_HUB_PORT: `${port}` } }
  ),
});

let fake: ReturnType<typeof fakeOn> | null = null;
let real: Awaited<ReturnType<typeof askReal>> = [];

const askFake = async (ask: AskAs) => {
  const response = await fetch(`${fake?.at}${ask.path}`, {
    body: ask.body === undefined ? undefined : JSON.stringify(ask.body),
    headers: { cookie: `devbox-role=${ask.role}` },
    method: ask.method,
  });

  return answer(ask, { body: await response.text(), status: response.status });
};

const askModel = ({ body, method, path: at, role }: AskAs) => {
  const hub = createModelHub();
  const { pathname, searchParams } = new URL(at, "https://hub.example.com");

  if (role === "nobody") {
    hub.change({ people: [] });
  } else {
    hub.setRole(role);
  }

  return answer(
    { path: at, method, role },
    hub.answer({
      method,
      body: jsonSchema.parse(body ?? null),
      path: pathname,
      query: searchParams,
    })
  );
};

beforeAll(async () => {
  fake = fakeOn(await freePort());

  [real] = await Promise.all([
    askReal([...SIGNED_IN, ...SIGNED_OUT]),
    fake.ran.stdout.getReader().read(),
  ]);
});

afterAll(async () => {
  fake?.ran.kill();
  await fake?.ran.exited;
});

describe("the hub the page is made against", () => {
  test("has a machine in its worst case whose one trouble is a report longer than the hub reads", async () => {
    const response = await fetch(`${fake?.at}/api/machines`, {
      headers: { cookie: "devbox-data=worst" },
    });

    const snapshot = snapshotSchema.parse(await response.json());
    const items = attention(snapshot, Date.now());

    const troubles = snapshot.machines
      .filter(({ hostPassedOver }) => hostPassedOver !== undefined)
      .map(({ name }) =>
        items.filter(({ machine }) => machine === name).map(({ kind }) => kind)
      );

    expect(troubles).toEqual([["too-long"]]);
  });

  test.each([
    "alone",
    "busy",
    "crowd",
    "dozen",
    "folders",
    "many",
    "quiet",
    "together",
    "worst",
    "yours",
  ])(
    "keeps every other machine of its %s data when one is removed",
    async (data) => {
      const headers = { cookie: `devbox-data=${data}` };

      const names = async () => {
        const response = await fetch(`${fake?.at}/api/machines`, { headers });
        const { machines } = snapshotSchema.parse(await response.json());

        return machines.map(({ name }) => name);
      };

      const remove = async (name: string) =>
        await fetch(`${fake?.at}/api/machines/${encodeURIComponent(name)}`, {
          headers,
          method: "DELETE",
        });

      const before = await names();
      const [first = ""] = before;

      await remove(first);

      expect(first).not.toBe("");
      expect(await names()).toEqual(before.slice(1));

      await remove("edge-7");

      expect(await names()).toEqual(
        before.slice(1).filter((name) => name !== "edge-7")
      );
    }
  );

  test("takes a machine that is removed out of its setup, and out of no other data's", async () => {
    const shared = async (data: string) => {
      const response = await fetch(`${fake?.at}/api/setups`, {
        headers: { cookie: `devbox-data=${data}` },
      });

      const { setups } = sharedSchema.parse(await response.json());

      return setups.map(({ machines }) => machines.map(({ name }) => name));
    };

    const [others, untouched] = [await shared("demo"), await shared("odd")];
    const before = await shared("together");

    const response = await fetch(`${fake?.at}/api/machines/laptop`, {
      headers: { cookie: "devbox-data=together" },
      method: "DELETE",
    });

    expect(response.status).toBe(204);

    expect(before.flat()).toContain("laptop");
    expect(await shared("together")).toEqual(
      before.map((names) => names.filter((name) => name !== "laptop"))
    );
    expect([await shared("demo"), await shared("odd")]).toEqual([
      others,
      untouched,
    ]);
  });

  test("answers with the status and the fields the real one answers with", async () => {
    const signedIn = await Promise.all(SIGNED_IN.map(askFake));

    await fetch(`${fake?.at}/api/logout`, { method: "POST" });

    const signedOut = await Promise.all(SIGNED_OUT.map(askFake));

    expect([...signedIn, ...signedOut]).toEqual(real);
  });
});

describe("the hub the searches ask", () => {
  test("answers what they ask it with the status and the fields of the real one", () => {
    const asks = [...SIGNED_IN, ...SIGNED_OUT].filter(isSearched);

    expect(asks.length).toBeGreaterThan(60);
    expect(asks.map(askModel)).toEqual(
      real.filter(({ ask }) => SEARCHED.has(ask.split(": ")[1] ?? ""))
    );
  });
});
