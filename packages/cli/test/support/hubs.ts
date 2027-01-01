import { Http } from "@devbox/machine/http.ts";
import type { Project } from "@devbox/machine/project.ts";
import {
  fingerprint,
  handOut,
  newChallenges,
  publicKeyOf,
} from "@devbox/machine/signed.ts";
import type { Chosen, DotfilesHere } from "@devbox/machine/vitals.ts";
import { Down } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";

import type { AgentTokens } from "../../src/hub/agent-tokens.ts";
import { answerRequest } from "../../src/hub/api.ts";
import { answer } from "../../src/hub/ask.ts";
import type { AskContext } from "../../src/hub/ask.ts";
import type { Kv } from "../../src/hub/enroll.ts";
import { route } from "../../src/hub/hub.ts";
import type { Asset, HubMachine, HubSnapshot } from "../../src/hub/hub.ts";
import type { HubRequest, Received, Reply } from "../../src/hub/login.ts";
import { reachesOf } from "../../src/hub/mcp-tools.ts";
import { answerMcp, isMcp } from "../../src/hub/mcp.ts";
import { emptyMonth } from "../../src/hub/month.ts";
import { askerOf } from "../../src/hub/record.ts";
import type { AskingAgent } from "../../src/hub/record.ts";
import { Calls, signerOf } from "../../src/hub/relay.ts";
import type { Line } from "../../src/hub/relay.ts";
import type { Attachment } from "../../src/hub/sample.ts";
import { HubStore } from "../../src/hub/store.ts";
import { keyFrom } from "../search/keys.ts";
import { noDotfiles } from "./dotfiles-store.ts";
import { NO_GIVER } from "./giving.ts";
import { readJson } from "./json.ts";
import { memoryKv } from "./kv.ts";
import { nobody } from "./people.ts";
import { noNoticePlaces } from "./places.ts";
import { emptyRecord } from "./record.ts";
import { NOTHING_SET } from "./settings.ts";

/** The one machine these hubs know, which trusts them. */
export const KNOWN_MACHINE = "edge-7";

/** The key of these hubs. */
export const SIGNER = Option.getOrThrow(
  signerOf(keyFrom(7).export({ format: "pem", type: "pkcs8" }))
);

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: 23.5,
  network: null,
};

const TAILNET = {
  ip: "100.64.0.21",
  dns: "edge-7.tail1234.ts.net",
  os: "linux",
  online: true,
  lastSeen: null,
};

/** What a machine says that has chosen nothing and whose devbox takes any tool. */
export const TAKES_ANY = {
  agents: [],
  apps: [],
  tools: [],
  skills: [],
  skillRefs: [],
  anyTool: true,
} satisfies Chosen;

/** A machine named `name` that reported at `receivedAt` and trusts these hubs. */
export const reporting = (
  receivedAt: number,
  name = KNOWN_MACHINE,
  dotfiles?: DotfilesHere | null,
  chosen?: Chosen | null
) =>
  ({
    name,
    latest: {
      receivedAt,
      report: {
        name,
        dotfiles,
        chosen: chosen ?? undefined,
        trusts: [fingerprint(publicKeyOf(keyFrom(7)))],
        kind: "vm",
        vitals: VITALS,
        t3: null,
        platform: "linux",
        links: [],
        tailnet: name === KNOWN_MACHINE ? { self: TAILNET, peers: [] } : null,
      },
    },
  }) satisfies Attachment;

const MACHINE = {
  name: KNOWN_MACHINE,
  here: false,
  kind: "vm",
  state: "online",
  tailscale: TAILNET,
  latencyMs: null,
  t3: null,
  vitals: VITALS,
  spoke: "trusted",
  rex: null,
  apps: [],
  chosen: null,
  installed: null,
  settingUp: false,
  backup: null,
  units: null,
  devbox: null,
  runs: null,
  lastHeard: null,
  tunnel: null,
} satisfies HubMachine;

/** What `devbox hub` knows at `now`: the one machine. */
export const snapshotAt = (now: number, chosen: Chosen | null = null) =>
  ({
    generatedAt: new Date(now).toISOString(),
    tailscale: true,
    machines: [{ ...MACHINE, chosen }],
    history: {
      sampleSeconds: 60,
      startedAt: new Date(now).toISOString(),
      states: {},
      latency: {},
      vitals: {},
    },
    latest: { t3: null, t3os: null },
    looping: {},
    backupTroubles: {},
    projectTroubles: {},
    outages: [],
    watched: {},
    key: SIGNER.key,
    cloudflare: null,
    tunnels: [],
  }) satisfies HubSnapshot;

const NO_HTTP = {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("a hub dials nothing for a request"),
} satisfies Http["Service"];

const noHttp = Layer.succeed(Http, NO_HTTP);

const Does = Schema.Struct({ do: Schema.String });

const PROJECT = {
  name: "web",
  source: { kind: "image", image: "ghcr.io/example/web:1.4" },
  port: 3000,
  health: "/healthz",
  domains: [{ name: "app.example.com", certificate: "valid" }],
  spec: {
    name: "web",
    source: { kind: "image", image: "ghcr.io/example/web:1.4" },
    port: 3000,
    health: "/healthz",
    domains: ["app.example.com"],
    https: true,
    data: [],
  },
  deployment: { live: "2", kept: "1", next: null },
  running: true,
  secrets: [],
  sealTo: "made-up-key",
  deployKey: null,
  data: [],
  watch: null,
  backup: null,
  releases: [],
} satisfies Project;

