import { describe, expect, setSystemTime, test } from "bun:test";

import { Option, Result } from "effect";

import { SPOKE_ACTIONS, TUNNELS } from "../src/hub/act.ts";
import { enroll, take } from "../src/hub/enroll.ts";
import {
  CALLBACK_PATH,
  gateOf,
  githubSignInOf,
  SIGN_IN_PATH,
} from "../src/hub/github.ts";
import type { Gate, GitHubSettings } from "../src/hub/github.ts";
import { assetsIn } from "../src/hub/hub.ts";
import type { Received } from "../src/hub/login.ts";
import { LISTED_TOOLS } from "../src/hub/mcp-tools.ts";
import { MCP_PATH, readTokenOf } from "../src/hub/mcp.ts";
import {
  CLIENT_SECRET,
  githubSettings,
  OWNER_ID,
  walkSignIn,
} from "./support/github.ts";
import { HUB_PATHS } from "./support/hub-paths.ts";
import {
  KNOWN_MACHINE,
  machineHub,
  received,
  workerHub,
} from "./support/hubs.ts";
import type { Hub } from "./support/hubs.ts";
import { memoryKv } from "./support/kv.ts";

const ORIGIN = "https://hub.example.com";
const READ_TOKEN = "made-up-read-token-0123456789-abcdef";
const WITH_READ_TOKEN = { authorization: `Bearer ${READ_TOKEN}` };
const OTHER_ID = 17;
const DAY_MS = 24 * 60 * 60 * 1000;

const METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;

const SETTINGS = githubSettings(ORIGIN, [OTHER_ID, OWNER_ID]);

const gateWith = (settings: GitHubSettings) =>
  gateOf(Result.getSuccess(githubSignInOf(settings)));

const GATE = gateWith(SETTINGS);

const signedInAt = async (gate: Gate, id: number) => {
  const { cookie } = await walkSignIn(
    async (method, url, headers, body) => {
      const answer = await gate(received(method, url, headers, body));

      if (!(answer instanceof Response)) {
        throw new TypeError(`the hub routed ${method} ${url}`);
      }

      return answer;
    },
    ORIGIN,
    id
  );

  return cookie;
};

const readToken = Option.flatten(Result.getSuccess(readTokenOf(READ_TOKEN)));

const hubs = () => {
  const kv = memoryKv();
  const asked: string[] = [];

  take(kv, enroll(kv, KNOWN_MACHINE, Date.now()).code, Date.now());
  const before = JSON.stringify(kv.list(""));

  return {
    asked,
    kept: () => JSON.stringify(kv.list("")) === before,
    forms: {
      "devbox hub": machineHub(readToken, asked, assetsIn(import.meta.dir)),
      "the hub on Cloudflare": workerHub(kv, readToken, asked),
    },
  };
};

type Form = keyof ReturnType<typeof hubs>["forms"];

const FORMS: readonly Form[] = ["devbox hub", "the hub on Cloudflare"];

const answerOf = async (gate: Gate, hub: Hub, request: Received) => {
  const gated = await gate(request);

  if (gated instanceof Response) {
    return { status: gated.status, said: await gated.text() };
  }

  const { reply } = await hub(gated);

  return { status: reply.status, said: String(reply.body) };
};

const everyRequest = HUB_PATHS.flatMap((path) =>
  METHODS.map((method) => ({ method, path }))
);

const OPEN_ON_BOTH = [
  SIGN_IN_PATH,
  CALLBACK_PATH,
  "/api/login",
  "/api/logout",
  MCP_PATH,
];

const OPEN: Readonly<Record<Form, readonly string[]>> = {
  "devbox hub": OPEN_ON_BOTH,
  "the hub on Cloudflare": [...OPEN_ON_BOTH, "/api/enroll/take", "/api/spoke"],
};

const OPENED_BY_NO_SESSION = [
  "/api",
  "/api/",
  "/api/auth",
  "/api/auth/",
  "/api/auth/sign-out",
  MCP_PATH,
];

const SHUT_TO_A_SESSION: Readonly<Record<Form, readonly string[]>> = {
  "devbox hub": [
    ...OPENED_BY_NO_SESSION,
    "/api/enroll",
    "/api/enroll/take",
    "/api/spoke",
    `/api/machines/${KNOWN_MACHINE}`,
  ],
  "the hub on Cloudflare": OPENED_BY_NO_SESSION,
};

