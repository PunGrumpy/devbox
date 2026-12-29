import { describe, expect, test } from "bun:test";

import { MAX_BODY_BYTES as SPOKE_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import {
  ALREADY_LIVE,
  DEPLOY_RUNNING,
  MAX_DATA,
  MAX_DOMAINS,
  MAX_SECRET_BYTES,
  DOMAIN_TAKEN,
  BACKUP_RUNNING,
  NO_BACKUP,
  NO_DATA,
  NO_DOCKER,
  NO_PROJECT,
  NOT_KEPT,
  PROJECT_LOG_REFUSED,
  PROJECT_NAME_REFUSED,
  PROJECT_REFUSED,
  PROJECT_UNWRITTEN,
  SECRET_EMPTY,
  SECRET_MANY_LINES,
  SECRET_UNOPENED,
  SECRET_UNWRITTEN,
  RELEASE_REFUSED,
  REMOVE_UNFINISHED,
} from "@devbox/machine/project.ts";
import {
  AGENT_NOT_CONNECTED,
  NO_WORKSPACE,
  notAllowed,
  notDone,
  WORKSPACE_NOT_ALLOWED,
} from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { MAX_BODY_BYTES } from "../src/hub/api.ts";
import type { Reply } from "../src/hub/login.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import {
  machineOver,
  PROJECT,
  saying,
  SPEC,
  workerOver,
} from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const ON_EDGE_7 = "/api/machines/edge-7";
const TAKEN = saying(202, { project: "web", release: "5" });

const { deployment, name, releases, running } = PROJECT;

const LOG = {
  project: { name, deployment, running, releases },
  release: "5",
  log: "deploy",
  lines: ["step 1 of 2", "the build ended with 1"],
  cut: false,
};

const Listed = Schema.Struct({ projects: Schema.Array(Schema.Unknown) });

const saidIn = (reply: Reply) => ({
  status: reply.status,
  body: readJson(Schema.Unknown, String(reply.body)),
});

const refused = (status: number, error: string) => ({
  status,
  body: { error },
});

const calledBy = (login: string) => ({
  ...SIGNED_IN,
  user: { ...SIGNED_IN.user, login },
});

const LABEL = "a".repeat(61);
const LONGEST_PATH = `/${"r".repeat(100)}`.repeat(8);

const LONGEST = {
  name: "w".repeat(32),
  source: {
    kind: "repo",
    url: `https://${"g".repeat(253)}:65535${LONGEST_PATH}`,
    branch: "b".repeat(100),
    follow: false,
  },
  port: 65_535,
  health: `/${"h".repeat(199)}`,
  domains: Array.from({ length: MAX_DOMAINS }, (_, i) =>
    [`${i}${LABEL}`, LABEL, LABEL, LABEL, "co"].join(".")
  ),
  https: false,
  data: Array.from({ length: MAX_DATA }, (_, i) => `/${i}${"d".repeat(98)}`),
};

const LONGEST_SEALED = "B".padEnd(
  Math.ceil(((MAX_SECRET_BYTES + 65 + 12 + 16) * 4) / 3),
  "s"
);

const BAD_SPECS = [
  { ...SPEC, by: "somebody-else" },
  { ...SPEC, secrets: { TOKEN: "made-up" } },
  { ...SPEC, name: "Web" },
  { ...SPEC, name: "--privileged" },
  { ...SPEC, port: 0 },
  { ...SPEC, port: "3000" },
  { ...SPEC, health: "healthz" },
  { ...SPEC, health: "/healthz;id" },
  { ...SPEC, domains: [] },
  { ...SPEC, domains: ["app.example.com {"] },
  {
    ...SPEC,
    domains: Array.from({ length: 6 }, (_, i) => `a${i}.example.com`),
  },
  { ...SPEC, https: "yes" },
  { ...SPEC, source: { kind: "compose", url: "https://git.example.com/a/b" } },
  { ...SPEC, source: { ...SPEC.source, branch: "--upload-pack=id" } },
  { ...SPEC, source: { ...SPEC.source, branch: "main@{1}" } },
  { ...SPEC, source: { ...SPEC.source, branch: "HEAD" } },
  { ...SPEC, source: { ...SPEC.source, url: "http://git.example.com/a/b" } },
  {
    ...SPEC,
    source: { ...SPEC.source, url: "https://user:made-up@git.example.com/a/b" },
  },
  { ...SPEC, source: { kind: "image", image: "--privileged" } },
  { name: "web" },
].map((spec) => JSON.stringify(spec));