const said = (action: string) =>
  action === "project-log"
    ? JSON.stringify({
        project: PROJECT,
        release: "2",
        log: "deploy",
        lines: [],
        cut: false,
      })
    : "{}";

/** What a hub made of a request once the gate let it on. */
export interface Answered {
  readonly reply: Reply;
  /** The machine whose socket the hub took, if it took one. */
  readonly accepted: string | null;
}

/** Takes the name of each action a hub signs for the machine, before the machine answers it. */
export type Heard = Pick<string[], "push">;

/** Answers a request the gate said the caller of. */
export type Hub = (request: HubRequest) => Promise<Answered>;

/** The hub on Cloudflare over `kv`. Each action it signs for the machine goes in `asked`. */
export const workerHub = (
  kv: Kv,
  tokens: AgentTokens,
  asked: Heard,
  people = nobody()
) => {
  const calls = new Calls();
  const record = emptyRecord();
  const challenges = newChallenges();

  const upFor = (down: Down) => {
    if (down.ask === "challenge") {
      return {
        id: down.id,
        nonce: handOut(challenges, Date.now()),
      } satisfies Up;
    }

    const action = readJson(Does, down.body).do;
    asked.push(action);

    return { id: down.id, status: 200, body: said(action) } satisfies Up;
  };

  const line: Line = {
    send: (text) => {
      calls.answer(line, upFor(Schema.decodeUnknownSync(Down)(text)));
    },
  };

  return (async (request) => {
    const answered = await Effect.runPromise(
      answerRequest(request, {
        kv,
        calls,
        people,
        tokens,
        record,
        github: Option.none(),
        noticePlaces: noNoticePlaces(),
        dotfiles: noDotfiles(),
        give: NO_GIVER,
        settings: NOTHING_SET,
        signer: SIGNER,
        sealer: Option.none(),
        attachments: () => [reporting(Date.now())],
        listSkills: () => Effect.void,
        linesOf: (name) => (name === KNOWN_MACHINE ? [line] : []),
        close: () => {
          asked.push("close");
        },
        atomically: (write) => write(),
        tunnels: Semaphore.makeUnsafe(1),
        now: Date.now,
      }).pipe(Effect.provide(noHttp))
    );

    return "accept" in answered
      ? {
          accepted: answered.accept,
          reply: { status: 101, headers: {}, body: "" },
        }
      : { accepted: null, reply: answered };
  }) satisfies Hub;
};

const noStore = Layer.succeed(HubStore, {
  get: () => Effect.succeed(Option.none()),
  put: () => Effect.void,
  remove: () => Effect.succeed(true),
});

const overHttp = (asked: Heard) => {
  const challenges = newChallenges();

  return Layer.succeed(Http, {
    ...NO_HTTP,
    fetchText: () =>
      Effect.sync(() =>
        Option.some({
          body: JSON.stringify({ nonce: handOut(challenges, Date.now()) }),
          ms: 1,
        })
      ),
    post: (_url: string, { body }: { readonly body: string }) =>
      Effect.sync(() => {
        const action = readJson(Does, body).do;
        asked.push(action);

        return Option.some({ status: 200, body: said(action) });
      }),
  });
};

/** `devbox hub` with the page's files from `asset`. Each action it signs goes in `asked`. */
export const machineHub = (
  tokens: AgentTokens,
  asked: Heard,
  asset: (pathname: string) => Asset | undefined,
  people = nobody()
) => {
  const record = emptyRecord();
  const tunnels = Semaphore.makeUnsafe(1);
  const services = Layer.merge(overHttp(asked), noStore);

  return (async (request) => {
    const now = Date.now();
    const snapshot = snapshotAt(now);

    const context: AskContext = {
      people,
      record,
      tunnels,
      agentTokens: tokens,
      github: Option.none(),
      noticePlaces: noNoticePlaces(),
      dotfiles: noDotfiles(),
      by: askerOf(request.caller),
      give: NO_GIVER,
      atomically: (write) => write(),
      machines: snapshot.machines,
      secrets: SIGNER,
      skillLists: memoryKv(),
      listSkills: () => Effect.void,
      spokePort: 3782,
      t3Port: 3773,
    };

    if (isMcp(request)) {
      const reachesFor = (asking: () => Option.Option<AskingAgent>) =>
        reachesOf(Effect.succeed(snapshot), asking, ({ agent, ...known }) =>
          answer(known, { ...context, by: Option.some(agent) })
        );

      const reply = await Effect.runPromise(
        answerMcp(request, tokens, reachesFor).pipe(Effect.provide(services))
      );

      return { reply, accepted: null };
    }

    const routed = route(
      request,
      {
        now,
        snapshot,
        month: emptyMonth(now),
        skillLists: memoryKv(),
        settings: NOTHING_SET,
      },
      asset
    );

    const reply =
      "status" in routed
        ? routed
        : await Effect.runPromise(
            answer(routed, context).pipe(Effect.provide(services))
          );

    return { reply, accepted: null };
  }) satisfies Hub;
};

/** A request as a hub receives it, from a browser that opened the hub at its own address. */
export const received = (
  method: string,
  url: string,
  headers: Received["headers"] = {},
  body: Received["body"] = ""
) =>
  ({
    method,
    url,
    body,
    headers: { host: "hub.example.com", ...headers },
  }) satisfies Received;
