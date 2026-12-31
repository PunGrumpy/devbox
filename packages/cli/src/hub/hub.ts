import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { BindHost, portFlag } from "@devbox/machine/config.ts";
import { fleetSnapshot } from "@devbox/machine/fleet.ts";
import type { Known, Roster } from "@devbox/machine/fleet.ts";
import type { Http } from "@devbox/machine/http.ts";
import {
  header,
  listen,
  readBody,
  sendResponse,
} from "@devbox/machine/listen.ts";
import { Locations } from "@devbox/machine/locations.ts";
import {
  origin,
  snapshotFlags,
  takeSnapshot,
} from "@devbox/machine/machines.ts";
import { Output } from "@devbox/machine/output.ts";
import { MAX_SETUP_BYTES } from "@devbox/machine/setup.ts";
import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";
import { dnsKey } from "@devbox/machine/vitals.ts";
import {
  Cause,
  Config,
  DateTime,
  Effect,
  Exit,
  Option,
  Result,
  Schedule,
  Semaphore,
} from "effect";
import { Command, Flag } from "effect/cli";

import {
  accessAsk,
  GUEST_ASKS,
  isAccess,
  MAX_ACCESS_BYTES,
} from "./access-ask.ts";
import {
  admit,
  fieldsFor,
  MAX_APPLY_BYTES,
  machineAction,
  TUNNELS,
  WITH_BODY,
} from "./act.ts";
import {
  agentTokensAsk,
  agentTokensIn,
  isAgentTokens,
  MAX_AGENT_TOKENS_BYTES,
} from "./agent-tokens.ts";
import { answer, tellSpoke } from "./ask.ts";
import type { Ask, AskContext } from "./ask.ts";
import { backupTroublesOf } from "./backups.ts";
import type { BackupTrouble } from "./backups.ts";
import { writeCleared } from "./cleared.ts";
import {
  CLOUDFLARE_PATH,
  cloudflareAsk,
  isCloudflare,
  MAX_CLOUDFLARE_BYTES,
} from "./cloudflare-ask.ts";
import { loadCloudflare } from "./cloudflare-auth.ts";
import type { CloudflareLogin } from "./cloudflare-auth.ts";
import { cloudflareCommand } from "./cloudflare-command.ts";
import { databaseFile, databaseIn } from "./database-file.ts";
import {
  bringsDotfiles,
  dotfilesAsk,
  isDotfiles,
  maxDotfilesBytes,
  withDotfiles,
} from "./dotfiles-ask.ts";
import { dotfilesIn, NOT_SEALED } from "./dotfiles-store.ts";
import type { Kv } from "./enroll.ts";
import { nextKept } from "./fold.ts";
import { gateOf, MAX_SIGN_IN_BYTES, SIGN_IN_PATH } from "./github.ts";
import { ANSWER_HEADERS, HEADERS_FILE, pageHeaders } from "./headers.ts";
import {
  HISTORY_LIMIT,
  machinesBody,
  marked,
  SAMPLE_MS,
  SAMPLE_SECONDS,
} from "./history.ts";
import type { MarkedHistory } from "./history.ts";
import { invitesAsk, isInvites, MAX_INVITES_BYTES } from "./invite-ask.ts";
import { latestT3, latestT3os } from "./latest.ts";
import { crossSite, loginRoute, refuse, signedIn, signedOut } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import { reachesOf } from "./mcp-tools.ts";
import { answerMcp, isMcp, MAX_MCP_BYTES, MCP_PATH, opensMcp } from "./mcp.ts";
import { emptyMonth, MONTH_PATH, monthReply } from "./month.ts";
import type { Month } from "./month.ts";
import {
  isNoticePlaces,
  MAX_NOTICE_PLACES_BYTES,
  noticePlacesAsk,
} from "./notice-place-ask.ts";
import {
  noticePlacesIn,
  NOT_READ,
  PLAIN,
  tellPlaces,
} from "./notice-places.ts";
import { hookOf, notify } from "./notify.ts";
import type { Hook } from "./notify.ts";
import { outagesOf, watchedOf } from "./outages.ts";
import type { Outage, Watched } from "./outages.ts";
import { isPeople, MAX_PEOPLE_BYTES, membersIn, peopleAsk } from "./people.ts";
import { projectTroublesOf } from "./project-troubles.ts";
import type { ProjectTrouble } from "./project-troubles.ts";
import { PROJECTS_PATH, projectsReply } from "./projects.ts";
import { askerOf, RECORD_PATH, recordAsk, recordIn } from "./record.ts";
import type { AskingAgent } from "./record.ts";
import { REPO_PATH, repoAsk } from "./repo.ts";
import { caughtUp, missedBetween, readIn, serialize } from "./saved.ts";
import type { Kept } from "./saved.ts";
import { hubSecrets, keyCommand } from "./secrets.ts";
import { SETTINGS_PATH, settingsOf, settingsReply } from "./settings.ts";
import type { HubEnvironment, HubSettings } from "./settings.ts";
import { newGiver } from "./setup-give.ts";
import { toSpoke } from "./setup-send.ts";
import { isSetups, setupsAsk } from "./setups-ask.ts";
import {
  dropOtherSkills,
  isSkillsOf,
  newSkillsAsker,
  PAGE_MS,
  skillListsIn,
  skillsReply,
} from "./skill-lists.ts";
import { SKILLS_PATH, skillsAsk } from "./skills.ts";
import { HubStore } from "./store.ts";
import { loadTunnels, madeAt, tunnelOf } from "./tunnel.ts";
import { loopingOf } from "./units.ts";
import type { Notice } from "./watch.ts";

