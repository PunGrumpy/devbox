import type { Peer } from "@devbox/machine/fleet.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import {
  FromSpoke,
  HEARD,
  HostFrame,
  MAX_FRAME_BYTES,
  MAX_HOST_FRAME_BYTES,
  MAX_WORKSPACE_FRAME_BYTES,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import type { Up, WorkspaceHalf } from "@devbox/machine/wire.ts";
import { Effect, Option, Result, Schema } from "effect";
import type { Semaphore } from "effect";

import {
  accessAsk,
  answerAccess,
  GUEST_ASKS,
  isAccess,
  isAccessAsk,
} from "./access-ask.ts";
import type { AccessAsk } from "./access-ask.ts";
import { admit, decodedName, fieldsFor, machineAction } from "./act.ts";
import {
  agentTokensAsk,
  answerAgentTokens,
  changeToAgentTokens,
  isAgentTokens,
} from "./agent-tokens.ts";
import type {
  AgentTokenChange,
  AgentTokens,
  AgentTokensAsk,
} from "./agent-tokens.ts";
import {
  answerCloudflare,
  cloudflareAsk,
  isCloudflare,
} from "./cloudflare-ask.ts";
import type { CloudflareAsk } from "./cloudflare-ask.ts";
import { loadCloudflare } from "./cloudflare-auth.ts";
import { answerDotfiles } from "./dotfiles-answer.ts";
import { dotfilesAsk, isDotfiles, isDotfilesAsk } from "./dotfiles-ask.ts";
import type { DotfilesAsk } from "./dotfiles-ask.ts";
import type { Dotfiles } from "./dotfiles-store.ts";
import { enroll, joined, MachineName, take, isFirstDial } from "./enroll.ts";
import type { Kv } from "./enroll.ts";
import type { GitHubSignIn } from "./github.ts";
import { machinesBody } from "./history.ts";
import {
  answerInvites,
  invitesAsk,
  isInvites,
  isInvitesAsk,
} from "./invite-ask.ts";
import type { InvitesAsk } from "./invite-ask.ts";
import {
  bearerOf,
  crossSite,
  json,
  loginRoute,
  refuse,
  signedIn,
  signedOut,
} from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import { reachesOf } from "./mcp-tools.ts";
import { answerMcp, isMcp } from "./mcp.ts";
import { MONTH_PATH, monthReply } from "./month.ts";
import {
  answerNoticePlaces,
  changeToNoticePlaces,
  isNoticePlaces,
  noticePlacesAsk,
} from "./notice-place-ask.ts";
import type { NoticePlaceChange, NoticePlacesAsk } from "./notice-place-ask.ts";
import type { NoticePlaces } from "./notice-places.ts";
import { answerPeople, changeToPeople, isPeople, peopleAsk } from "./people.ts";
import type { People, PeopleAsk, PeopleChange } from "./people.ts";
import { PROJECTS_PATH, projectsReply } from "./projects.ts";
import {
  askedOf,
  askedOfHub,
  askerOf,
  loginOf,
  changeAtCloudflare,
  RECORD_PATH,
  recordAsk,
  recorded,
  recordReply,
} from "./record.ts";
import type {
  Asker,
  AskingAgent,
  HubDatabase,
  RecordAsk,
  RecordBook,
} from "./record.ts";
import { NO_KEY, relay, tell } from "./relay.ts";
import type { Calls, Line, Relayed, Signer } from "./relay.ts";
import { readRepo, REPO_PATH, repoAsk } from "./repo.ts";
import type { RepoAsk } from "./repo.ts";
import {
  dropSent,
  forget,
  servedMarked,
  servedMonth,
  servedNow,
} from "./sample.ts";
import type { Attachment, Saved } from "./sample.ts";
import { NO_STORE_KEY } from "./sealed.ts";
import type { Sealer } from "./sealed.ts";
import { SETTINGS_PATH, settingsReply } from "./settings.ts";
import type { HubSettings } from "./settings.ts";
import type { Giver } from "./setup-give.ts";
import { answerSetups } from "./setups-answer.ts";
import { isSetups, isSetupsAsk, setupsAsk } from "./setups-ask.ts";
import type { SetupsAsk } from "./setups-ask.ts";
import { isSkillsOf, skillsReply, withListAfter } from "./skill-lists.ts";
import { searchSkills, SKILLS_PATH, skillsAsk } from "./skills.ts";
import { HubStore } from "./store.ts";
import {
  loadTunnels,
  publish,
  tookOf,
  TUNNEL_MS,
  unpublish,
} from "./tunnel.ts";
import type { TunnelJob } from "./tunnel.ts";

