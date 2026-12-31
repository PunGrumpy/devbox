import { Http } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import type { Project, ProjectSpec } from "@devbox/machine/project.ts";
import { handOut, newChallenges } from "@devbox/machine/signed.ts";
import type { Chosen, DotfilesHere } from "@devbox/machine/vitals.ts";
import { Down } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Result, Schema, Semaphore } from "effect";
import { constUndefined, constVoid } from "effect/Function";

import type { AgentTokens } from "../../src/hub/agent-tokens.ts";
import { answerRequest } from "../../src/hub/api.ts";
import { answer } from "../../src/hub/ask.ts";
import type { Dotfiles } from "../../src/hub/dotfiles-store.ts";
import { enroll, take } from "../../src/hub/enroll.ts";
import type { Kv } from "../../src/hub/enroll.ts";
import { githubSignInOf } from "../../src/hub/github.ts";
import { route } from "../../src/hub/hub.ts";
import type { Caller, Reply } from "../../src/hub/login.ts";
import { emptyMonth } from "../../src/hub/month.ts";
import type { NoticePlaces } from "../../src/hub/notice-places.ts";
import type { People } from "../../src/hub/people.ts";
import { askerOf } from "../../src/hub/record.ts";
import type { RecordBook } from "../../src/hub/record.ts";
import { Calls } from "../../src/hub/relay.ts";
import type { Line } from "../../src/hub/relay.ts";
import { keepHost, tick } from "../../src/hub/sample.ts";
import { newGiver } from "../../src/hub/setup-give.ts";
import { overSocket, toSpoke } from "../../src/hub/setup-send.ts";
import { HubStore } from "../../src/hub/store.ts";
import { SIGNED_IN } from "./callers.ts";
import { noDotfiles } from "./dotfiles-store.ts";
import { githubSettings } from "./github.ts";
import {
  KNOWN_MACHINE,
  received,
  reporting,
  SIGNER,
  snapshotAt,
} from "./hubs.ts";
import { readJson } from "./json.ts";
import { memoryKv } from "./kv.ts";
import { nobody } from "./people.ts";
import { noNoticePlaces } from "./places.ts";
import { emptyRecord } from "./record.ts";
import { NOTHING_SET } from "./settings.ts";
import { NO_TOKENS } from "./tokens.ts";

/** A project as a person sets it up. */
export const SPEC = {
  name: "web",
  source: {
    kind: "repo",
    url: "https://git.example.com/example/web",
    branch: "main",
    follow: true,
  },
  port: 3000,
  health: "/healthz",
  domains: ["app.example.com"],
  https: true,
  data: ["/app/data"],
} satisfies ProjectSpec;

/** That project as its machine reports it, with release 4 live, 3 kept and 5 failed. */
export const PROJECT = {
  name: "web",
  source: SPEC.source,
  port: 3000,
  health: "/healthz",
  domains: [{ name: "app.example.com", certificate: "valid" }],
  spec: SPEC,
  deployment: { live: "4", kept: "3", next: null },
  running: true,
  secrets: ["DATABASE_URL"],
  sealTo: "made-up-key",
  deployKey: null,
  data: [{ path: "/app/data", volume: "devbox-web-data-1a2b3c4d" }],
  watch: {
    up: true,
    since: "2026-12-19T09:01:00.000Z",
    why: null,
    days: [{ day: "2026-12-20", checks: 1440, failed: 2 }],
  },
  backup: {
    running: false,
    last: { last: "ok", at: "2026-12-20T03:30:00.000Z" },
  },
  releases: [
    {
      id: "5",
      of: "4f2a9c1",
      askedAt: "2026-12-20T09:00:00.000Z",
      askedBy: "agent Codex",
      back: null,
      endedAt: "2026-12-20T09:01:00.000Z",
      outcome: "failed",
      step: "build",
      why: "the build ended with 1",
    },
    {
      id: "4",
      of: "1d0b7e3",
      askedAt: "2026-12-19T09:00:00.000Z",
      askedBy: "user-4242",
      back: null,
      endedAt: "2026-12-19T09:01:00.000Z",
      outcome: "deployed",
      step: null,
      why: null,
    },
  ],
} satisfies Project;