/** A machine as the hub shows it, with the address of its tunnel once it answers. */
export type HubMachine = Machine & {
  readonly tunnel: { readonly url: string } | null;
};

/** What a check finds, which the hub keeps until the next one. */
export type Sample = Snapshot & {
  readonly history: MarkedHistory;
  /**
   * The newest T3 Code on the nightly channel and the newest t3os, each null while who names it has
   * not answered.
   */
  readonly latest: { readonly t3: string | null; readonly t3os: string | null };
  /** The hub's public key in base64url, which a spoke is told to trust. */
  readonly key: string;
  /** The units said to be restarting over and over, by machine, for the machines that have one. */
  readonly looping: Readonly<Record<string, readonly string[]>>;
  /** What is wrong with each machine's backups, for the machines where something is. */
  readonly backupTroubles: Readonly<Record<string, BackupTrouble>>;
  /** What is wrong with each machine's projects, for the machines where something is. */
  readonly projectTroubles: Readonly<Record<string, readonly ProjectTrouble[]>>;
  /** The outages of the last 30 days: the open ones, then the ended ones, each newest first. */
  readonly outages: readonly Outage[];
  /** Since when the hub has watched each machine it lists for outages, by the machine's name. */
  readonly watched: Watched;
};

/**
 * The last check, with what the hub has made and how it signs in to Cloudflare as they are now.
 * Those are read from their files for each request, so a request sees a change the moment it is
 * saved, whoever saved it.
 */
export type HubSnapshot = Omit<Sample, "machines"> & {
  readonly machines: readonly HubMachine[];
  /** Every hostname the hub made at Cloudflare and has not taken down, listed machine or not. */
  readonly tunnels: readonly { readonly name: string; readonly url: string }[];
  /** The zone the hub publishes machines in and how it signs in, or null with no login saved. */
  readonly cloudflare: {
    readonly zone: string;
    readonly kind: CloudflareLogin["kind"];
  } | null;
};

export interface Asset {
  readonly body: Uint8Array;
  readonly path: string;
}

interface ContentTypes {
  readonly [extension: string]: string;
}

const CONTENT_TYPES: ContentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const assetUnder = (root: string, pathname: string) => {
  const wanted = decodeURIComponent(pathname);
  const file = wanted.endsWith("/") ? `${wanted}index.html` : wanted;
  const target = path.resolve(root, `.${file}`);

  return target.startsWith(`${root}${path.sep}`)
    ? ({ body: readFileSync(target), path: target } satisfies Asset)
    : undefined;
};

const readAsset = Option.liftThrowable(assetUnder);

/** Reads a request path from the built page in `dir`, and nothing from outside it. */
export const assetsIn = (dir: string) => (pathname: string) =>
  Option.getOrUndefined(readAsset(path.resolve(dir), pathname));