/** What the hub on Cloudflare knows when it answers a request. */
export interface EdgeHub {
  /** The `HUB_KEY` secret, null when it is not set or holds no Ed25519 key. */
  readonly signer: Signer | null;
  /** Whether the `HUB_STORE_KEY` secret is set, which the Cloudflare login is sealed with. */
  readonly sealed: boolean;
  readonly saved: Saved;
  /** How the hub is set up, which holds no secret. */
  readonly settings: HubSettings;
  readonly kv: Kv;
  readonly attachments: () => readonly Attachment[];
  /** Milliseconds since the epoch. */
  readonly now: number;
}

/** A publish or an unpublish the hub admitted. */
export interface Tunneling {
  readonly action: "tunnel" | "untunnel";
  readonly name: string;
  /** The T3 Code origin the machine's spoke reports, which cloudflared on the machine reaches. */
  readonly service: string | null;
  readonly others: readonly string[];
  readonly signer: Signer;
}

/**
 * What a request comes to. `accept` names the machine whose socket to accept. `joined` answers a
 * machine that joined under the new name `joinsAs`, and `leaves` is the one it left, for the hub to
 * forget.
 */
export type Routed =
  | Reply
  | { readonly accept: string }
  | { readonly relay: Relayed }
  | { readonly cloudflare: CloudflareAsk }
  | { readonly tunnel: Tunneling }
  | { readonly forget: string }
  | {
      readonly joined: Reply;
      readonly joinsAs: string;
      readonly leaves: string;
    }
  | { readonly enrolled: () => Reply; readonly name: string }
  | { readonly people: PeopleChange }
  | { readonly agentTokens: AgentTokenChange }
  | { readonly noticePlaces: NoticePlaceChange }
  | { readonly skills: string }
  | { readonly ask: "people" }
  | { readonly ask: "agent-tokens" }
  | { readonly ask: "notice-places" }
  | InvitesAsk
  | AccessAsk
  | DotfilesAsk
  | SetupsAsk
  | RepoAsk
  | RecordAsk;

/** The most of a request body the hub on Cloudflare reads: as much as its longest, an install. */
export { MAX_APPLY_BYTES as MAX_BODY_BYTES } from "./act.ts";

/**
 * The most of a report the hub reads, as much as an inventory, since a report lists every device
 * on the tailnet. One longer than this closes the socket it came on.
 */
export const MAX_REPORT_BYTES = MAX_HOST_FRAME_BYTES;

const Enrolling = Schema.fromJsonString(Schema.Struct({ name: MachineName }));

const Taking = Schema.fromJsonString(
  Schema.Struct({
    code: Schema.String,
    replaces: Schema.optionalKey(Schema.String),
  })
);

const onlyPost = refuse(405, "Use POST.", { allow: "POST" });
const onlyGet = refuse(405, "Use GET.", { allow: "GET" });

const tooLong = refuse(413, "The hub does not read that much.", {
  connection: "close",
});

const STRICT = { onExcessProperty: "error" } as const;

const enrolling = (request: HubRequest, hub: EdgeHub) => {
  if (request.body === null) {
    return tooLong;
  }

  return Option.match(
    Schema.decodeUnknownOption(Enrolling)(request.body, STRICT),
    {
      onNone: () => refuse(400, 'Send {"name": "<machine name>"}.'),
      onSome: ({ name }) =>
        ({
          name,
          enrolled: () => {
            const { code, expiresAt } = enroll(hub.kv, name, hub.now);

            return json(201, {
              name,
              code,
              expiresAt: new Date(expiresAt).toISOString(),
            });
          },
        }) satisfies Routed,
    }
  );
};

