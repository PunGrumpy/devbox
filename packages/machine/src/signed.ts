import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  sign,
  timingSafeEqual,
  verify,
} from "node:crypto";
import type { KeyObject } from "node:crypto";

import { Clock, Effect, Option, Schema } from "effect";

export const WINDOW_MS = 60_000;

const isRawKey = (text: string) =>
  /^[A-Za-z0-9_-]{43}$/u.test(text) &&
  Buffer.from(text, "base64url").toString("base64url") === text;

/** An Ed25519 public key, its 32 raw bytes in base64url. */
export const PublicKey = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter(isRawKey, {
      message: "expected a hub key, the line `devbox hub key` prints",
    })
  )
);

/** The base64url SHA-256 of a key's raw bytes. */
export const fingerprint = (publicKey: string) =>
  createHash("sha256")
    .update(Buffer.from(publicKey, "base64url"))
    .digest("base64url");

export const publicKeyOf = (privateKey: KeyObject) =>
  String(createPublicKey(privateKey).export({ format: "jwk" }).x);

const RANDOM_BYTES = 18;

export const newNonce = () => randomBytes(RANDOM_BYTES).toString("base64url");

/**
 * What a spoke answers, with 409, when a run a hub asked for already goes on its machine: a devbox
 * up, or an install on another machine. The words stay as older hubs match them.
 */
export const ALREADY_RUNNING = "devbox up is already running here";

/** What a spoke answers, with 409, when no devbox up recorded how to run again. */
export const NOT_RECORDED =
  "devbox up has not recorded how it set this machine up";

/** What a spoke answers, with 500, when it could not write a run down or start it, so nothing ran. */
export const RUN_NOT_STARTED =
  "this machine could not start it, so nothing ran";

/** What a spoke answers, with 404, to a read of a run it has no log of. Older spokes say the same. */
export const NO_SUCH_RUN = "this spoke recorded no run with that id";

/** What a spoke answers, with 403, to a key it does not trust, as after that hub's leave. */
export const NOT_TRUSTED = "this spoke does not trust that key";

/** What a spoke answers, with 403, to a request signed more than `WINDOW_MS` from its own clock. */
export const NOT_IN_TIME = "the request is too old or too new";

export const KEY_HEADER = "x-devbox-key";
export const SIGNATURE_HEADER = "x-devbox-signature";

export interface Signed {
  readonly body: string;
  readonly headers: Readonly<
    Record<typeof KEY_HEADER | typeof SIGNATURE_HEADER, string>
  >;
}

/** How long a spoke gives `devbox pair` to print a pairing link. */
export const PAIR_MS = 25_000;

/**
 * What a hub may ask root to do on a machine that runs devboxd: restart a service, reboot, install
 * security updates, read a unit's journal, set up or change a project, remove one, deploy one the
 * machine holds or roll it back, read a project's log, write or remove one of its secrets, back its
 * data up, make or update a database, dump one or restore a dump, remove one, and tell what the machine
 * is connected to. A machine does only those its own daemon.json allows.
 */
export const ROOT_OPS = [
  "restart-unit",
  "reboot",
  "updates",
  "journal",
  "project",
  "remove-project",
  "deploy",
  "project-log",
  "project-secret",
  "backup-project",
  "database",
  "backup-database",
  "remove-database",
  "connections",
] as const;

export type RootOp = (typeof ROOT_OPS)[number];

export const isRootOp = (asked: string): asked is RootOp =>
  ROOT_OPS.some((op) => op === asked);

/** What devboxd answers, with 404, to a signed request for anything its table of ops does not hold. */
export const notDone = (asked: string) => `devboxd does not do ${asked}`;

/** What devboxd answers, with 403, to an op its machine's daemon.json does not allow. */
export const notAllowed = (op: string) => `this machine does not allow ${op}`;

/** What a machine answers, with 503, when it is at work on as many requests as it takes at once. */
export const BUSY =
  "this machine is at work on as many requests as it takes at once";

/** What devboxd answers, with 429, to a hub that asked for more in a minute than it takes. */
export const ASKED_TOO_OFTEN =
  "this hub asked for more in a minute than devboxd takes, so devboxd did nothing";

/** What devboxd answers, with 500, when it cannot write an op's line to its action log. */
export const LOG_UNWRITTEN =
  "devboxd could not write its action log, so it ran nothing";

/**
 * What devboxd answers, with 409, to a restart of a unit it does not see running a process or
 * failed: one that is stopped, starting, reloading or stopping, active with no process, unknown to
 * systemd, or whose state, sub-state or type it could not read.
 */
export const notRunning = (unit: string) =>
  `devboxd does not see ${unit} running a process or failed, and it restarts only a service that runs one or that failed`;