const NEXT_CONTENT_HASHED = "/_next/static/";

export type { HubRequest, Reply } from "./login.ts";

const NO_STORE = { "cache-control": "no-store" };
const TEXT = { "content-type": "text/plain; charset=utf-8" };

const NOT_BUILT =
  "The hub page is not built. In the devbox checkout run `bun install` and `bun run build` in apps/hub/, or pass --ui.\n";

const LOGIN_PATH = "/api/login";

const MAX_BODY_BYTES_READ: ReadonlyMap<string, number> = new Map([
  [`POST ${SIGN_IN_PATH}`, MAX_SIGN_IN_BYTES],
  [`PUT ${CLOUDFLARE_PATH}`, MAX_CLOUDFLARE_BYTES],
  [`POST ${MCP_PATH}`, MAX_MCP_BYTES],
]);

const bodyLimitOf = (method: string, pathname: string) => {
  if (isPeople(pathname)) {
    return MAX_PEOPLE_BYTES;
  }

  if (isInvites(pathname)) {
    return MAX_INVITES_BYTES;
  }

  if (isAccess(pathname)) {
    return MAX_ACCESS_BYTES;
  }

  if (isAgentTokens(pathname)) {
    return MAX_AGENT_TOKENS_BYTES;
  }

  if (isNoticePlaces(pathname)) {
    return MAX_NOTICE_PLACES_BYTES;
  }

  if (isDotfiles(pathname)) {
    return maxDotfilesBytes(method, pathname);
  }

  if (isSetups(pathname)) {
    return MAX_SETUP_BYTES;
  }

  const asked = machineAction(pathname, method)?.action;

  return asked !== undefined && WITH_BODY.has(asked)
    ? MAX_APPLY_BYTES
    : MAX_BODY_BYTES_READ.get(`${method} ${pathname}`);
};

const isApi = (pathname: string) =>
  pathname === "/api" || pathname.startsWith("/api/");

const failedOn = (method: string) =>
  method === "GET"
    ? "The hub failed on this. Its log says where."
    : "The hub failed on this, and may have done part of it. Its log says where.";

const THROWN_AT = /^ +(?<place>at .+:\d+:\d+\)?)$/mu;

const placeOf = ({ name, stack = "" }: Error) =>
  `${name} ${THROWN_AT.exec(stack)?.groups?.place ?? ""}`.trim();

const onlyPost = refuse(405, "Use POST.", { allow: "POST" });
const onlyGet = refuse(405, "Use GET.", { allow: "GET" });

const page = (
  method: string,
  pathname: string,
  asset: (pathname: string) => Asset | undefined
) => {
  if (method !== "GET") {
    return {
      status: 405,
      headers: { ...TEXT, allow: "GET" },
      body: "method not allowed\n",
    } satisfies Reply;
  }

  const found = pathname === HEADERS_FILE ? undefined : asset(pathname);

  if (found === undefined) {
    return {
      status: 404,
      headers: TEXT,
      body: pathname === "/" ? NOT_BUILT : "not found\n",
    } satisfies Reply;
  }

  const written = asset(HEADERS_FILE);

  return {
    status: 200,
    headers: {
      ...pageHeaders(written && new TextDecoder().decode(written.body)),
      "cache-control": pathname.startsWith(NEXT_CONTENT_HASHED)
        ? "public, max-age=31536000, immutable"
        : "no-store",
      "content-type":
        CONTENT_TYPES[path.extname(found.path)] ?? "application/octet-stream",
    },
    body: found.body,
  } satisfies Reply;
};

/** What the hub knows when it answers a request. */
export interface HubState {
  readonly snapshot: HubSnapshot;
  /** Milliseconds since the epoch. */
  readonly now: number;
  /** Each machine's usage hour by hour, which the page asks for apart from the snapshot. */
  readonly month: Month;
  /** How the hub is set up, which holds no secret. */
  readonly settings: HubSettings;
  /** The skills of each machine, as `newSkillsAsker` keeps them. */
  readonly skillLists: Pick<Kv, "get">;
}