const taking = (request: HubRequest, hub: EdgeHub) => {
  if (request.body === null) {
    return tooLong;
  }

  return Option.match(
    Schema.decodeUnknownOption(Taking)(request.body, STRICT),
    {
      onNone: () => refuse(400, 'Send {"code": "<one-time code>"}.'),
      onSome: ({ code, replaces }) =>
        Option.match(take(hub.kv, code, hub.now, replaces), {
          onNone: () =>
            refuse(
              403,
              "That code is spent, expired or unknown. Make a new one on the page."
            ),
          onSome: ({ name, token, left }) => {
            dropSent(hub.kv, name);
            const reply = json(200, { name, token });

            return Option.match(left, {
              onNone: () => reply,
              onSome: (leaves) =>
                ({ leaves, joined: reply, joinsAs: name }) satisfies Routed,
            });
          },
        }),
    }
  );
};

const spoke = (request: HubRequest, hub: EdgeHub) => {
  if (request.headers.upgrade?.toLowerCase() !== "websocket") {
    return refuse(426, "Open a WebSocket.", { upgrade: "websocket" });
  }

  const sent = bearerOf(request);
  const name = sent === undefined ? Option.none() : joined(hub.kv, sent);

  return Option.match(name, {
    onNone: () =>
      refuse(401, "Send this machine's join token as a bearer.", {
        "www-authenticate": "Bearer",
      }),
    onSome: (accept) => {
      if (isFirstDial(hub.kv, accept)) {
        dropSent(hub.kv, accept);
      }

      return { accept } satisfies Routed;
    },
  });
};

const acting = (
  request: HubRequest,
  hub: EdgeHub,
  wanted: NonNullable<ReturnType<typeof machineAction>>
) => {
  const { name, action, allow } = wanted;

  if (action === undefined) {
    return refuse(405, `Use ${allow}.`, { allow });
  }

  if (hub.signer === null) {
    return NO_KEY;
  }

  const snapshot = servedNow(
    hub.kv,
    hub.attachments(),
    hub.now,
    hub.signer,
    hub.saved
  );

  const admitted = admit(request, { name, action }, snapshot);

  if ("status" in admitted) {
    return admitted;
  }

  const { machine } = admitted;
  const parsed = fieldsFor(action, request, machine);

  if (Result.isFailure(parsed)) {
    return parsed.failure;
  }

  const fields = parsed.success;

  if (action === "tunnel" || action === "untunnel") {
    return {
      tunnel: {
        action,
        name: machine.name,
        service: machine.t3?.url ?? null,
        others: snapshot.machines.flatMap((m) =>
          m.name === machine.name ? [] : [m.name]
        ),
        signer: hub.signer,
      },
    } satisfies Routed;
  }

  return {
    relay: { action, fields, name: machine.name, signer: hub.signer },
  } satisfies Routed;
};

const MACHINE = /^\/api\/machines\/(?<name>[^/]+)$/u;

const forgetting = (pathname: string) => {
  const raw = MACHINE.exec(pathname)?.groups?.name;

  if (raw === undefined) {
    return;
  }

  return Option.match(
    Option.flatMap(decodedName(raw), Schema.decodeUnknownOption(MachineName)),
    {
      onNone: () => refuse(404, "No machine has that name."),
      onSome: (name) => ({ forget: name }) satisfies Routed,
    }
  );
};

const cloudflareRoute = (request: HubRequest, hub: EdgeHub) => {
  const asked = cloudflareAsk(request);

  if ("status" in asked) {
    return asked;
  }

  if (asked.ask === "connect" && !hub.sealed) {
    return refuse(503, NO_STORE_KEY);
  }

  return { cloudflare: asked } satisfies Routed;
};

const peopleRoute = (request: HubRequest) => {
  const asked: Reply | PeopleAsk = peopleAsk(request);

  return "status" in asked || asked.ask === "people"
    ? asked
    : ({ people: asked } satisfies Routed);
};

const agentTokensRoute = (request: HubRequest) => {
  const asked: Reply | AgentTokensAsk = agentTokensAsk(request);

  return "status" in asked || asked.ask === "agent-tokens"
    ? asked
    : ({ agentTokens: asked } satisfies Routed);
};