/** What devboxd answers, with 409, to a restart of a oneshot unit, in any state. */
export const oneshotRefused = (unit: string) =>
  `${unit} is a one-off job, Type=oneshot, and a hub restarts services and runs no one-off jobs`;

const forAnyUnit = (says: (unit: string) => string) => (error: string) =>
  error.split(" ").some((word) => error === says(word));

/** Whether `error` is what `notRunning` says, for any unit. */
export const isNotRunning = forAnyUnit(notRunning);

/** Whether `error` is what `oneshotRefused` says, for any unit. */
export const isOneshotRefused = forAnyUnit(oneshotRefused);

/** What devboxd answers, with 504, when systemctl did not finish a restart in the time it gives it. */
export const RESTART_UNFINISHED =
  "systemctl did not finish the restart in time, and systemd may still be working on it";

/** What devboxd answers, with 409, to security updates while the last ones still run. */
export const UPDATES_RUNNING = "security updates already run on this machine";

/** What devboxd answers, with 409, to security updates on apt without unattended-upgrade. */
export const NO_UNATTENDED =
  "unattended-upgrade is not installed, so devboxd installs no security updates here";

/** What devboxd answers, with 409, to security updates on a machine with neither apt nor dnf. */
export const NO_PACKAGE_MANAGER =
  "this machine has neither apt nor dnf, so devboxd installs no security updates here";

/**
 * The entry in daemon.json's `ops` that lets a hub ask a machine's workspace for any request that is
 * not one of `WORKSPACE_READS`. On a machine whose workspace user has passwordless sudo, such a
 * request is root, so `enroll` writes it only when asked.
 */
export const WORKSPACE_ENTRY = "workspace";

/** The workspace requests devboxd forwards without `WORKSPACE_ENTRY` in `ops`: they read and change nothing. */
export const WORKSPACE_READS = ["log", "board", "skills"] as const;

/**
 * What devboxd answers, with 409, on a machine whose daemon.json names no workspace, to a request
 * it does not take itself: a workspace request, or a root op newer than this devboxd.
 */
export const NO_WORKSPACE =
  "this machine names no workspace user, and devboxd does not do that itself";

/**
 * What devboxd answers, with 403, to a workspace request that is not a read, while `ops` lacks
 * `WORKSPACE_ENTRY`. The words stay as older hubs match them, though it allows every one of
 * `WORKSPACE_READS`.
 */
export const WORKSPACE_NOT_ALLOWED =
  "this machine allows a hub only the workspace's log and board reads";

/** What devboxd answers, with 409, to a workspace request while the workspace user's agent is not connected. */
export const AGENT_NOT_CONNECTED = "the workspace agent is not connected";

/** What devboxd answers, with 504, when the agent did not answer a request it forwarded in time. */
export const AGENT_TIMED_OUT =
  "the workspace agent did not answer in time, and it may have acted on the request";

/** What devboxd answers, with 502, to a request it forwarded when the agent disconnects before answering. */
export const AGENT_DROPPED =
  "the workspace agent disconnected before it answered, and it may have acted on the request";

/** What devboxd answers, with 502, in place of an answer from the agent too long for a frame to the hub. */
export const AGENT_ANSWER_TOO_LONG =
  "the workspace agent's answer is longer than a frame to the hub";

/** What devboxd answers, with 502, in place of an answer from the agent whose status is outside 100 to 599. */
export const AGENT_BAD_STATUS =
  "the workspace agent answered with a status outside 100 to 599";

/** What devboxd answers, with 500, to a leave it could not write to its settings, so it still trusts the key. */
export const LEAVE_UNWRITTEN =
  "devboxd could not drop that key from its settings, so it still trusts it";

/** What a hub may ask a spoke to do. A spoke does only the ones it has an entry for. */
export type Do =
  | "update"
  | "pair"
  | "tunnel"
  | "untunnel"
  | "apply"
  | "install"
  | "log"
  | "board"
  | "leave"
  | "backup-memory"
  | "copy"
  | "sign-in"
  | "clean"
  | "skills"
  | "link"
  | "aside"
  | RootOp;

