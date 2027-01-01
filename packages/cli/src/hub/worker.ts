import type {
  DurableObjectNamespace,
  DurableObjectState,
  Request as WorkerRequest,
  WebSocket as WorkerSocket,
  WebSocketPair as WorkerSocketPair,
} from "@cloudflare/workers-types";
import { Http } from "@devbox/machine/http.ts";
import { MAX_SETUP_BYTES } from "@devbox/machine/setup.ts";
import { Effect, Option, Result, Schema, Semaphore } from "effect";

import { isAccess, MAX_ACCESS_BYTES } from "./access-ask.ts";
import {
  agentTokensIn,
  isAgentTokens,
  MAX_AGENT_TOKENS_BYTES,
} from "./agent-tokens.ts";
import type { AgentTokens } from "./agent-tokens.ts";
import { answerRequest, heard, MAX_BODY_BYTES, TOO_LONG_FRAME } from "./api.ts";
import type { Edge } from "./api.ts";
import { writeCleared } from "./cleared.ts";
import { CLOUDFLARE_PATH, MAX_CLOUDFLARE_BYTES } from "./cloudflare-ask.ts";
import {
  bringsDotfiles,
  isDotfiles,
  maxDotfilesBytes,
  withDotfiles,
} from "./dotfiles-ask.ts";
import { dotfilesIn } from "./dotfiles-store.ts";
import { listsOnce, stillJoined } from "./enroll.ts";
import type { Kv } from "./enroll.ts";
import { gateOf, responseOf } from "./github.ts";
import type { Gate } from "./github.ts";
import { ANSWER_HEADERS } from "./headers.ts";
import { isInvites, MAX_INVITES_BYTES } from "./invite-ask.ts";
import { askLatestT3, askLatestT3os } from "./latest.ts";
import type { Received } from "./login.ts";
import { isMcp, MAX_MCP_BYTES, opensMcp } from "./mcp.ts";
import { isNoticePlaces, MAX_NOTICE_PLACES_BYTES } from "./notice-place-ask.ts";
import {
  noticePlacesIn,
  NOT_READ,
  tellPlaces,
  vaultOf,
} from "./notice-places.ts";
import type { NoticePlaces } from "./notice-places.ts";
import { hookOf, notify } from "./notify.ts";
import { membersIn } from "./people.ts";
import { recordIn } from "./record.ts";
import type { HubDatabase } from "./record.ts";
import { Calls, signerOf, tell as tellMachine } from "./relay.ts";
import {
  Attachment,
  keepHalf,
  keepHost,
  keepPeers,
  nextSampleAt,
  passOverHalf,
  passOverHost,
  servedNow,
  storageOf,
  tick,
} from "./sample.ts";
import { sealerOf } from "./sealed.ts";
import { settingsOf } from "./settings.ts";
import { newGiver } from "./setup-give.ts";
import { overSocket } from "./setup-send.ts";
import { isSetups } from "./setups-ask.ts";
import { newSkillsAsker, PAGE_MS } from "./skill-lists.ts";
import type { Notice } from "./watch.ts";

/** What the hub uses of a socket a machine holds. */
export type HubSocket = Pick<
  WorkerSocket,
  | "close"
  | "deserializeAttachment"
  | "readyState"
  | "send"
  | "serializeAttachment"
>;

type Stored = string | number | boolean | object;

/** What the hub uses of its Durable Object. */
export interface HubState extends Pick<
  DurableObjectState,
  "blockConcurrencyWhile" | "waitUntil"
> {
  readonly storage: {
    readonly kv: {
      readonly get: (key: string) => Stored | undefined;
      readonly put: (key: string, value: string) => void;
      readonly delete: (key: string) => void;
      readonly list: (options: {
        readonly prefix: string;
      }) => Iterable<[string, Stored]>;
    };
    readonly sql: {
      readonly exec: (
        statement: string,
        ...values: readonly (string | number | null)[]
      ) => { readonly toArray: () => object[] };
    };
    readonly getAlarm: () => Promise<number | null>;
    readonly setAlarm: (at: number) => Promise<void>;
    /** Runs `write`, keeping every write it makes or, when it throws, none of them. */
    readonly transactionSync: <A>(write: () => A) => A;
  };
  readonly acceptWebSocket: (socket: HubSocket, tags: string[]) => void;
  readonly getWebSockets: (tag?: string) => readonly HubSocket[];
}