const noticePlacesRoute = (request: HubRequest) => {
  const asked: Reply | NoticePlacesAsk = noticePlacesAsk(request);

  return "status" in asked || asked.ask === "notice-places"
    ? asked
    : ({ noticePlaces: asked } satisfies Routed);
};

const lookingUp = (request: HubRequest, pathname: string) => {
  if (isPeople(pathname)) {
    return peopleRoute(request);
  }

  if (isInvites(pathname)) {
    return invitesAsk(request);
  }

  if (isAccess(pathname)) {
    return accessAsk(request);
  }

  if (isAgentTokens(pathname)) {
    return agentTokensRoute(request);
  }

  if (isNoticePlaces(pathname)) {
    return noticePlacesRoute(request);
  }

  if (isDotfiles(pathname)) {
    return dotfilesAsk(request);
  }

  if (isSetups(pathname)) {
    return setupsAsk(request);
  }

  if (pathname === RECORD_PATH) {
    return recordAsk(request);
  }

  if (pathname === REPO_PATH) {
    return repoAsk(request);
  }

  if (pathname === SKILLS_PATH) {
    const asked = skillsAsk(request);

    return "status" in asked ? asked : ({ skills: asked.q } satisfies Routed);
  }

  return refuse(404, "Nothing is here.");
};

const signedInRoute = (request: HubRequest, hub: EdgeHub, pathname: string) => {
  const { method } = request;

  if (pathname === "/api/logout") {
    return onlyPost;
  }

  if (pathname === "/api/machines") {
    return method === "GET"
      ? ({
          status: 200,
          headers: {
            "cache-control": "no-store",
            "content-type": "application/json; charset=utf-8",
          },
          body: machinesBody(
            servedMarked(
              hub.kv,
              hub.attachments(),
              hub.now,
              hub.signer,
              hub.saved
            ),
            request
          ),
        } satisfies Reply)
      : onlyGet;
  }

  if (pathname === MONTH_PATH) {
    return method === "GET"
      ? monthReply(servedMonth(hub.kv, hub.now))
      : onlyGet;
  }

  if (pathname === PROJECTS_PATH) {
    return projectsReply(
      method,
      servedNow(hub.kv, hub.attachments(), hub.now, hub.signer, hub.saved)
    );
  }

  if (pathname === SETTINGS_PATH) {
    return settingsReply(method, hub.settings);
  }

  if (pathname === "/api/enroll") {
    return method === "POST" ? enrolling(request, hub) : onlyPost;
  }

  if (isSkillsOf(pathname)) {
    return skillsReply(
      { method, pathname },
      hub.kv,
      servedNow(hub.kv, hub.attachments(), hub.now, hub.signer, hub.saved)
        .machines
    );
  }

  const wanted = machineAction(pathname, method);

  if (wanted !== undefined) {
    return acting(request, hub, wanted);
  }

  const forgotten = forgetting(pathname);

  if (forgotten !== undefined) {
    return method === "DELETE"
      ? forgotten
      : refuse(405, "Use DELETE.", { allow: "DELETE" });
  }

  if (isCloudflare(pathname)) {
    return cloudflareRoute(request, hub);
  }

  return lookingUp(request, pathname);
};

const TAKE_CODE_PATH = "/api/enroll/take";

const pathOf = ({ url }: HubRequest) => new URL(url, "http://hub").pathname;

const routeOf = (request: HubRequest, hub: EdgeHub) => {
  const pathname = pathOf(request);

  if (crossSite(request)) {
    return refuse(403, "This request came from a page on another site.");
  }

  if (pathname === "/api/login") {
    return loginRoute(request);
  }

  if (pathname === TAKE_CODE_PATH) {
    return request.method === "POST" ? taking(request, hub) : onlyPost;
  }

  if (pathname === "/api/spoke") {
    return request.method === "GET" ? spoke(request, hub) : onlyGet;
  }

  const guestAsk = GUEST_ASKS.get(pathname);

  if (guestAsk !== undefined) {
    return guestAsk(request);
  }

  if (!signedIn(request)) {
    return signedOut(request);
  }

  return signedInRoute(request, hub, pathname);
};