const Asked = Schema.Struct({
  do: Schema.String,
  project: Schema.optionalKey(Schema.String),
  spec: Schema.optionalKey(Schema.String),
  release: Schema.optionalKey(Schema.String),
  log: Schema.optionalKey(Schema.String),
  lines: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  sealed: Schema.optionalKey(Schema.String),
  by: Schema.optionalKey(Schema.String),
  act: Schema.optionalKey(Schema.String),
  database: Schema.optionalKey(Schema.String),
  engine: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.String),
  replace: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(Schema.String),
  dump: Schema.optionalKey(Schema.String),
  without: Schema.optionalKey(Schema.String),
  settings: Schema.optionalKey(Schema.String),
  snapshot: Schema.optionalKey(Schema.String),
  agents: Schema.optionalKey(Schema.String),
  apps: Schema.optionalKey(Schema.String),
  tools: Schema.optionalKey(Schema.String),
  skills: Schema.optionalKey(Schema.String),
  accounts: Schema.optionalKey(Schema.String),
  restart: Schema.optionalKey(Schema.String),
  token: Schema.optionalKey(Schema.String),
  list: Schema.optionalKey(Schema.String),
});

const SignedBody = Schema.Struct({
  ...Asked.fields,
  at: Schema.String,
  nonce: Schema.String,
});

/** What a signed request asked for, without when it was signed and the nonce it answers. */
export type Asked = typeof Asked.Type;

/** What a machine says to a signed request: an answer, or nothing at all when its socket drops. */
export type Says = (asked: Asked) => Answer | null;

/** An answer whose body is `body` as JSON. */
export const saying = (status: number, body: Schema.Json) => () =>
  ({ status, body: JSON.stringify(body) }) satisfies Answer;

interface Asking {
  readonly body?: string;
  readonly caller?: Caller;
  readonly headers?: Readonly<Record<string, string>>;
}

interface Playing {
  readonly kv?: Kv;
  readonly says?: Says;
  readonly tokens?: AgentTokens;
  readonly projects?: Readonly<Record<string, readonly Project[]>>;
  readonly record?: RecordBook;
  /** Answers what the hub asks of GitHub's API. */
  readonly request?: Http["Service"]["request"];
  readonly noticePlaces?: NoticePlaces;
  readonly dotfiles?: Dotfiles;
  readonly people?: People;
  /** Machines the hub lists beside the known one, which are off. */
  readonly others?: readonly string[];
  /** What the known machine says of its dotfiles. */
  readonly has?: DotfilesHere | null;
  /** What the machine says it has chosen, or null where it says nothing. */
  readonly chosen?: Chosen | null;
  /** Takes what the hub posts anywhere but to a machine. */
  readonly post?: Http["Service"]["post"];
}

const SIGN_IN = Result.getSuccess(
  githubSignInOf({
    ...githubSettings("https://hub.example.com"),
    HUB_GITHUB_API_URL: "",
    HUB_GITHUB_URL: "",
  })
);

/** What a devboxd says of its machine that has nothing. */
export const INVENTORY = {
  root: true,
  disks: [],
  swap: null,
  processes: [],
  services: [],
  ports: [],
  updates: null,
};

const hearing = (says: Says, asked: Asked[]) => (body: string) => {
  const { at: _at, nonce: _nonce, ...request } = readJson(SignedBody, body);
  asked.push(request);

  return says(request);
};

/** Asks a hub for `method url`, signed in unless `caller` says otherwise. */
export type AskHub = (
  method: string,
  url: string,
  asking?: Asking
) => Promise<Reply>;

const requestOf = (
  method: string,
  url: string,
  { body = "", caller = SIGNED_IN, headers }: Asking = {}
) => ({ ...received(method, url, headers, body), caller });

/**
 * The hub on Cloudflare with a devboxd that answers each signed request with `says`. What each
 * request asked for goes in `asked`. `projects` are what each machine's inventory holds, and a
 * machine there other than the known one reported once and is offline since.
 */