const SignedFields = Schema.Struct({
  token: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  agents: Schema.optionalKey(Schema.String),
  apps: Schema.optionalKey(Schema.String),
  tools: Schema.optionalKey(Schema.String),
  anyTool: Schema.optionalKey(Schema.String),
  skills: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  user: Schema.optionalKey(Schema.String),
  host: Schema.optionalKey(Schema.String),
  port: Schema.optionalKey(Schema.String),
  jump: Schema.optionalKey(Schema.String),
  join: Schema.optionalKey(Schema.String),
  run: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(Schema.String),
  unit: Schema.optionalKey(Schema.String),
  lines: Schema.optionalKey(Schema.String),
  project: Schema.optionalKey(Schema.String),
  spec: Schema.optionalKey(Schema.String),
  release: Schema.optionalKey(Schema.String),
  log: Schema.optionalKey(Schema.String),
  sealed: Schema.optionalKey(Schema.String),
  by: Schema.optionalKey(Schema.String),
  act: Schema.optionalKey(Schema.String),
  database: Schema.optionalKey(Schema.String),
  engine: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.String),
  replace: Schema.optionalKey(Schema.String),
  dump: Schema.optionalKey(Schema.String),
  without: Schema.optionalKey(Schema.String),
  settings: Schema.optionalKey(Schema.String),
  snapshot: Schema.optionalKey(Schema.String),
  accounts: Schema.optionalKey(Schema.String),
  restart: Schema.optionalKey(Schema.String),
  list: Schema.optionalKey(Schema.String),
});

/**
 * What an action needs besides its name. A tunnel sends its run token and the address it serves. An
 * apply sends the agents, apps and tools the machine should have, each `none` or a comma list of ids,
 * and the skills the same way, which a hub too old to name them leaves out. Its `anyTool` is `yes`
 * where the page it came from shows every tool a machine has, so that the list says all that stays. An install sends those,
 * the machine to reach over ssh and the name it takes, and from a hub on Cloudflare the one-time
 * code it joins with. A log read names a run and the byte it reads from.
 * A Board read needs nothing. A restart names a unit, and a journal read a unit and how many lines.
 * A project's requests carry what `project.ts` reads: a `ProjectSpec` as JSON or a project's name, a
 * release, which log, a secret's name and its value sealed to the machine, and who asks.
 * A database's carry what `database.ts` reads: what to do with it, its name, for a new one its engine
 * and version, for a connection its project, the env name that gets the address and whether that may
 * replace a value, for a dump to restore its id, in `from` the
 * database it is of and in `without` the projects to leave out, with a comma between, and who asks.
 * One about the backups of what agents remember says what to do in `act`, and carries the settings
 * sealed to the machine or the id of the snapshot to bring back.
 * A copy sends the agents, apps, tools and skills to add to what the machine has, each of them left out
 * for none, the agent accounts to add as `parseAccounts` reads them, and in `restart` a `yes` once a
 * person agreed that T3 Code restarts there, or a `no`.
 * A sign-in names an agent account by its id in `name` and says what to do in `act`. The code a person
 * pasted goes in `token`, which every devboxd leaves out of its log.
 * One about what a machine can clear says what to do in `act`, as `clean-ask.ts` reads it: to list, the
 * line to begin at in `from`, and to clear, the name of the list the person saw in `list` and what goes
 * from it in `lines`. One for the skills a machine has carries what `skills-list.ts` reads: the place to
 * begin at in `from`, and the hash of the list it goes on with in `list`. One to link skills for accounts
 * carries what `skill-link.ts` reads: what to do in `act`, the hash of the list the person saw in `list`,
 * and the places in it of the skills in `lines` and of the accounts in `accounts`.
 */
export type Fields = typeof SignedFields.Type;

/**
 * The request a hub sends a spoke, signed over the exact bytes of its body. What it asks for is in
 * those bytes, so a signature for one action cannot be used for another.
 */
export const signRequest = (
  privateKey: KeyObject,
  at: Date,
  nonce: string,
  action: Do,
  fields: Fields = {}
) => {
  const body = JSON.stringify({
    ...fields,
    at: at.toISOString(),
    nonce,
    do: action,
  });

  return {
    body,
    headers: {
      [KEY_HEADER]: fingerprint(publicKeyOf(privateKey)),
      [SIGNATURE_HEADER]: sign(null, Buffer.from(body), privateKey).toString(
        "base64url"
      ),
    },
  } satisfies Signed;
};

export const Nonce = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9_-]{16,128}$/u))
);

const Body = Schema.fromJsonString(
  Schema.Struct({
    at: Schema.String,
    nonce: Nonce,
    do: Schema.String,
    ...SignedFields.fields,
  })
);

/**
 * What a signed body asks for and with what, read WITHOUT checking its signature: as the workspace
 * agent reads a request devboxd verified before it forwarded it. None for a body that is not one.
 * Anything that takes a request from a hub calls `verifyRequest` instead.
 */
export const unverifiedRequestOf = (body: string) =>
  Option.map(
    Schema.decodeUnknownOption(Body)(body),
    ({ at: _at, nonce: _nonce, do: asked, ...fields }) => ({
      do: asked,
      fields: fields satisfies Fields,
    })
  );

const KNOWN = new Set([
  "at",
  "nonce",
  "do",
  ...Object.keys(SignedFields.fields),
]);

const AnyBody = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

/**
 * Whether a signed body holds a field this build does not know. The rest of it reads as if that field
 * was not there, so an action that must take all of a request or nothing asks this first.
 */