/**
 * The reply to a request to the hub on Cloudflare. How the page signs in, a one-time code and a
 * spoke's socket need no login, so machines join and report whether or not GitHub sign-in is set
 * up. `GUEST_ASKS` says what an invite's link and asking to join need, and everything else a GitHub
 * user with a role. Nothing that changes something is taken from a page on another site.
 */
export const route = (request: HubRequest, hub: EdgeHub) => {
  const routed: Routed = routeOf(request, hub);

  return routed;
};

/** What the hub on Cloudflare holds between requests. */
export interface Edge {
  readonly signer: Signer | null;
  readonly sealer: Option.Option<Sealer>;
  readonly tokens: AgentTokens;
  /** How the hub is set up, which the page shows and which holds no secret. */
  readonly settings: HubSettings;
  readonly kv: Kv;
  readonly atomically: HubDatabase["atomically"];
  readonly attachments: () => readonly Attachment[];
  readonly calls: Calls;
  readonly linesOf: (name: string) => readonly Line[];
  /** Asks the machine `name` for its list of skills at once, whatever is kept of it. It never fails. */
  readonly listSkills: (name: string) => Effect.Effect<void>;
  /** Closes the socket of the machine `name`, if it has one open. */
  readonly close: (name: string) => void;
  /** Held by a publish or an unpublish, so two never interleave, whatever machine they are for. */
  readonly tunnels: Semaphore.Semaphore;
  readonly record: RecordBook;
  readonly people: People;
  readonly noticePlaces: NoticePlaces;
  readonly dotfiles: Dotfiles;
  readonly give: Giver<never>;
  readonly github: Option.Option<GitHubSignIn>;
  /** Milliseconds since the epoch. */
  readonly now: () => number;
}

const savedNow = Effect.gen(function* () {
  const tunnels = yield* loadTunnels;
  const saved = yield* loadCloudflare;

  return {
    tunnels,
    cloudflare: Option.match(saved, {
      onNone: () => null,
      onSome: ({ zone, login: { kind } }) => ({ zone, kind }),
    }),
  } satisfies Saved;
});

const tunnelling = (tunneling: Tunneling, edge: Edge) => {
  const { action, name, signer } = tunneling;

  const job: TunnelJob = {
    name,
    service: tunneling.service,
    others: tunneling.others,
    tell: (asked, fields) =>
      Effect.promise(
        async () =>
          await tell(
            edge.calls,
            edge.linesOf,
            { name, fields, signer, action: asked, timeoutMs: TUNNEL_MS },
            edge.now
          )
      ).pipe(
        Effect.map((told) => {
          if (told.kind === "answered") {
            return tookOf(told.answer);
          }

          return told.sent ? "unknown" : "no";
        })
      ),
  };

  return edge.tunnels.withPermits(1)(
    action === "tunnel" ? publish(job) : unpublish(job)
  );
};

const forgetHere = (edge: Edge, name: string, by: Option.Option<Asker>) => {
  const { atomically, close, dotfiles, kv, now } = edge;

  dotfiles.ready();
  atomically(() => {
    dotfiles.setups.leave(name, { at: now(), by: loginOf(by) });
    forget(kv, name);
  });
  close(name);
};

const mcpReaches = (edge: Edge, asking: () => Option.Option<AskingAgent>) => {
  const snapshot = Effect.map(savedNow, (saved) =>
    servedNow(edge.kv, edge.attachments(), edge.now(), edge.signer, saved)
  );

  return reachesOf(snapshot, asking, ({ agent, ask, fields, machine }) => {
    const { signer } = edge;

    if (signer === null) {
      return Effect.succeed(NO_KEY);
    }

    return recorded(
      edge.record,
      {
        by: Option.some(agent),
        asked: askedOf(machine.name, ask, fields),
        now: edge.now,
      },
      Effect.promise(
        async () =>
          await relay(
            edge.calls,
            edge.linesOf,
            { action: ask, name: machine.name, fields, signer },
            edge.now
          )
      )
    );
  });
};

type Doing = Extract<
  Routed,
  | { readonly relay: Relayed }
  | { readonly forget: string }
  | { readonly enrolled: () => Reply }
  | { readonly cloudflare: CloudflareAsk }
  | { readonly tunnel: Tunneling }
  | { readonly people: PeopleChange }
  | { readonly agentTokens: AgentTokenChange }
  | { readonly noticePlaces: NoticePlaceChange }