export const workerOver = ({
  kv = memoryKv(),
  dotfiles = noDotfiles(),
  chosen = null,
  has,
  noticePlaces = noNoticePlaces(),
  others = [],
  post = NO_HTTP.post,
  projects = {},
  people = nobody(),
  record = emptyRecord(),
  request = NO_HTTP.request,
  says = saying(500, {}),
  tokens = NO_TOKENS,
}: Playing = {}) => {
  const asked: Asked[] = [];
  const hear = hearing(says, asked);
  const calls = new Calls();
  const challenges = newChallenges();
  const now = Date.now();

  const names = [
    ...new Set([KNOWN_MACHINE, ...others, ...Object.keys(projects)]),
  ];

  for (const name of names) {
    take(kv, enroll(kv, name, now).code, now);
  }

  tick(
    kv,
    names.map((name) => reporting(now, name)),
    now
  );

  for (const [name, held] of Object.entries(projects)) {
    keepHost(kv, name, { ...INVENTORY, projects: held }, now);
  }

  const line: Line = {
    send: (text) => {
      const down = Schema.decodeUnknownSync(Down)(text);

      if (down.ask === "challenge") {
        calls.answer(line, {
          id: down.id,
          nonce: handOut(challenges, Date.now()),
        } satisfies Up);

        return;
      }

      const said = hear(down.body);

      if (said === null) {
        calls.drop(line);
      } else {
        calls.answer(line, { id: down.id, ...said } satisfies Up);
      }
    },
  };

  const linesOf = (name: string) => (name === KNOWN_MACHINE ? [line] : []);

  const give = newGiver({
    people,
    record,
    atomically: (write) => write(),
    now: Date.now,
    setups: dotfiles.setups,
    skillLists: kv,
    send: overSocket(() => calls, linesOf, SIGNER, Date.now),
  });

  const ask: AskHub = async (method, url, asking) => {
    const answered = await Effect.runPromise(
      answerRequest(requestOf(method, url, asking), {
        kv,
        calls,
        tokens,
        people,
        record,
        noticePlaces,
        dotfiles,
        give,
        linesOf,
        github: SIGN_IN,
        settings: NOTHING_SET,
        signer: SIGNER,
        sealer: Option.none(),
        attachments: () => [reporting(Date.now(), KNOWN_MACHINE, has, chosen)],
        listSkills: () => Effect.void,
        close: constVoid,
        atomically: (write) => write(),
        tunnels: Semaphore.makeUnsafe(1),
        now: Date.now,
      }).pipe(
        Effect.provide(Layer.succeed(Http, { ...NO_HTTP, post, request }))
      )
    );

    if ("accept" in answered) {
      throw new Error("the hub opened a socket");
    }

    return answered;
  };

  return { ask, asked };
};

const NO_HTTP = {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("a hub dials nothing for a request"),
} satisfies Http["Service"];

const noStore = Layer.succeed(HubStore, {
  get: () => Effect.succeed(Option.none()),
  put: () => Effect.die("a project's request saves nothing on the hub"),
  remove: () => Effect.die("a project's request saves nothing on the hub"),
});

/** `devbox hub` with a machine that answers each signed request over HTTP with `says`. */
export const machineOver = ({
  kv = memoryKv(),
  dotfiles = noDotfiles(),
  chosen = null,
  has,
  noticePlaces = noNoticePlaces(),
  others = [],
  people = nobody(),
  post = NO_HTTP.post,
  record = emptyRecord(),
  request = NO_HTTP.request,
  says = saying(500, {}),
  tokens = NO_TOKENS,
}: Playing = {}) => {
  const asked: Asked[] = [];
  const hear = hearing(says, asked);
  const challenges = newChallenges();

  const http = {
    ...NO_HTTP,
    request,
    fetchText: () =>
      Effect.sync(() =>
        Option.some({
          body: JSON.stringify({ nonce: handOut(challenges, Date.now()) }),
          ms: 1,
        })
      ),
    post: (url, message, timeoutMs) =>
      url.endsWith("/api/do")
        ? Effect.sync(() => Option.fromNullishOr(hear(message.body)))
        : post(url, message, timeoutMs),
  } satisfies Http["Service"];

  const give = newGiver({
    people,
    record,
    atomically: (write) => write(),
    now: Date.now,
    setups: dotfiles.setups,
    skillLists: kv,
    send: toSpoke(SIGNER, 3782),
  });

  const ask: AskHub = async (method, url, asking) => {
    const now = Date.now();

    const routed = route(
      requestOf(method, url, asking),
      {
        now,
        snapshot: snapshotAt(now, chosen),
        month: emptyMonth(now),
        skillLists: kv,
        settings: NOTHING_SET,
      },
      constUndefined
    );

    return "status" in routed
      ? routed
      : await Effect.runPromise(
          answer(routed, {
            people,
            record,
            noticePlaces,
            dotfiles,
            give,
            agentTokens: tokens,
            github: SIGN_IN,
            secrets: SIGNER,
            skillLists: kv,
            listSkills: () => Effect.void,
            spokePort: 3782,
            t3Port: 3773,
            tunnels: Semaphore.makeUnsafe(1),
            by: askerOf(asking?.caller ?? SIGNED_IN),
            atomically: (write) => write(),
            machines: snapshotAt(now, chosen).machines.flatMap((machine) => [
              { ...machine, dotfiles: has },
              ...others.map((name) => ({
                ...machine,
                name,
                chosen: null,
                spoke: null,
                state: "offline" as const,
              })),
            ]),
          }).pipe(
            Effect.provide(Layer.merge(Layer.succeed(Http, http), noStore))
          )
        );
  };

  return { ask, asked };
};