const overTailscale = (
  admitted: Omit<Extract<Ask, { readonly machine: Machine }>, "fields">
) => {
  const { machine } = admitted;

  if (
    TUNNELS.has(admitted.ask) &&
    (machine.tailscale === null || machine.tailscale.ip === "")
  ) {
    return refuse(
      409,
      `${machine.name} has no Tailscale address for a tunnel to reach.`
    );
  }

  return admitted;
};

const lookingUp = (request: HubRequest, pathname: string) => {
  if (pathname === SKILLS_PATH) {
    return skillsAsk(request);
  }

  if (pathname === REPO_PATH) {
    return repoAsk(request);
  }

  if (isPeople(pathname)) {
    return peopleAsk(request);
  }

  if (isInvites(pathname)) {
    return invitesAsk(request);
  }

  if (isAccess(pathname)) {
    return accessAsk(request);
  }

  if (isAgentTokens(pathname)) {
    return agentTokensAsk(request);
  }

  if (isNoticePlaces(pathname)) {
    return noticePlacesAsk(request);
  }

  if (isDotfiles(pathname)) {
    return dotfilesAsk(request);
  }

  if (isSetups(pathname)) {
    return setupsAsk(request);
  }

  return pathname === RECORD_PATH
    ? recordAsk(request)
    : refuse(404, "Nothing is here.");
};

const heldReply = (method: string, pathname: string, hub: HubState) => {
  if (pathname === PROJECTS_PATH) {
    return projectsReply(method, hub.snapshot);
  }

  if (pathname === SETTINGS_PATH) {
    return settingsReply(method, hub.settings);
  }

  return isSkillsOf(pathname)
    ? skillsReply({ method, pathname }, hub.skillLists, hub.snapshot.machines)
    : undefined;
};

const replyOrAsk = (
  request: HubRequest,
  hub: HubState,
  asset: (pathname: string) => Asset | undefined
) => {
  const { method } = request;
  const { pathname } = new URL(request.url, "http://hub");

  if (crossSite(request)) {
    return refuse(403, "This request came from a page on another site.");
  }

  if (!isApi(pathname)) {
    return page(method, pathname, asset);
  }

  if (pathname === LOGIN_PATH) {
    return loginRoute(request);
  }

  const guestAsk = GUEST_ASKS.get(pathname);

  if (guestAsk !== undefined) {
    return guestAsk(request);
  }

  const wanted = machineAction(pathname, method);

  if (wanted?.action !== undefined) {
    const admitted = admit(
      request,
      { name: wanted.name, action: wanted.action },
      hub.snapshot
    );

    if ("status" in admitted) {
      return admitted;
    }

    const reached = overTailscale(admitted);

    if ("status" in reached) {
      return reached;
    }

    return Result.match(fieldsFor(wanted.action, request, admitted.machine), {
      onFailure: (refused) => refused,
      onSuccess: (fields) => ({ ...reached, fields }) satisfies Ask,
    });
  }

  if (!signedIn(request)) {
    return signedOut(request);
  }

  if (wanted !== undefined) {
    return refuse(405, `Use ${wanted.allow}.`, { allow: wanted.allow });
  }

  if (pathname === "/api/logout") {
    return onlyPost;
  }

  if (isCloudflare(pathname)) {
    return cloudflareAsk(request);
  }

  if (pathname === MONTH_PATH) {
    return method === "GET" ? monthReply(hub.month) : onlyGet;
  }

  if (pathname !== "/api/machines") {
    return heldReply(method, pathname, hub) ?? lookingUp(request, pathname);
  }

  if (method !== "GET") {
    return onlyGet;
  }

  return {
    status: 200,
    headers: { ...NO_STORE, "content-type": "application/json; charset=utf-8" },
    body: machinesBody(hub.snapshot, request),
  } satisfies Reply;
};

/**
 * The reply to a request, or what to ask a machine's spoke when only it can answer. Every path
 * under /api/ but `GET /api/login` and those in `GUEST_ASKS` needs a GitHub user the hub gives
 * a role, and nothing that changes something is taken from a page on another site.
 */
export const route = (
  request: HubRequest,
  hub: HubState,
  asset: (pathname: string) => Asset | undefined
) => {
  const answered: Reply | Ask = replyOrAsk(request, hub, asset);

  return answered;
};