>;

const DOING = [
  "relay",
  "forget",
  "enrolled",
  "cloudflare",
  "tunnel",
  "people",
  "agentTokens",
  "noticePlaces",
];

const isDoing = (routed: Routed): routed is Doing =>
  DOING.some((key) => key in routed);

const askedBy = (doing: Doing, { noticePlaces, people, tokens }: Edge) => {
  if ("relay" in doing) {
    const { action, fields, name } = doing.relay;

    return askedOf(name, action, fields);
  }

  if ("tunnel" in doing) {
    return askedOf(doing.tunnel.name, doing.tunnel.action, {});
  }

  if ("cloudflare" in doing) {
    return askedOfHub(changeAtCloudflare(doing.cloudflare));
  }

  if ("people" in doing) {
    return askedOfHub(changeToPeople(doing.people, people));
  }

  if ("agentTokens" in doing) {
    return askedOfHub(changeToAgentTokens(doing.agentTokens, tokens));
  }

  if ("noticePlaces" in doing) {
    return askedOfHub(changeToNoticePlaces(doing.noticePlaces, noticePlaces));
  }

  return askedOfHub(
    "forget" in doing
      ? { action: "forget", machine: doing.forget, about: {} }
      : { action: "enroll", machine: doing.name, about: {} }
  );
};

/** `relayed` with a one-time code made at `now` for the machine it installs, when it installs one. */
export const joining = (relayed: Relayed, kv: Kv, now: number) => {
  const { action, fields } = relayed;

  return action === "install" && fields.name !== undefined
    ? {
        ...relayed,
        fields: { ...fields, join: enroll(kv, fields.name, now).code },
      }
    : relayed;
};

const relaying = (relayed: Relayed, edge: Edge, by: Option.Option<Asker>) => {
  const replied = Effect.map(
    Effect.promise(
      async () =>
        await relay(
          edge.calls,
          edge.linesOf,
          joining(relayed, edge.kv, edge.now()),
          edge.now
        )
    ),
    (reply) => {
      if (relayed.action === "leave" && reply.status === 200) {
        forgetHere(edge, relayed.name, by);
      }

      return reply;
    }
  );

  return relayed.action === "link" || relayed.action === "aside"
    ? withListAfter(replied, edge.listSkills(relayed.name))
    : replied;
};

const askingOf = (
  { noticePlaces: places, now }: Edge,
  by: Option.Option<Asker>
) => ({ places, by: loginOf(by), now: now() });

const doing = (asked: Doing, edge: Edge, by: Option.Option<Asker>) => {
  if ("relay" in asked) {
    return relaying(asked.relay, edge, by);
  }

  if ("tunnel" in asked) {
    return tunnelling(asked.tunnel, edge);
  }

  if ("cloudflare" in asked) {
    return answerCloudflare(asked.cloudflare, edge.tunnels);
  }

  if ("people" in asked) {
    return answerPeople(asked.people, {
      by,
      people: edge.people,
      now: edge.now(),
    });
  }

  if ("agentTokens" in asked) {
    return Effect.sync(() =>
      answerAgentTokens(asked.agentTokens, edge.tokens, loginOf(by))
    );
  }

  if ("noticePlaces" in asked) {
    return answerNoticePlaces(asked.noticePlaces, askingOf(edge, by));
  }

  if ("enrolled" in asked) {
    return Effect.sync(() => edge.atomically(asked.enrolled));
  }

  return Effect.sync(() => {
    forgetHere(edge, asked.forget, by);

    return {
      status: 204,
      headers: { "cache-control": "no-store" },
      body: "",
    } satisfies Reply;
  });
};

const answerSets = (
  asked: DotfilesAsk | SetupsAsk,
  edge: Edge,
  saved: Saved,
  by: Option.Option<Asker>
) => {
  const asking = {
    ...edge,
    by,
    key: edge.signer?.key ?? null,
    machines: () =>
      servedNow(edge.kv, edge.attachments(), edge.now(), edge.signer, saved)
        .machines,
  };

  return isSetupsAsk(asked)
    ? answerSetups(asked, asking)
    : answerDotfiles(asked, asking);
};