type HubAsked = Pick<WorkerRequest, "method" | "url"> & {
  readonly body: AsyncIterable<Uint8Array> | null;
  readonly headers: Pick<WorkerRequest["headers"], "get">;
};

export interface HubEnv {
  readonly HUB_KEY?: string;
  readonly HUB_STORE_KEY?: string;
  /** Opens nothing. The page tells whoever still has it set. */
  readonly HUB_READ_TOKEN?: string;
  /** As `HUB_READ_TOKEN`. */
  readonly HUB_DEPLOY_TOKEN?: string;
  readonly DEVBOX_HUB_NOTIFY?: string;
  readonly DEVBOX_HUB_NOTIFY_SECRET?: string;
  readonly DEVBOX_HUB_NOTIFY_REX?: string;
  readonly HUB_GITHUB_USERS?: string;
  readonly GITHUB_CLIENT_ID?: string;
  readonly GITHUB_CLIENT_SECRET?: string;
  readonly HUB_URL?: string;
  readonly HUB_GITHUB_URL?: string;
  readonly HUB_GITHUB_API_URL?: string;
  /** Where the hub reads the newest T3 Code, npm's registry when unset. The smoke sets a fake. */
  readonly HUB_T3_REGISTRY?: string;
  /** Where the hub reads the newest t3os, GitHub's API when unset. The smoke sets a fake. */
  readonly HUB_T3OS_RELEASES?: string;
}

declare global {
  var WebSocketPair: typeof WorkerSocketPair;

  interface ResponseInit {
    webSocket?: WorkerSocket | null;
  }
}

const tagOf = (name: string) => name.toLowerCase();

const limitOf = (request: HubAsked) => {
  if (isMcp(request)) {
    return MAX_MCP_BYTES;
  }

  const { pathname } = new URL(request.url);

  if (isAgentTokens(pathname)) {
    return MAX_AGENT_TOKENS_BYTES;
  }

  if (isNoticePlaces(pathname)) {
    return MAX_NOTICE_PLACES_BYTES;
  }

  if (isDotfiles(pathname)) {
    return maxDotfilesBytes(request.method, pathname);
  }

  if (isSetups(pathname)) {
    return MAX_SETUP_BYTES;
  }

  if (isInvites(pathname)) {
    return MAX_INVITES_BYTES;
  }

  if (isAccess(pathname)) {
    return MAX_ACCESS_BYTES;
  }

  return pathname === CLOUDFLARE_PATH ? MAX_CLOUDFLARE_BYTES : MAX_BODY_BYTES;
};

const bodyOf = async (request: HubAsked) => {
  if (request.method === "GET" || request.body === null) {
    return "";
  }

  const limit = limitOf(request);

  if (Number(request.headers.get("content-length") ?? "0") > limit) {
    return null;
  }

  const chunks: Uint8Array[] = [];
  let bytes = 0;

  for await (const chunk of request.body) {
    bytes += chunk.length;

    if (bytes > limit) {
      return null;
    }

    chunks.push(chunk);
  }

  return new TextDecoder().decode(Buffer.concat(chunks));
};

const read = async (request: HubAsked, tokens: AgentTokens) => {
  const header = (name: string) => request.headers.get(name) ?? undefined;

  const unread =
    bringsDotfiles(request) ||
    (isMcp(request) &&
      !opensMcp(
        { headers: { authorization: header("authorization") } },
        tokens
      ));

  return {
    method: request.method,
    url: request.url,
    headers: {
      authorization: header("authorization"),
      cookie: header("cookie"),
      origin: header("origin"),
      host: header("host"),
      upgrade: header("upgrade"),
      "content-type": header("content-type"),
      "mcp-protocol-version": header("mcp-protocol-version"),
    },
    body: unread ? "" : await bodyOf(request),
  } satisfies Received;
};

const textOf = Schema.decodeUnknownOption(Schema.String);

const kvOf = (state: HubState) => {
  const { kv } = state.storage;

  const text: Kv = {
    get: (key) => Option.getOrUndefined(textOf(kv.get(key))),
    put: (key, value) => {
      kv.put(key, value);
    },
    delete: (key) => {
      kv.delete(key);
    },
    list: (prefix) =>
      [...kv.list({ prefix })].flatMap(([key, value]) =>
        Option.toArray(Option.map(textOf(value), (t) => [key, t] as const))
      ),
  };

  return text;
};

// WARNING: Workers list a socket the hub closed, and deliver what it sends, until its machine answers.
const isOpen = (socket: HubSocket) => socket.readyState === WebSocket.OPEN;