export const hasUnknownField = (body: string) =>
  Option.exists(Schema.decodeUnknownOption(AnyBody)(body), (fields) =>
    Object.keys(fields).some((name) => !KNOWN.has(name))
  );

/**
 * The challenges of one running spoke: the secret its nonces are made with, and each nonce it took
 * that is not a minute old yet, with when it was handed out. A nonce carries when it was handed out
 * and a MAC of that, so the spoke keeps nothing for one nobody has answered, and asking for many
 * pushes none out.
 */
export interface Challenges {
  readonly secret: Buffer;
  readonly taken: ReadonlyMap<string, number>;
}

export const newChallenges = () =>
  ({ secret: randomBytes(32), taken: new Map() }) satisfies Challenges;

const TIME_LENGTH = 9;
const HEAD_LENGTH = TIME_LENGTH + (RANDOM_BYTES * 4) / 3;

const nonceOf = ({ secret }: Challenges, head: string) =>
  `${head}${createHmac("sha256", secret).update(head).digest("base64url")}`;

/** A new nonce, handed out at `steady` milliseconds of a clock that is never set. */
export const handOut = (challenges: Challenges, steady: number) =>
  nonceOf(
    challenges,
    `${Math.floor(steady).toString(36).padStart(TIME_LENGTH, "0")}${newNonce()}`
  );

const handedOutAt = (challenges: Challenges, nonce: string) => {
  const head = nonce.slice(0, HEAD_LENGTH);
  const made = Buffer.from(nonceOf(challenges, head));
  const given = Buffer.from(nonce);

  return made.length === given.length && timingSafeEqual(made, given)
    ? Option.some(Number.parseInt(head.slice(0, TIME_LENGTH), 36))
    : Option.none();
};

export type Verdict =
  | {
      readonly ok: true;
      readonly challenges: Challenges;
      /** What the request asks for, which the spoke has not yet checked it can do. */
      readonly do: string;
      readonly fields: Fields;
      /** The trusted hub key that signed it. */
      readonly key: string;
    }
  | { readonly ok: false; readonly why: string };

const refuse = (why: string) => ({ ok: false, why }) satisfies Verdict;

const verifies = (publicKey: string, body: string, signature: string) => {
  try {
    return verify(
      null,
      Buffer.from(body),
      createPublicKey({
        key: { kty: "OKP", crv: "Ed25519", x: publicKey },
        format: "jwk",
      }),
      Buffer.from(signature, "base64url")
    );
  } catch {
    return false;
  }
};

/** One moment on the clock people set, and on one that only counts up. */
export interface Moment {
  readonly wall: number;
  readonly steady: number;
}

/** The moment it is now on `clock`. */
export const momentOn = (clock: Clock.Clock) =>
  ({
    wall: clock.currentTimeMillisUnsafe(),
    steady: Number(clock.monotonicTimeNanosUnsafe() / 1_000_000n),
  }) satisfies Moment;

export const moment = Effect.map(Clock.Clock, momentOn);

/**
 * Whether a spoke that trusts `trusted` takes this request at `now`. A request answers one challenge
 * this spoke handed out, and taking it closes that challenge, so it is taken once and by this spoke
 * alone.
 */
export const verifyRequest = (
  request: {
    readonly body: string;
    readonly key: string | undefined;
    readonly signature: string | undefined;
  },
  trusted: readonly string[],
  now: Moment,
  challenges: Challenges
) => {
  const publicKey = trusted.find((key) => fingerprint(key) === request.key);

  if (publicKey === undefined) {
    return refuse(NOT_TRUSTED);
  }

  if (
    request.signature === undefined ||
    !verifies(publicKey, request.body, request.signature)
  ) {
    return refuse("the signature does not match");
  }

  const body = Schema.decodeUnknownOption(Body)(request.body);

  if (Option.isNone(body)) {
    return refuse("the body is not a signed request");
  }

  const { at: sentAt, nonce, do: asked, ...fields } = body.value;
  const at = Date.parse(sentAt);

  if (Number.isNaN(at) || Math.abs(now.wall - at) > WINDOW_MS) {
    return refuse(NOT_IN_TIME);
  }

  const handedOut = handedOutAt(challenges, nonce);

  if (Option.isNone(handedOut) || challenges.taken.has(nonce)) {
    return refuse("this spoke did not hand out that nonce, or already took it");
  }

  const oldest = now.steady - WINDOW_MS;

  if (handedOut.value < oldest) {
    return refuse("the challenge is too old");
  }

  return {
    ok: true,
    challenges: {
      ...challenges,
      taken: new Map([
        ...[...challenges.taken].filter(([, time]) => time >= oldest),
        [nonce, handedOut.value],
      ]),
    },
    do: asked,
    key: publicKey,
    fields,
  } satisfies Verdict;
};
