import { describe, expect, setSystemTime, test } from "bun:test";

import { ASK_PATH } from "../src/hub/access-ask.ts";
import { SPOKE_ACTIONS, TUNNELS } from "../src/hub/act.ts";
import { TAKE_DOTFILES_PATH } from "../src/hub/dotfiles-ask.ts";
import { enroll, take } from "../src/hub/enroll.ts";
import { CALLBACK_PATH, gateOf, SIGN_IN_PATH } from "../src/hub/github.ts";
import type { Gate } from "../src/hub/github.ts";
import { assetsIn } from "../src/hub/hub.ts";
import { LOOK_INVITE_PATH, TAKE_INVITE_PATH } from "../src/hub/invite-ask.ts";
import type { Received } from "../src/hub/login.ts";
import { LISTED_TOOLS } from "../src/hub/mcp-tools.ts";
import { MCP_PATH } from "../src/hub/mcp.ts";
import { membersIn } from "../src/hub/people.ts";
import {
  CLIENT_SECRET,
  gateWith,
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
import { databaseOver, memorySql } from "./support/record.ts";
import { BOTH_TOKENS, DEPLOY_TOKEN, READ_TOKEN } from "./support/tokens.ts";

const ORIGIN = "https://hub.example.com";
const WITH_READ_TOKEN = { authorization: `Bearer ${READ_TOKEN}` };
const WITH_DEPLOY_TOKEN = { authorization: `Bearer ${DEPLOY_TOKEN}` };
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

const hubs = () => {
  const kv = memoryKv();
  const asked: string[] = [];

  take(kv, enroll(kv, KNOWN_MACHINE, Date.now()).code, Date.now());
  const before = JSON.stringify(kv.list(""));

  return {
    asked,
    kept: () => JSON.stringify(kv.list("")) === before,
    forms: {
      "devbox hub": machineHub(BOTH_TOKENS, asked, assetsIn(import.meta.dir)),
      "the hub on Cloudflare": workerHub(kv, BOTH_TOKENS, asked),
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
  LOOK_INVITE_PATH,
  TAKE_DOTFILES_PATH,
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

const guestGate = async () => {
  const { people, signIn } = membersIn(
    databaseOver(memorySql()),
    githubSettings(ORIGIN, [OWNER_ID])
  );

  people.invites.make(
    {
      account: null,
      invited: "friend@example.com",
      maker: String(OWNER_ID),
      role: "owner",
    },
    Date.now()
  );

  const gate = gateOf(signIn, people);

  return {
    gate,
    headers: { cookie: await signedInAt(gate, OTHER_ID) },
  } satisfies Credential;
};

const GUEST = await guestGate();

const REMOVED: Credential = {
  gate: gateWith(githubSettings(ORIGIN, [OWNER_ID])),
  headers: { cookie },
};

const GUESTS: ReadonlySet<Credential> = new Set([GUEST, REMOVED]);

const SESSION: Credential = { gate: GATE, headers: { cookie } };

const BAD = {
  "no credential": { gate: GATE, headers: {} },
  "a session past its 7 days": {
    gate: GATE,
    headers: { cookie },
    laterMs: 7 * DAY_MS + 60_000,
  },
  "the session of an account the hub no longer knows": REMOVED,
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
  "the session of a guest, whom the hub gives no role": GUEST,
  "a session on a hub with no GitHub sign-in": {
    gate: gateWith({}),
    headers: { cookie },
  },
  "the token of an agent that reads": {
    gate: GATE,
    headers: WITH_READ_TOKEN,
  },
  "the token of an agent that deploys": {
    gate: GATE,
    headers: WITH_DEPLOY_TOKEN,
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

        const open: ReadonlySet<string> = new Set([
          ...OPEN[form],
          ...(GUESTS.has(bad) ? [ASK_PATH, TAKE_INVITE_PATH] : []),
        ]);

        const wrong = answers.filter(
          ({ path, status }) =>
            !open.has(path) &&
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

    test("lets a guest say who they are, take an invite, ask to join and sign out", async () => {
      const { forms } = hubs();

      const asks = [
        ["GET", "/api/login", ""],
        ["POST", TAKE_INVITE_PATH, '{"token":"made-up"}'],
        ["POST", ASK_PATH, '{"note":""}'],
        ["POST", "/api/logout", ""],
      ] as const;

      const answers = await Promise.all(
        asks.map(
          async ([method, path, body]) =>
            await answerOf(
              GUEST.gate,
              forms[form],
              received(method, path, { ...GUEST.headers, origin: ORIGIN }, body)
            )
        )
      );

      expect(answers.map(({ status }) => status)).toEqual([200, 404, 403, 200]);
      expect(answers[0]?.said).toContain('"guest":{');
      expect(answers[1]?.said).toContain("This invite cannot be used.");
    });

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

    test("takes only its two tokens at /mcp, and a session there is nobody", async () => {
      const { forms } = hubs();
      const list = toolCall("list_machines", {});

      const saidTo = async (headers: Received["headers"]) =>
        await answerOf(
          GATE,
          forms[form],
          received("POST", MCP_PATH, headers, list)
        );

      expect(await saidTo({ cookie })).toMatchObject({ status: 401 });

      const answers = await Promise.all(
        [WITH_READ_TOKEN, WITH_DEPLOY_TOKEN].map(saidTo)
      );

      for (const { said, status } of answers) {
        expect(status).toBe(200);
        expect(said).toContain(KNOWN_MACHINE);
      }
    });

    test.each([
      ["read", WITH_READ_TOKEN, ["journal", "project-log"]],
      ["deploy", WITH_DEPLOY_TOKEN, ["deploy", "journal", "project-log"]],
    ] as const)(
      "lets the %s token ask a machine for nothing through /mcp but what it is for",
      async (_, headers, may) => {
        const { asked, forms, kept } = hubs();

        const names = [
          ...LISTED_TOOLS.deploy.map((tool) => tool.name),
          ...Object.keys(SPOKE_ACTIONS),
          ...TUNNELS,
        ];

        const takes: readonly Readonly<Record<string, string>>[] = [
          { machine: KNOWN_MACHINE },
          { machine: KNOWN_MACHINE, unit: "nginx.service" },
          { machine: KNOWN_MACHINE, project: "web" },
          { machine: KNOWN_MACHINE, project: "web", log: "deploy" },
        ];

        await Promise.all(
          names.flatMap((name) =>
            takes.map(
              async (args) =>
                await answerOf(
                  GATE,
                  forms[form],
                  received("POST", MCP_PATH, headers, toolCall(name, args))
                )
            )
          )
        );

        expect([...new Set(asked)].toSorted()).toEqual([...may]);
        expect(kept()).toBe(true);
      }
    );
  });
}