const BUILT_PAGE = fileURLToPath(
  new URL("../../../../apps/hub/out", import.meta.url)
);

const current = (sample: Sample) =>
  Effect.gen(function* () {
    const tunnels = yield* loadTunnels;
    const saved = yield* loadCloudflare;

    return {
      ...sample,
      machines: sample.machines.map((m) => ({
        ...m,
        tunnel: tunnelOf(tunnels, m.name),
      })),
      tunnels: madeAt(tunnels),
      cloudflare: Option.match(saved, {
        onNone: () => null,
        onSome: ({ zone, login: { kind } }) => ({ zone, kind }),
      }),
    } satisfies HubSnapshot;
  });

const ASK_LATEST_EVERY = (60 * 60) / SAMPLE_SECONDS;

const setting = (name: string) =>
  Effect.map(Config.option(Config.String(name)), Option.getOrUndefined);

const environment = Effect.gen(function* () {
  return {
    DEVBOX_HUB_NOTIFY: yield* setting("DEVBOX_HUB_NOTIFY"),
    DEVBOX_HUB_NOTIFY_REX: yield* setting("DEVBOX_HUB_NOTIFY_REX"),
    DEVBOX_HUB_NOTIFY_SECRET: yield* setting("DEVBOX_HUB_NOTIFY_SECRET"),
    GITHUB_CLIENT_ID: yield* setting("GITHUB_CLIENT_ID"),
    GITHUB_CLIENT_SECRET: yield* setting("GITHUB_CLIENT_SECRET"),
    HUB_DEPLOY_TOKEN: yield* setting("HUB_DEPLOY_TOKEN"),
    HUB_GITHUB_API_URL: yield* setting("HUB_GITHUB_API_URL"),
    HUB_GITHUB_URL: yield* setting("HUB_GITHUB_URL"),
    HUB_GITHUB_USERS: yield* setting("HUB_GITHUB_USERS"),
    HUB_READ_TOKEN: yield* setting("HUB_READ_TOKEN"),
    HUB_URL: yield* setting("HUB_URL"),
  } satisfies HubEnvironment;
}).pipe(Effect.orDie);

const webhook = (env: HubEnvironment) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const hooked = hookOf(
      env.DEVBOX_HUB_NOTIFY,
      env.DEVBOX_HUB_NOTIFY_SECRET,
      env.DEVBOX_HUB_NOTIFY_REX
    );

    if (Result.isSuccess(hooked)) {
      return hooked.success;
    }

    yield* out.warn(hooked.failure);

    return Option.none<Hook>();
  });

const mcpReaches = (
  snapshot: HubSnapshot,
  context: AskContext,
  asking: () => Option.Option<AskingAgent>
) =>
  reachesOf(Effect.succeed(snapshot), asking, ({ agent, ...asked }) =>
    answer(asked, { ...context, by: Option.some(agent) })
  );

const peerKey = ({ dns, ip }: NonNullable<Known["tailnet"]>) =>
  dns === "" ? `ip:${ip}` : `dns:${dnsKey(dns)}`;

const peerName = (
  machine: Machine,
  names: ReadonlyMap<string, readonly Machine[]>
) => {
  const key = machine.name.toLowerCase();
  const group = names.get(key);

  if (group === undefined || group.length < 2 || machine.tailscale === null) {
    return machine.name;
  }

  const { dns, ip } = machine.tailscale;
  const label = dnsKey(dns).split(".")[0] ?? "";

  if (label === key && !group.some((m) => m.here || m.tailscale === null)) {
    return machine.name;
  }

  if (label !== "" && !names.has(label)) {
    return label;
  }

  return dns || ip || machine.name;
};

const withoutTailnet = (roster: Roster, snapshot: Snapshot) => {
  const offline = fleetSnapshot(
    [],
    DateTime.makeUnsafe(snapshot.generatedAt),
    undefined,
    roster
  ).machines;

  const byEnvironment = new Map(
    offline.flatMap((m) =>
      m.t3 === null ? [] : [[m.t3.environmentId, m] as const]
    )
  );

  const machines = snapshot.machines.map((machine) => {
    if (machine.here || machine.t3 === null) {
      return machine;
    }

    const peer = byEnvironment.get(machine.t3.environmentId);

    return peer === undefined
      ? machine
      : { ...peer, state: machine.state, t3: machine.t3 };
  });

  const shown = new Set(machines.map((m) => m.name.toLowerCase()));

  return {
    roster,
    snapshot: { ...snapshot, machines },
    missing: offline.filter((peer) => !shown.has(peer.name.toLowerCase())),
  };
};