interface Credential {
  readonly gate: Gate;
  readonly headers: Received["headers"];
  readonly laterMs?: number;
}

const toolCall = (name: string, args: Readonly<Record<string, string>>) =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });

const flipped = (cookie: string) =>
  cookie.replaceAll(/(?<==)./gu, (first) => (first === "A" ? "B" : "A"));

const cookie = await signedInAt(GATE, OTHER_ID);

const SESSION: Credential = { gate: GATE, headers: { cookie } };

const BAD = {
  "no credential": { gate: GATE, headers: {} },
  "a session past its 7 days": {
    gate: GATE,
    headers: { cookie },
    laterMs: 7 * DAY_MS + 60_000,
  },
  "the session of an account taken off the list": {
    gate: gateWith(githubSettings(ORIGIN, [OWNER_ID])),
    headers: { cookie },
  },
  "a session made with another client secret": {
    gate: gateWith({
      ...SETTINGS,
      GITHUB_CLIENT_SECRET: "another-made-up-client-secret-0123",
    }),
    headers: { cookie },
  },
  "a session somebody changed": {
    gate: GATE,
    headers: { cookie: flipped(cookie) },
  },
  "a session on a hub with no GitHub sign-in": {
    gate: gateWith({}),
    headers: { cookie },
  },
  "the read token": {
    gate: GATE,
    headers: WITH_READ_TOKEN,
  },
  "the client secret": {
    gate: GATE,
    headers: { authorization: `Bearer ${CLIENT_SECRET}` },
  },
} satisfies Readonly<Record<string, Credential>>;

const answersTo = async (
  hub: Hub,
  { gate, headers, laterMs = 0 }: Credential
) => {
  setSystemTime(new Date(Date.now() + laterMs));

  try {
    return await Promise.all(
      everyRequest.map(async ({ method, path }) => ({
        method,
        path,
        ...(await answerOf(gate, hub, received(method, path, headers))),
      }))
    );
  } finally {
    setSystemTime();
  }
};

for (const form of FORMS) {
  describe(`every route of ${form}`, () => {
    for (const [name, bad] of Object.entries(BAD)) {
      test(`refuses ${name} wherever a login is needed, and shows and does nothing`, async () => {
        const { asked, forms, kept } = hubs();
        const answers = await answersTo(forms[form], bad);

        const wrong = answers.filter(
          ({ path, status }) =>
            !OPEN[form].includes(path) &&
            status !== (path.startsWith("/api/auth/") ? 404 : 401)
        );

        expect(wrong).toEqual([]);
        expect(
          answers.filter(({ said }) => said.includes(KNOWN_MACHINE))
        ).toEqual([]);
        expect(asked).toEqual([]);
        expect(kept()).toBe(true);
      });
    }

    test("answers a session, so a refusal above is about who asks", async () => {
      const { forms } = hubs();
      const answers = await answersTo(forms[form], SESSION);

      const reached = new Set(
        answers.flatMap(({ path, status }) =>
          status === 401 || status === 404 ? [] : [path]
        )
      );

      expect(HUB_PATHS.filter((path) => !reached.has(path)).toSorted()).toEqual(
        SHUT_TO_A_SESSION[form].toSorted()
      );
    });

    test("takes only the read token at /mcp, and a session there is nobody", async () => {
      const { forms } = hubs();
      const list = toolCall("list_machines", {});

      const saidTo = async (headers: Received["headers"]) =>
        await answerOf(
          GATE,
          forms[form],
          received("POST", MCP_PATH, headers, list)
        );

      expect(await saidTo({ cookie })).toMatchObject({ status: 401 });
      const read = await saidTo(WITH_READ_TOKEN);

      expect(read.status).toBe(200);
      expect(read.said).toContain(KNOWN_MACHINE);
    });

    test("lets nothing but a journal read reach a machine through /mcp", async () => {
      const { asked, forms, kept } = hubs();

      const names = [
        ...LISTED_TOOLS.map((tool) => tool.name),
        ...Object.keys(SPOKE_ACTIONS),
        ...TUNNELS,
      ];

      await Promise.all(
        names.map(
          async (name) =>
            await answerOf(
              GATE,
              forms[form],
              received(
                "POST",
                MCP_PATH,
                WITH_READ_TOKEN,
                toolCall(name, {
                  machine: KNOWN_MACHINE,
                  unit: "nginx.service",
                })
              )
            )
        )
      );

      expect(asked).toEqual(["journal"]);
      expect(kept()).toBe(true);
    });
  });
}