const REFUSALS = [
  [
    400,
    PROJECT_REFUSED,
    400,
    "That is not a project: name, source, port, health, domains, https and data.",
  ],
  [
    400,
    PROJECT_NAME_REFUSED,
    400,
    "A project's name is lowercase letters, digits and '-', 32 at most.",
  ],
  [400, RELEASE_REFUSED, 400, "A release is a number, such as 3."],
  [
    400,
    PROJECT_LOG_REFUSED,
    400,
    'A project\'s log read asks for 1 to 200 lines of "deploy" or "app".',
  ],
  [
    409,
    NO_DOCKER,
    409,
    "Docker does not answer on edge-7, so it runs no projects. Install Docker there, or start it, then try again.",
  ],
  [404, NO_PROJECT, 404, "edge-7 has no project of that name."],
  [
    409,
    DEPLOY_RUNNING,
    409,
    "edge-7 is already deploying that project. Its deploy log shows how that goes. Try again once it ends.",
  ],
  [
    409,
    DOMAIN_TAKEN,
    409,
    "Another project on edge-7 already answers on one of those domains. Take the domain off that project first, or use another.",
  ],
  [
    409,
    NOT_KEPT,
    409,
    "edge-7 does not have that release any more. It keeps only the one before the live one to go back to.",
  ],
  [
    409,
    ALREADY_LIVE,
    409,
    "Visitors of that project on edge-7 already get that release.",
  ],
  [
    502,
    REMOVE_UNFINISHED,
    502,
    "edge-7 removed only part of that project. Remove it again to finish.",
  ],
  [
    500,
    PROJECT_UNWRITTEN,
    500,
    "edge-7 could not write that project down, so it changed nothing. Check that its disk is not full, then try again.",
  ],
  [
    409,
    SECRET_UNOPENED,
    409,
    "edge-7 could not open that secret, so it changed nothing. Its key may have changed, so reload the page and try again.",
  ],
  [
    400,
    SECRET_EMPTY,
    400,
    "A secret's value is not empty, so devboxd changed nothing.",
  ],
  [
    400,
    SECRET_MANY_LINES,
    400,
    "A secret's value is one line, so devboxd changed nothing.",
  ],
  [
    500,
    SECRET_UNWRITTEN,
    500,
    "edge-7 could not write that project's env file, so it changed nothing. Check that its disk is not full, then try again.",
  ],
  [
    409,
    NO_BACKUP,
    409,
    "edge-7 has no backups of projects set up. Root on edge-7 sets them up once.",
  ],
  [409, BACKUP_RUNNING, 409, "edge-7 is already backing that project up."],
  [
    409,
    NO_DATA,
    409,
    "That project keeps no folder, so there is no data to back up.",
  ],
  [
    409,
    NO_WORKSPACE,
    409,
    "The devboxd on edge-7 is too old for deploying, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.",
  ],
  [
    403,
    WORKSPACE_NOT_ALLOWED,
    409,
    "The devboxd on edge-7 is too old for deploying, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.",
  ],
  [
    409,
    AGENT_NOT_CONNECTED,
    409,
    "The devboxd on edge-7 is too old for deploying, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.",
  ],
  [
    404,
    notDone("deploy"),
    404,
    "The devboxd on edge-7 is too old for deploying, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.",
  ],
  [
    403,
    notAllowed("deploy"),
    403,
    "edge-7 does not allow deploying, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.",
  ],
  [409, "<b>words</b> of a machine", 502, "edge-7 did not start the deploy."],
] as const;