const rememberPeers = (previous: Roster, snapshot: Snapshot) => {
  if (!snapshot.tailscale) {
    return withoutTailnet(previous, snapshot);
  }

  const names = Map.groupBy(snapshot.machines, (m) => m.name.toLowerCase());
  const byAddress = new Map<string, { name: string; known: Known }>();

  for (const [name, known] of Object.entries(previous)) {
    if (known.tailnet !== null && (known.tailnet.dns || known.tailnet.ip)) {
      byAddress.set(peerKey(known.tailnet), { name, known });
    }
  }

  const roster = new Map<string, Known>();

  const machines = snapshot.machines.map((machine) => {
    const { kind, spoke, t3, tailscale } = machine;

    if (tailscale === null || machine.here || kind === "remote") {
      return machine;
    }

    const { dns, ip, os } = tailscale;
    const before = byAddress.get(peerKey(tailscale));
    const known = before?.known.tailnet?.os === os ? before.known : undefined;

    const name =
      before !== undefined && !names.has(before.name.toLowerCase())
        ? before.name
        : peerName(machine, names);

    const direct = t3 !== null && t3.latencyMs !== null ? t3 : null;

    if (spoke !== null || direct !== null) {
      const heard = {
        kind,
        lastHeard: snapshot.generatedAt,
        tailnet: { dns, ip, os },
      };

      const link = direct ?? known?.t3;
      roster.set(
        name,
        link === undefined
          ? heard
          : {
              ...heard,
              t3: { environmentId: link.environmentId, label: link.label },
            }
      );

      return { ...machine, name };
    }

    if (known === undefined) {
      return { ...machine, name };
    }

    roster.set(name, known);

    return { ...machine, name, kind: known.kind, lastHeard: known.lastHeard };
  });

  return {
    snapshot: { ...snapshot, machines },
    roster: Object.fromEntries(roster),
    missing: [],
  };
};