const attachmentOf = (socket: HubSocket) =>
  Schema.decodeUnknownOption(Attachment)(socket.deserializeAttachment());

const keepOn = (socket: HubSocket, attachment: Attachment) => {
  try {
    socket.serializeAttachment(attachment);

    return true;
  } catch {
    return false;
  }
};

const UNSAVED = "unsaved";

const TELL_AGAIN_MS = 24 * 60 * 60 * 1000;

const unsavedAt = (kv: Kv) => {
  const text = kv.get(UNSAVED);

  if (text === undefined) {
    return null;
  }

  const told = Number(text);

  return Number.isSafeInteger(told) ? told : null;
};

const sent = async (env: HubEnv, notices: readonly Notice[]) => {
  const hooked = hookOf(
    env.DEVBOX_HUB_NOTIFY,
    env.DEVBOX_HUB_NOTIFY_SECRET,
    env.DEVBOX_HUB_NOTIFY_REX
  );

  if (Result.isFailure(hooked)) {
    console.warn(hooked.failure);

    return;
  }

  if (Option.isNone(hooked.success)) {
    return;
  }

  const all = await Effect.runPromise(
    notify(hooked.success.value, notices).pipe(Effect.provide(Http.layer))
  );

  if (!all) {
    console.warn("a notification could not be sent");
  }
};

const tell = async (
  env: HubEnv,
  places: NoticePlaces,
  notices: readonly Notice[]
) => {
  await sent(env, notices);

  const isRead = await Effect.runPromise(
    tellPlaces(places, notices).pipe(Effect.provide(Http.layer))
  );

  if (!isRead) {
    console.warn(NOT_READ);
  }
};

/** The one hub, which holds all that the hub on Cloudflare keeps. */
export class Hub {
  readonly #state: HubState;
  readonly #env: HubEnv;
  readonly #kv: Kv;
  readonly #atomically: HubDatabase["atomically"];
  readonly #calls = new Calls();
  readonly #edge: Edge;
  readonly #gate: Gate;
  readonly #now: () => number;
  readonly #skillsOf: ReturnType<typeof newSkillsAsker>;
  #toldUnsaved: number | null = null;

  constructor(state: HubState, env: HubEnv, now: () => number = Date.now) {
    this.#state = state;
    this.#now = now;
    this.#env = env;
    const { kv, reread } = listsOnce(kvOf(state));
    this.#kv = kv;
    this.#skillsOf = newSkillsAsker(kv, now);
    this.#atomically = (write) => {
      try {
        return state.storage.transactionSync(write);
      } catch (error) {
        reread();

        throw error;
      }
    };

    const database: HubDatabase = {
      sql: (statement, ...values) =>
        state.storage.sql.exec(statement, ...values).toArray(),
      atomically: this.#atomically,
    };

    const { sql } = database;
    const { people, signIn, trouble } = membersIn(database, env);

    if (Option.isSome(trouble)) {
      console.warn(trouble.value);
    }