describe.each(HUBS)("a machine's projects through %s", (_, hubOver) => {
  test("a project is signed whole with who asks, and answers 202 with its release", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const reply = await ask("POST", `${ON_EDGE_7}/project`, {
      body: JSON.stringify(SPEC),
    });

    expect(saidIn(reply)).toEqual({
      status: 202,
      body: { project: "web", release: "5" },
    });
    expect(asked).toEqual([
      { do: "project", spec: JSON.stringify(SPEC), by: "user-4242" },
    ]);
  });

  test.each(["fix/#1284-login", "renovate/@types/node", "feature/c++-build"])(
    "a project on the branch %s is signed with that branch",
    async (branch) => {
      const { ask, asked } = hubOver({ says: TAKEN });
      const spec = { ...SPEC, source: { ...SPEC.source, branch } };

      const reply = await ask("POST", `${ON_EDGE_7}/project`, {
        body: JSON.stringify(spec),
      });

      expect(reply.status).toBe(202);
      expect(asked).toEqual([
        { do: "project", spec: JSON.stringify(spec), by: "user-4242" },
      ]);
    }
  );

  test("a deploy is of the newest version, or back to the release it names", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const newest = await ask("POST", `${ON_EDGE_7}/deploy`, {
      body: '{"project":"web"}',
    });

    const back = await ask("POST", `${ON_EDGE_7}/deploy`, {
      body: '{"project":"web","release":"3"}',
    });

    expect([newest.status, back.status]).toEqual([202, 202]);
    expect(saidIn(newest).body).toEqual({ project: "web", release: "5" });
    expect(asked).toEqual([
      { do: "deploy", project: "web", by: "user-4242" },
      { do: "deploy", project: "web", release: "3", by: "user-4242" },
    ]);
  });

  test("a removal names the project in its address, and answers 200 with it", async () => {
    const { ask, asked } = hubOver({ says: saying(200, { removed: "web" }) });
    const reply = await ask("DELETE", `${ON_EDGE_7}/project?project=web`);

    expect(saidIn(reply)).toEqual({ status: 200, body: { removed: "web" } });
    expect(asked).toEqual([{ do: "remove-project", project: "web" }]);
  });

  test("a secret goes on sealed as the page sealed it, and null takes it out", async () => {
    const written = { project: "web", name: "TOKEN" };
    const { ask, asked } = hubOver({ says: saying(200, written) });

    const wrote = await ask("POST", `${ON_EDGE_7}/project-secret`, {
      body: JSON.stringify({ ...written, sealed: LONGEST_SEALED }),
    });

    const removed = await ask("POST", `${ON_EDGE_7}/project-secret`, {
      body: JSON.stringify({ ...written, sealed: null }),
    });

    expect([saidIn(wrote), saidIn(removed)]).toEqual([
      { status: 200, body: written },
      { status: 200, body: written },
    ]);
    expect(asked).toEqual([
      { do: "project-secret", ...written, sealed: LONGEST_SEALED },
      { do: "project-secret", ...written },
    ]);
  });

  test("a secret that is not sealed, or has no name a program can read, is refused before anything is signed", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const replies = await Promise.all(
      [
        { project: "web", name: "TOKEN", value: "in the clear" },
        { project: "web", name: "TOKEN" },
        { project: "web", name: "TOKEN", sealed: "in the clear" },
        { project: "web", name: "TOKEN", sealed: "hunter2" },
        { project: "web", name: "A=B", sealed: null },
        { project: "../web", name: "TOKEN", sealed: null },
      ].map(
        async (body) =>
          await ask("POST", `${ON_EDGE_7}/project-secret`, {
            body: JSON.stringify(body),
          })
      )
    );

    expect(replies.map(({ status }) => status)).toEqual(replies.map(() => 400));
    expect(JSON.stringify(replies)).not.toMatch(/in the clear|hunter2/u);
    expect(asked).toEqual([]);
  });

  test("a backup starts at once and answers 202", async () => {
    const { ask, asked } = hubOver({ says: saying(200, { backingUp: "web" }) });

    const reply = await ask("POST", `${ON_EDGE_7}/backup-project`, {
      body: '{"project":"web"}',
    });

    expect(saidIn(reply)).toEqual({ status: 202, body: { backingUp: "web" } });
    expect(asked).toEqual([{ do: "backup-project", project: "web" }]);
  });

  test("a log comes back with its lines and the project, for the release asked or the newest", async () => {
    const { ask, asked } = hubOver({ says: saying(200, LOG) });

    const newest = await ask(
      "GET",
      `${ON_EDGE_7}/project-log?project=web&log=deploy&lines=50&release=`
    );

    await ask(
      "GET",
      `${ON_EDGE_7}/project-log?project=web&log=app&lines=200&release=4`
    );

    expect(saidIn(newest)).toEqual({ status: 200, body: LOG });
    expect(asked).toEqual([
      { do: "project-log", project: "web", log: "deploy", lines: "50" },
      {
        do: "project-log",
        project: "web",
        log: "app",
        lines: "200",
        release: "4",
      },
    ]);
  });

  test("a page cannot say who asks, and a login no machine takes is signed as the hub page", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const forged = await Promise.all([
      ask("POST", `${ON_EDGE_7}/deploy`, {
        body: '{"project":"web","by":"somebody-else"}',
      }),
      ask("POST", `${ON_EDGE_7}/project`, {
        body: JSON.stringify({ ...SPEC, by: "somebody-else" }),
      }),
    ]);

    expect(forged.map(({ status }) => status)).toEqual([400, 400]);
    expect(asked).toEqual([]);

    await ask("POST", `${ON_EDGE_7}/deploy?by=somebody-else`, {
      body: '{"project":"web"}',
    });
    await ask("POST", `${ON_EDGE_7}/deploy`, {
      body: '{"project":"web"}',
      caller: calledBy(""),
    });

    expect(asked.map(({ by }) => by)).toEqual(["user-4242", "hub page"]);
  });

  test("a project that is not one is refused before anything is signed", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const replies = await Promise.all(
      [...BAD_SPECS, "", "{", "null"].map(
        async (body) => await ask("POST", `${ON_EDGE_7}/project`, { body })
      )
    );

    for (const reply of replies) {
      expect(saidIn(reply)).toEqual(
        refused(
          400,
          "That is not a project: name, source, port, health, domains, https and data."
        )
      );
    }

    expect(asked).toEqual([]);
  });

  test("a deploy, a removal and a log read that name nothing a machine could hold are refused before anything is signed", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const replies = await Promise.all([
      ask("POST", `${ON_EDGE_7}/deploy`, { body: '{"project":"--all"}' }),
      ask("POST", `${ON_EDGE_7}/deploy`, {
        body: '{"project":"web","release":"latest"}',
      }),
      ask("POST", `${ON_EDGE_7}/deploy`, {
        body: '{"project":"web","image":"ghcr.io/example/other"}',
      }),
      ask("DELETE", `${ON_EDGE_7}/project`),
      ask("DELETE", `${ON_EDGE_7}/project?project=..%2Fweb`),
      ask("GET", `${ON_EDGE_7}/project-log?project=web&log=deploy&lines=201`),
      ask("GET", `${ON_EDGE_7}/project-log?project=web&log=deploy`),
      ask("GET", `${ON_EDGE_7}/project-log?project=web&log=env&lines=5`),
      ask(
        "GET",
        `${ON_EDGE_7}/project-log?project=web&log=app&lines=5&release=0`
      ),
    ]);

    expect(replies.map(({ status }) => status)).toEqual(replies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("the longest project a person can set up fits what a hub and a machine read", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });
    const body = JSON.stringify(LONGEST);

    const { status } = await ask("POST", `${ON_EDGE_7}/project`, {
      body,
      caller: calledBy("l".repeat(64)),
    });

    const signed = JSON.stringify({
      ...asked[0],
      at: new Date().toISOString(),
      nonce: "n".repeat(128),
    });

    expect(status).toBe(202);
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(Buffer.byteLength(signed)).toBeLessThanOrEqual(SPOKE_BODY_BYTES);
  });

  test.each(REFUSALS)(
    "a machine's %d %j is the page's %d in the hub's own words",
    async (status, error, shown, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });

      const reply = await ask("POST", `${ON_EDGE_7}/deploy`, {
        body: '{"project":"web"}',
      });

      expect(saidIn(reply)).toEqual(refused(shown, says));
    }
  );

  test("an answer that is not one is a 502 that says what did not happen", async () => {
    const { ask } = hubOver({ says: saying(200, { made: "up" }) });

    const replies = await Promise.all([
      ask("POST", `${ON_EDGE_7}/project`, { body: JSON.stringify(SPEC) }),
      ask("DELETE", `${ON_EDGE_7}/project?project=web`),
      ask("POST", `${ON_EDGE_7}/deploy`, { body: '{"project":"web"}' }),
      ask("GET", `${ON_EDGE_7}/project-log?project=web&log=app&lines=5`),
    ]);

    expect(replies.map(saidIn)).toEqual([
      refused(502, "edge-7 did not take the project."),
      refused(502, "edge-7 did not remove the project."),
      refused(502, "edge-7 did not start the deploy."),
      refused(502, "edge-7 gave no log for that project."),
    ]);
  });

  test("a machine that goes away before it answers may have done it, and the reply says so", async () => {
    const { ask } = hubOver({ says: () => null });

    const deploy = await ask("POST", `${ON_EDGE_7}/deploy`, {
      body: '{"project":"web"}',
    });

    const remove = await ask("DELETE", `${ON_EDGE_7}/project?project=web`);

    expect([deploy.status, remove.status]).toEqual([502, 502]);
    expect(String(deploy.body)).toContain("it may have started the deploy");
    expect(String(remove.body)).toContain("it may have removed the project");
  });

  test("nobody signed out reaches a machine, and another method gets 405 with the ones it takes", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const out = await Promise.all([
      ask("POST", `${ON_EDGE_7}/project`, {
        body: JSON.stringify(SPEC),
        caller: SIGNED_OUT,
      }),
      ask("DELETE", `${ON_EDGE_7}/project?project=web`, { caller: SIGNED_OUT }),
      ask("GET", "/api/projects", { caller: SIGNED_OUT }),
    ]);

    const wrong = await Promise.all([
      ask("GET", `${ON_EDGE_7}/project`),
      ask("GET", `${ON_EDGE_7}/deploy`),
      ask("POST", `${ON_EDGE_7}/project-log`),
      ask("POST", "/api/projects"),
    ]);

    expect(out.map(({ status }) => status)).toEqual([401, 401, 401]);
    expect(wrong.map(({ status, headers }) => [status, headers.allow])).toEqual(
      [
        [405, "POST, DELETE"],
        [405, "POST"],
        [405, "GET"],
        [405, "GET"],
      ]
    );
    expect(asked).toEqual([]);
  });

  test("GET /api/projects is an empty list where no machine holds one", async () => {
    const { body, status } = await hubOver().ask("GET", "/api/projects");

    expect(status).toBe(200);
    expect(String(body)).toContain('"generatedAt":"20');
    expect(readJson(Listed, String(body)).projects).toEqual([]);
  });
});

describe("GET /api/projects on the hub on Cloudflare", () => {
  test("lists every machine's projects by name and then machine, with whether each is online and what its machine cannot read", async () => {
    const api = {
      ...PROJECT,
      name: "api",
      unreadLines: { first: [{ line: 3, why: 'has no "="' }], more: 2 },
    };

    const { ask } = workerOver({
      projects: { "edge-7": [PROJECT, api], "edge-5": [PROJECT] },
    });

    const { body } = await ask("GET", "/api/projects");

    expect(readJson(Listed, String(body)).projects).toEqual([
      { ...api, machine: "edge-7", online: true },
      { ...PROJECT, machine: "edge-5", online: false },
      { ...PROJECT, machine: "edge-7", online: true },
    ]);
  });
});