export const hub = Command.make(
  "hub",
  {
    host: Flag.String("host").pipe(
      Flag.withDescription(
        "address to listen on, for example a Tailscale IP; everything under /api/ needs a GitHub sign-in (default 127.0.0.1)"
      ),
      Flag.withSchema(BindHost),
      Flag.withDefault("127.0.0.1")
    ),
    port: portFlag("port", "port to listen on (default 3780)").pipe(
      Flag.withDefault(3780)
    ),
    ui: Flag.String("ui").pipe(
      Flag.withDescription(
        "directory of the built page (default apps/hub/out in this checkout)"
      ),
      Flag.withDefault(BUILT_PAGE)
    ),
    ...snapshotFlags,
  },
  ({ host, port, ui, t3, t3Port, spokePort }) =>
    Effect.gen(function* () {
      const out = yield* Output;
      const store = yield* HubStore;
      const { home } = yield* Locations;
      const secrets = yield* hubSecrets(home);
      const context = yield* Effect.context<Http | HubStore>();
      const tunnels = yield* Semaphore.make(1);
      const env = yield* environment;
      const hook = yield* webhook(env);
      const database = databaseIn(databaseFile(home));
      const { sql } = database;
      const { people, signIn, trouble } = membersIn(database, env);
      const gate = gateOf(signIn, people);

      if (Option.isSome(trouble)) {
        yield* out.warn(trouble.value);
      }

      const agentTokens = agentTokensIn(sql, Date.now);
      const noticePlaces = noticePlacesIn(sql, Option.some(PLAIN));
      const dotfiles = dotfilesIn(database, Option.some(NOT_SEALED));

      const settings = settingsOf(env, "machine");
      const record = recordIn(database);
      const skillLists = skillListsIn(database);
      const skillsOf = newSkillsAsker(skillLists, Date.now);

      const give = newGiver({
        people,
        record,
        skillLists,
        atomically: database.atomically,
        now: Date.now,
        setups: dotfiles.setups,
        send: toSpoke(secrets, spokePort),
      });

      const savedText = yield* store.get("hub");

      const resumedAt = (at: number) => {
        const resumed: Kept = Option.getOrElse(
          Option.flatMap(savedText, (text) =>
            readIn(text, at - SAMPLE_MS, HISTORY_LIMIT)
          ),
          () => ({})
        );

        return resumed;
      };

      let kept: Kept = {};
      let sampledAt: number | null = null;
      let firstAt = 0;
      let taken = 0;
      let newest: Sample["latest"] = { t3: null, t3os: null };
      let sendFailed = false;

      const send = (to: Hook, notices: readonly Notice[]) =>
        Effect.gen(function* () {
          const failed = !(yield* notify(to, notices));

          if (failed && !sendFailed) {
            yield* out.warn("a notification could not be sent");
          }

          sendFailed = failed;
        });

      const tell = (notices: readonly Notice[]) =>
        Effect.gen(function* () {
          if (!(yield* tellPlaces(noticePlaces, notices))) {
            yield* out.warn(NOT_READ);
          }
        });

      const askSkills = (machine: Machine, rev: string | null | undefined) =>
        rev === undefined || machine.spoke !== "trusted"
          ? Effect.void
          : skillsOf({
              rev,
              name: machine.name,
              ask: (fields) =>
                Effect.map(
                  tellSpoke(
                    machine,
                    "skills",
                    fields,
                    secrets,
                    spokePort,
                    PAGE_MS
                  ),
                  ({ answered }) => answered
                ),
              isKept: () => true,
            }).pipe(Effect.catch((error) => out.warn(error)));

      const sample = (count: number) =>
        Effect.gen(function* () {
          const observed = yield* takeSnapshot({
            home,
            t3,
            t3Port,
            spokePort,
            hubKey: secrets.fingerprint,
          });

          if (count % ASK_LATEST_EVERY === 0) {
            const [t3Code, t3os] = yield* Effect.all([latestT3, latestT3os], {
              concurrency: 2,
            });

            newest = {
              t3: Option.getOrElse(t3Code, () => newest.t3),
              t3os: Option.getOrElse(t3os, () => newest.t3os),
            };
          }

          const at = Date.parse(observed.generatedAt);

          const before =
            sampledAt === null
              ? resumedAt(at)
              : caughtUp(kept, sampledAt, at, HISTORY_LIMIT);

          const { snapshot, roster, missing } = rememberPeers(
            before.roster ?? {},
            observed
          );

          const { kept: saved, notices } = nextKept(before, snapshot, roster);

          kept = saved;
          firstAt ||= at;
          taken += 1 + missedBetween(sampledAt ?? at, at);
          sampledAt = at;
          yield* store
            .put("hub", serialize(saved, snapshot.generatedAt))
            .pipe(Effect.ignore);

          if (Option.isSome(hook) && notices.length > 0) {
            yield* Effect.forkScoped(send(hook.value, notices));
          }

          if (notices.length > 0) {
            yield* Effect.forkScoped(tell(notices));
          }

          const machines = [...snapshot.machines, ...missing];

          yield* Effect.ignore(
            Effect.try(() => {
              writeCleared(
                record,
                (name) => machines.find((m) => m.name === name)?.storage,
                at
              );
            })
          );

          yield* Effect.ignore(
            Effect.try(() => {
              dotfiles.setups.waits.expire(at);
            })
          );

          yield* Effect.ignore(
            Effect.try(() => {
              dropOtherSkills(
                skillLists,
                machines.flatMap(({ name, spoke }) =>
                  spoke === "untrusted" ? [] : [name]
                )
              );
            })
          );
          yield* Effect.forEach(machines, (machine) =>
            Effect.forkScoped(
              Effect.andThen(
                askSkills(machine, machine.skills?.rev),
                give
                  .look({ name: machine.name, machines: () => machines })
                  .pipe(Effect.catch((error) => out.warn(error)))
              )
            )
          );

          return {
            ...snapshot,
            machines,
            history: marked(saved.history, firstAt, taken),
            latest: newest,
            key: secrets.key,
            looping: loopingOf(saved.units),
            backupTroubles: backupTroublesOf(saved.backups),
            projectTroubles: projectTroublesOf(saved.projects),
            outages: outagesOf(saved.outages, saved.watch, machines),
            watched: watchedOf(saved.watched, machines),
          } satisfies Sample;
        });

      let latest = yield* sample(0);
      const asset = assetsIn(ui);

      const serve = (req: IncomingMessage, res: ServerResponse) => {
        const respond = (reply: Reply) => {
          res.writeHead(reply.status, reply.headers);
          res.end(reply.body);
        };

        const url = req.url ?? "/";
        const method = req.method ?? "GET";
        const { pathname } = new URL(url, "http://hub");

        const limit = bodyLimitOf(method, pathname);

        const unread =
          limit === undefined ||
          bringsDotfiles({ method, url }) ||
          (pathname === MCP_PATH &&
            !opensMcp(
              { headers: { authorization: header(req, "authorization") } },
              agentTokens
            ));

        if (method !== "GET" && unread) {
          res.setHeader("connection", "close");
        }

        const body = unread ? Promise.resolve("") : readBody(req, limit);

        const state = current(latest);

        const replied = Effect.gen(function* () {
          const [text, snapshot] = yield* Effect.all(
            [Effect.promise(async () => await body), state],
            { concurrency: "unbounded" }
          );

          const gated = yield* Effect.promise(
            async () =>
              await gate({
                method,
                url,
                headers: {
                  authorization: header(req, "authorization"),
                  cookie: header(req, "cookie"),
                  origin: header(req, "origin"),
                  host: header(req, "host"),
                  "x-forwarded-host": header(req, "x-forwarded-host"),
                  "content-type": header(req, "content-type"),
                  "mcp-protocol-version": header(req, "mcp-protocol-version"),
                },
                body: text,
              })
          );

          if (gated instanceof Response) {
            return gated;
          }

          const asked = yield* Effect.promise(
            async () =>
              await withDotfiles(
                gated,
                async () => await readBody(req, limit ?? 0)
              )
          );

          const asking: AskContext = {
            secrets,
            spokePort,
            t3Port,
            tunnels,
            record,
            people,
            agentTokens,
            noticePlaces,
            dotfiles,
            give,
            skillLists,
            atomically: database.atomically,
            listSkills: (machine) => askSkills(machine, null),
            github: signIn,
            machines: snapshot.machines,
            by: askerOf(gated.caller),
          };

          if (isMcp(gated)) {
            return yield* answerMcp(gated, agentTokens, (agent) =>
              mcpReaches(snapshot, asking, agent)
            );
          }

          const now = Date.now();

          const routed = route(
            asked,
            {
              now,
              snapshot,
              settings,
              skillLists,
              month: kept.month ?? emptyMonth(now),
            },
            asset
          );

          if ("status" in routed) {
            return routed;
          }

          return yield* answer(routed, asking);
        });

        const logged = Effect.tapCause(replied, (cause) => {
          const failure = Cause.squash(cause);

          return out.warn(
            `the hub failed on ${method} ${pathname}: ${failure instanceof Error ? placeOf(failure) : "no error"}`
          );
        });

        Effect.runCallbackWith(context)(logged, {
          onExit: (exit) => {
            if (Exit.isFailure(exit)) {
              respond(refuse(500, failedOn(method)));
            } else if (exit.value instanceof Response) {
              void sendResponse(res, exit.value);
            } else {
              respond(exit.value);
            }
          },
        });
      };

      yield* listen(host, port, serve, ANSWER_HEADERS);
      yield* out.log(
        `hub: ${origin(host, port)}/ and /api/machines, checking every ${SAMPLE_SECONDS}s`
      );
      let count = 0;

      return yield* Effect.suspend(() => {
        count += 1;

        return sample(count);
      }).pipe(
        Effect.map((next) => {
          latest = next;
        }),
        Effect.repeat(Schedule.fixed(`${SAMPLE_SECONDS} seconds`)),
        Effect.delay(`${SAMPLE_SECONDS} seconds`)
      );
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Serve the hub page and your machines as JSON at /api/machines, refreshed every minute"
  ),
  Command.withSubcommands([keyCommand, cloudflareCommand])
);