    const sealer = sealerOf(env.HUB_STORE_KEY);
    const signer = Option.getOrNull(signerOf(env.HUB_KEY));
    const dotfiles = dotfilesIn(database, sealer);
    const record = recordIn(database);
    this.#gate = gateOf(signIn, people);
    this.#edge = {
      noticePlaces: noticePlacesIn(sql, vaultOf(sealer)),
      tokens: agentTokensIn(sql, now),
      settings: settingsOf(env, "cloudflare"),
      kv: this.#kv,
      atomically: database.atomically,
      attachments: () => this.#attachments(),
      calls: this.#calls,
      linesOf: (name) => this.#open(tagOf(name)),
      listSkills: (name) =>
        Effect.promise(async () => {
          await this.#listSkills(name);
        }),
      close: (name) => {
        for (const socket of this.#open(tagOf(name))) {
          this.#end(socket, 1000, "This machine left the hub.");
        }
      },
      give: newGiver({
        atomically: database.atomically,
        setups: dotfiles.setups,
        skillLists: kv,
        send: overSocket(
          () => this.#calls,
          (name) => this.#open(tagOf(name)),
          signer,
          now
        ),
        now,
        people,
        record,
      }),
      github: signIn,
      tunnels: Semaphore.makeUnsafe(1),
      record,
      dotfiles,
      people,
      sealer,
      signer,
      now,
    };
    this.#toldUnsaved = this.#read(() => unsavedAt(this.#kv), null);
    void state.blockConcurrencyWhile(async () => {
      await this.#keepAlarm();
    });
  }

  #read<A>(ask: () => A, nothing: A) {
    try {
      return ask();
    } catch (error) {
      console.error(`the hub could not read its storage: ${String(error)}`);

      return nothing;
    }
  }

  #stored(write: () => void) {
    try {
      write();
    } catch (error) {
      console.error(`the hub could not write to its storage: ${String(error)}`);
    }
  }

  async #setNext(now: number) {
    try {
      await this.#state.storage.setAlarm(nextSampleAt(now));

      return null;
    } catch (error) {
      return new Error("The hub could not set its next check.", {
        cause: error,
      });
    }
  }

  async #keepAlarm() {
    try {
      if ((await this.#state.storage.getAlarm()) === null) {
        await this.#state.storage.setAlarm(nextSampleAt(this.#now()));
      }
    } catch (error) {
      console.error(`the hub could not set its next check: ${String(error)}`);
    }
  }

  #open(tag?: string) {
    return this.#state.getWebSockets(tag).filter(isOpen);
  }

  #attachments() {
    return stillJoined(
      this.#kv,
      this.#open().flatMap((socket) => Option.toArray(attachmentOf(socket)))
    );
  }

  async fetch(request: HubAsked) {
    const response = await this.#answer(request);

    for (const [name, value] of Object.entries(ANSWER_HEADERS)) {
      response.headers.set(name, value);
    }

    return response;
  }

  async #answer(request: HubAsked) {
    const gated = await this.#gate(await read(request, this.#edge.tokens));

    if (gated instanceof Response) {
      return gated;
    }

    const asked = await withDotfiles(gated, async () => await bodyOf(request));

    const answered = await Effect.runPromise(
      answerRequest(asked, this.#edge).pipe(Effect.provide(Http.layer))
    );

    return "accept" in answered
      ? this.#accept(answered.accept)
      : responseOf(answered);
  }

  #accept(name: string) {
    for (const older of this.#open(tagOf(name))) {
      this.#end(older, 4000, "A newer connection took this machine's place.");
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.#state.acceptWebSocket(server, [tagOf(name)]);
    server.serializeAttachment({ name, latest: null } satisfies Attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: HubSocket, frame: string | ArrayBuffer) {
    if (!isOpen(socket)) {
      return;
    }

    const attachment = attachmentOf(socket);

    if (Option.isNone(attachment)) {
      this.#end(socket, 1011, "The hub lost track of this socket.");

      return;
    }

    if (frame instanceof ArrayBuffer) {
      this.#end(socket, 1003, "Send text frames.");

      return;
    }

    const meant = heard(attachment.value, frame, this.#now());

    if (meant.kind === "report") {
      if (keepOn(socket, meant.attachment)) {
        this.#stored(() => {
          keepPeers(this.#kv, meant.peers, this.#now());
        });
        this.#state.waitUntil(this.#keepAlarm());
        socket.send(meant.reply);

        const report = meant.attachment.latest?.report;

        const asked = this.#askSkills(
          socket,
          meant.attachment,
          report?.skills?.rev
        );

        if (report?.workspace === undefined) {
          this.#giveAfter(asked, meant.attachment.name);
        }
      } else {
        this.#end(socket, TOO_LONG_FRAME.code, TOO_LONG_FRAME.reason);
      }
    } else if (meant.kind === "host") {
      this.#stored(() => {
        keepHost(this.#kv, attachment.value.name, meant.host, meant.receivedAt);
      });
    } else if (meant.kind === "host-passed-over") {
      this.#stored(() => {
        passOverHost(this.#kv, attachment.value.name, meant.receivedAt);
      });
    } else if (meant.kind === "half") {
      this.#stored(() => {
        keepHalf(this.#kv, attachment.value.name, meant.half, meant.receivedAt);
      });
      this.#giveAfter(
        this.#askSkills(socket, attachment.value, meant.half.skills?.rev),
        attachment.value.name
      );
    } else if (meant.kind === "half-passed-over") {
      this.#stored(() => {
        passOverHalf(this.#kv, attachment.value.name, meant.why);
      });
    } else if (meant.kind === "answer") {
      this.#calls.answer(socket, meant.answer);
    } else if (meant.kind === "refused") {
      this.#end(socket, meant.code, meant.reason);
    }
  }

  async #listSkills(name: string) {
    const [socket] = this.#open(tagOf(name));

    const attachment = Option.flatMap(
      Option.fromUndefinedOr(socket),
      attachmentOf
    );

    if (socket !== undefined && Option.isSome(attachment)) {
      await this.#askSkills(socket, attachment.value, null);
    }
  }

  async #askSkills(
    socket: HubSocket,
    { latest, name }: Attachment,
    rev: string | null | undefined
  ) {
    const { signer } = this.#edge;

    if (
      rev === undefined ||
      signer === null ||
      latest?.report.trusts.includes(signer.fingerprint) !== true
    ) {
      return;
    }

    const asked = this.#skillsOf({
      name,
      rev,
      ask: (fields) =>
        Effect.map(
          Effect.promise(
            async () =>
              await tellMachine(
                this.#calls,
                () => [socket],
                { name, fields, signer, action: "skills", timeoutMs: PAGE_MS },
                this.#now
              )
          ),
          (asking) =>
            asking.kind === "answered" ? asking.answer : Option.none()
        ),
      isKept: () => stillJoined(this.#kv, [{ name }]).length > 0,
    });

    const kept = Effect.runPromise(
      asked.pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            console.error(error);
          })
        )
      )
    );

    this.#state.waitUntil(kept);
    await kept;
  }

  #giveAfter(asked: Promise<void>, name: string) {
    const { attachments, give, kv, now, signer } = this.#edge;

    const given = async () => {
      await asked;
      await Effect.runPromise(
        give
          .look({
            name,
            machines: () =>
              servedNow(kv, attachments(), now(), signer).machines,
          })
          .pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                console.error(error);
              })
            )
          )
      );
    };

    this.#state.waitUntil(given());
  }

  #end(socket: HubSocket, code: number, reason: string) {
    this.#calls.drop(socket);
    socket.close(code, reason);
  }

  webSocketClose(socket: HubSocket) {
    this.#calls.drop(socket);
  }

  webSocketError(socket: HubSocket) {
    this.#calls.drop(socket);
  }

  #checked(now: number) {
    try {
      const notices = this.#atomically(() =>
        tick(this.#kv, this.#attachments(), now)
      );

      this.#keptUp(now);

      return notices;
    } catch (error) {
      console.error(`the hub could not save its checks: ${String(error)}`);

      return this.#tellUnsaved(now);
    }
  }

  #keptUp(now: number) {
    const told = this.#toldUnsaved;

    if (told === null || now - told < TELL_AGAIN_MS) {
      return;
    }

    this.#toldUnsaved = null;
    this.#stored(() => {
      this.#kv.delete(UNSAVED);
    });
  }

  #tellUnsaved(now: number) {
    if (this.#toldUnsaved !== null) {
      return [];
    }

    this.#toldUnsaved = now;
    this.#stored(() => {
      this.#kv.put(UNSAVED, String(now));
    });

    return [
      { kind: "unsaved", at: new Date(now).toISOString() } satisfies Notice,
    ];
  }

  /**
   * Sets the next check, then takes this one, which goes on whether or not the next was set. When
   * it was not, this ends with an error, since Cloudflare rings again only an alarm that throws.
   */
  async alarm() {
    const now = this.#now();
    const unset = await this.#setNext(now);

    const notices = this.#checked(now);

    this.#read(() => {
      writeCleared(this.#edge.record, (name) => storageOf(this.#kv, name), now);
    }, null);

    this.#stored(() => {
      this.#edge.dotfiles.setups.waits.expire(now);
    });

    if (notices.length > 0) {
      this.#state.waitUntil(tell(this.#env, this.#edge.noticePlaces, notices));
    }

    try {
      await Effect.runPromise(
        Effect.all(
          [
            askLatestT3(this.#kv, now, this.#env.HUB_T3_REGISTRY),
            askLatestT3os(this.#kv, now, this.#env.HUB_T3OS_RELEASES),
          ],
          { concurrency: 2 }
        ).pipe(Effect.provide(Http.layer))
      );
    } catch (error) {
      console.error(
        `the hub could not read the newest T3 Code and t3os: ${String(error)}`
      );
    }

    if (unset !== null) {
      throw unset;
    }
  }
}

interface Env extends HubEnv {
  readonly HUB: DurableObjectNamespace;
}

export default {
  fetch: async (request: WorkerRequest, env: Env) =>
    await env.HUB.get(env.HUB.idFromName("hub")).fetch(request),
};