/**
 * The reply to a request to the hub on Cloudflare, or the machine whose socket to accept. What it
 * saves goes to the Durable Object's storage, the Cloudflare login sealed with `HUB_STORE_KEY`.
 */
export const answerRequest = (request: HubRequest, edge: Edge) =>
  Effect.gen(function* () {
    if (isMcp(request)) {
      return yield* answerMcp(request, edge.tokens, (asking) =>
        mcpReaches(edge, asking)
      );
    }

    const saved = yield* savedNow;
    const by = askerOf(request.caller);

    if (pathOf(request) === TAKE_CODE_PATH) {
      edge.dotfiles.ready();
    }

    const routed = edge.atomically(() => {
      const wanted = route(request, {
        saved,
        signer: edge.signer,
        sealed: Option.isSome(edge.sealer),
        settings: edge.settings,
        kv: edge.kv,
        attachments: edge.attachments,
        now: edge.now(),
      });

      if ("leaves" in wanted) {
        edge.dotfiles.setups.rename(wanted.leaves, wanted.joinsAs, {
          at: edge.now(),
          by: loginOf(by),
        });
        forget(edge.kv, wanted.leaves);
      }

      return wanted;
    });

    if (isDoing(routed)) {
      return yield* recorded(
        edge.record,
        {
          by,
          asked: askedBy(routed, edge),
          now: edge.now,
        },
        doing(routed, edge, by)
      );
    }

    if ("leaves" in routed) {
      edge.close(routed.leaves);

      return routed.joined;
    }

    if ("skills" in routed) {
      return yield* searchSkills(routed.skills);
    }

    if ("ask" in routed) {
      if (isInvitesAsk(routed)) {
        return yield* answerInvites(routed, { ...edge, by });
      }

      if (isAccessAsk(routed)) {
        return yield* answerAccess(routed, { ...edge, by });
      }

      if (isDotfilesAsk(routed) || isSetupsAsk(routed)) {
        return yield* answerSets(routed, edge, saved, by);
      }

      if (routed.ask === "agent-tokens") {
        return answerAgentTokens(routed, edge.tokens, loginOf(by));
      }

      if (routed.ask === "notice-places") {
        return yield* answerNoticePlaces(routed, askingOf(edge, by));
      }

      if (routed.ask === "repo") {
        return yield* readRepo(routed, edge.github);
      }

      return routed.ask === "people"
        ? yield* answerPeople(routed, {
            by,
            people: edge.people,
            now: edge.now(),
          })
        : yield* recordReply(edge.record, routed.before, edge.now());
    }

    const answered: Reply | { readonly accept: string } = routed;

    return answered;
  }).pipe(Effect.provide(HubStore.inKv(edge.kv, edge.sealer)));

/**
 * What a frame from a spoke means: a report to keep and the frame to answer it with, an inventory
 * or a workspace's half to keep, an inventory passed over for its length, a half passed over and why,
 * an answer, a host frame the hub cannot read, or a reason to close the socket.
 */
export type Heard =
  | {
      readonly kind: "report";
      readonly attachment: Attachment;
      /** The tailnet's devices the report listed, which the hub keeps apart from the socket. */
      readonly peers: readonly Peer[];
      readonly reply: string;
    }
  | {
      readonly kind: "host";
      readonly host: Inventory;
      readonly receivedAt: number;
    }
  | { readonly kind: "host-passed-over"; readonly receivedAt: number }
  | {
      readonly kind: "half";
      readonly half: WorkspaceHalf;
      readonly receivedAt: number;
    }
  | { readonly kind: "half-passed-over"; readonly why: string }
  | { readonly kind: "answer"; readonly answer: Up }
  | { readonly kind: "ignored" }
  | {
      readonly kind: "refused";
      readonly code: number;
      readonly reason: string;
    };

/** Why the hub passed over a workspace's half longer than it reads, as the page shows it. */
export const HALF_TOO_LONG = `the hub passed over the latest half from the workspace, which is longer than ${MAX_WORKSPACE_FRAME_BYTES / 1024} KiB`;

/** Why the hub passed over a workspace's half it cannot read, as the page shows it. */
export const HALF_UNREADABLE =
  "the hub passed over the latest half from the workspace, which it cannot read";

const refused = (code: number, reason: string) =>
  ({ kind: "refused", code, reason }) satisfies Heard;

/** What the hub does with a frame longer than it reads, or a report longer than a socket keeps. */
export const TOO_LONG_FRAME = refused(1009, "A frame is not that long.");

const passedOver = (why: string) =>
  ({ kind: "half-passed-over", why }) satisfies Heard;

const KeptKind = Schema.fromJsonString(
  Schema.Struct({ kind: Schema.Literals(["host", "workspace"]) })
);

const hostHeard = (frame: string, now: number) =>
  Option.match(Schema.decodeUnknownOption(HostFrame)(frame), {
    onNone: () => ({ kind: "ignored" }) satisfies Heard,
    onSome: ({ host }) =>
      ({ kind: "host", receivedAt: now, host }) satisfies Heard,
  });

const halfHeard = (frame: string, bytes: number, now: number) => {
  if (bytes > MAX_WORKSPACE_FRAME_BYTES) {
    return passedOver(HALF_TOO_LONG);
  }

  return Option.match(Schema.decodeUnknownOption(WorkspaceFrame)(frame), {
    onNone: () => passedOver(HALF_UNREADABLE),
    onSome: ({ workspace }) =>
      ({ kind: "half", half: workspace, receivedAt: now }) satisfies Heard,
  });
};

const HOST_FRAME_START = '{"kind":"host"';
const WORKSPACE_FRAME_START = '{"kind":"workspace"';

/**
 * A report is kept under the name the machine enrolled as, whatever name it gives. A report may be
 * up to `MAX_REPORT_BYTES`, since a tailnet of any likely size fits in none of the shorter caps,
 * and the hub keeps the devices it lists in its storage rather than on the socket. A host frame may
 * be that long too, and a workspace's half up to `MAX_WORKSPACE_FRAME_BYTES`. One of either that is
 * longer, told by how devboxd starts each, and one the hub cannot read, are passed over, so a
 * machine never goes offline for what its inventory or its workspace holds, and a sender newer than
 * the hub keeps its socket. A host frame passed over for its length says so, and a half passed over
 * says why. An answer, and any frame the hub cannot read, over `MAX_FRAME_BYTES` closes the socket,
 * as does anything over `MAX_REPORT_BYTES`.
 */
export const heard = (attachment: Attachment, frame: string, now: number) => {
  const bytes = new TextEncoder().encode(frame).length;

  if (
    bytes > MAX_WORKSPACE_FRAME_BYTES &&
    frame.startsWith(WORKSPACE_FRAME_START)
  ) {
    return passedOver(HALF_TOO_LONG);
  }

  if (bytes > MAX_REPORT_BYTES) {
    return frame.startsWith(HOST_FRAME_START)
      ? ({ kind: "host-passed-over", receivedAt: now } satisfies Heard)
      : TOO_LONG_FRAME;
  }

  const kept = Schema.decodeUnknownOption(KeptKind)(frame);

  if (Option.isSome(kept)) {
    return kept.value.kind === "host"
      ? hostHeard(frame, now)
      : halfHeard(frame, bytes, now);
  }

  const long = bytes > MAX_FRAME_BYTES;

  return Option.match(Schema.decodeUnknownOption(FromSpoke)(frame), {
    onNone: () =>
      long
        ? TOO_LONG_FRAME
        : refused(1007, "That is not a frame the hub reads."),
    onSome: (decoded) => {
      if ("id" in decoded) {
        return long
          ? TOO_LONG_FRAME
          : ({ kind: "answer", answer: decoded } satisfies Heard);
      }

      const { tailnet } = decoded;

      return {
        kind: "report",
        attachment: {
          name: attachment.name,
          latest: {
            report: {
              ...decoded,
              name: attachment.name,
              tailnet:
                tailnet === null ? null : { self: tailnet.self, peers: [] },
            },
            receivedAt: now,
          },
        },
        peers: tailnet?.peers ?? [],
        reply: HEARD,
      } satisfies Heard;
    },
  });
};
