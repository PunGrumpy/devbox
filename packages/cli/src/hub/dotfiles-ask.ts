import { MAX_SAVE_BYTES } from "@devbox/machine/dotfiles.ts";
import { Option, Result, Schema } from "effect";

import { MachineName } from "./enroll.ts";
import { asksOf, refuse, sentIn } from "./login.ts";
import type { HubRequest } from "./login.ts";
import { leastFor, reaches } from "./roles.ts";

const DOTFILES_PATH = "/api/dotfiles";

/** Where a machine takes the version a one-time code was made for, with no sign-in. */
export const TAKE_DOTFILES_PATH = "/api/dotfiles/take";

const SET_PATH = /^\/api\/dotfiles\/(?<id>[^/]+)$/u;

const VERSION_PATH = /^\/api\/dotfiles\/(?<id>[^/]+)\/(?<n>[^/]+)$/u;

const CODE_PATH = /^\/api\/dotfiles\/(?<id>[^/]+)\/(?<n>[^/]+)\/code$/u;

export const isDotfiles = (pathname: string) =>
  pathname === DOTFILES_PATH ||
  [SET_PATH, VERSION_PATH, CODE_PATH].some((path) => path.test(pathname));

const isSave = (method: string, pathname: string) =>
  pathname !== TAKE_DOTFILES_PATH &&
  (method === "PUT" || (method === "POST" && pathname === DOTFILES_PATH));

const MAX_SHORT_BYTES = 1024;

/** The most of a body the hub reads for a path `isDotfiles` takes: a set, or a code. */
export const maxDotfilesBytes = (method: string, pathname: string) =>
  isSave(method, pathname) ? MAX_SAVE_BYTES : MAX_SHORT_BYTES;

/**
 * Whether a request brings a set, which is so much longer than every other body that the hub reads it
 * only once the gate says an owner sent it.
 */
export const bringsDotfiles = ({
  method,
  url,
}: Pick<HubRequest, "method" | "url">) => {
  const { pathname } = new URL(url, "http://hub");

  return isDotfiles(pathname) && isSave(method, pathname);
};

const mayBring = ({ caller }: Pick<HubRequest, "caller">) =>
  caller.kind === "signed-in" &&
  reaches(caller.role, leastFor("save-dotfiles"));

/** `request` with its body, which `read` reads, once it is known that whoever asks may send one. */
export const withDotfiles = async (
  request: HubRequest,
  read: () => Promise<string | null>
) =>
  bringsDotfiles(request) && mayBring(request)
    ? { ...request, body: await read() }
    : request;

const SetId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:[0-9a-f]{12}|devbox)$/u))
);

const VersionNumber = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 1_000_000 })
);

const Started = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: 1_000_000 })
);

const FileSent = Schema.Union([
  Schema.Struct({
    path: Schema.String,
    runs: Schema.Boolean,
    text: Schema.String,
  }),
  Schema.Struct({
    path: Schema.String,
    runs: Schema.Boolean,
    sha256: Schema.String.pipe(
      Schema.check(Schema.isPattern(/^[0-9a-f]{64}$/u))
    ),
  }),
]);

const Words = Schema.Array(Schema.String);

const SAVED = {
  what: Schema.String,
  files: Schema.Array(FileSent),
  agents: Schema.optionalKey(Words),
  skills: Schema.optionalKey(Words),
  tools: Schema.optionalKey(Words),
  notSecret: Schema.optionalKey(
    Schema.Array(Schema.Struct({ path: Schema.String, line: Schema.Number }))
  ),
};

const Adding = Schema.Struct({ ...SAVED, name: Schema.String });

const Changing = Schema.Struct({
  ...SAVED,
  from: Started,
  name: Schema.optionalKey(Schema.String),
});

const Taking = Schema.fromJsonString(
  Schema.Struct({
    code: Schema.String,
    machine: Schema.optionalKey(MachineName),
  })
);

export type Adding = typeof Adding.Type;

export type Changing = typeof Changing.Type;

/** A save is null where whoever asks may not send one, as the hub does not read it then. */
export type DotfilesChange =
  | { readonly ask: "add-dotfiles"; readonly save: Adding | null }
  | {
      readonly ask: "save-dotfiles";
      readonly id: string;
      readonly save: Changing | null;
    }
  | { readonly ask: "remove-dotfiles"; readonly id: string }
  | {
      readonly ask: "code-for-dotfiles";
      readonly id: string;
      readonly n: number;
    };

export type DotfilesAsk =
  | DotfilesChange
  | { readonly ask: "dotfiles" }
  | {
      readonly ask: "read-dotfiles";
      readonly id: string;
      readonly n: number;
    }
  | {
      readonly ask: "take-dotfiles";
      readonly code: string;
      readonly machine?: string;
    };

export const isDotfilesAsk = asksOf<DotfilesAsk>(
  "dotfiles",
  "read-dotfiles",
  "add-dotfiles",
  "save-dotfiles",
  "remove-dotfiles",
  "code-for-dotfiles",
  "take-dotfiles"
);

export const NO_SET = refuse(404, "This hub has no dotfiles with that id.");

export const NO_VERSION = refuse(
  404,
  "Those dotfiles have no such version. The hub keeps the newest 50, and those a machine has."
);

const FILE =
  '{"path": "<path under home>", "runs": <true or false>, "text": "<what it says>"}';

const SAVE = `"what": "<what changed>", "files": [<${FILE}, or "sha256" of one the hub has in place of "text">], "agents": [], "skills": [], "tools": []`;

const idIn = Schema.decodeUnknownOption(SetId);

const versionIn = (text: string) =>
  Schema.decodeUnknownOption(VersionNumber)(
    /^\d{1,7}$/u.test(text) ? Number(text) : null
  );

const listAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "dotfiles" } satisfies DotfilesAsk;
  }

  if (request.method !== "POST") {
    return refuse(405, "Use GET or POST.", { allow: "GET, POST" });
  }

  if (!mayBring(request)) {
    return { ask: "add-dotfiles", save: null } satisfies DotfilesAsk;
  }

  return Result.match(
    sentIn(
      request,
      Schema.fromJsonString(Adding),
      `Send {"name": "<name>", ${SAVE}}.`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: (save) =>
        ({ save, ask: "add-dotfiles" }) satisfies DotfilesAsk,
    }
  );
};

const setAsk = (request: HubRequest, raw: string) => {
  const { method } = request;

  if (method !== "PUT" && method !== "DELETE") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  const known = idIn(raw);

  if (Option.isNone(known)) {
    return NO_SET;
  }

  const id = known.value;

  if (method === "DELETE") {
    return { id, ask: "remove-dotfiles" } satisfies DotfilesAsk;
  }

  if (!mayBring(request)) {
    return { id, ask: "save-dotfiles", save: null } satisfies DotfilesAsk;
  }

  return Result.match(
    sentIn(
      request,
      Schema.fromJsonString(Changing),
      `Send {"from": <the version you started from>, ${SAVE}}, with "name" to rename them.`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: (save) =>
        ({ id, save, ask: "save-dotfiles" }) satisfies DotfilesAsk,
    }
  );
};

const versionAsk = (
  { method }: HubRequest,
  { id: rawId, n: rawN }: { readonly id: string; readonly n: string },
  isCode: boolean
) => {
  const wanted = isCode ? "POST" : "GET";

  if (method !== wanted) {
    return refuse(405, `Use ${wanted}.`, { allow: wanted });
  }

  const id = idIn(rawId);
  const n = versionIn(rawN);

  if (Option.isNone(id)) {
    return NO_SET;
  }

  return Option.isNone(n)
    ? NO_VERSION
    : ({
        ask: isCode ? "code-for-dotfiles" : "read-dotfiles",
        id: id.value,
        n: n.value,
      } satisfies DotfilesAsk);
};

/** What a signed-in request asks of a path `isDotfiles` takes, or the reply that refuses it. */
export const dotfilesAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");

  for (const path of [CODE_PATH, VERSION_PATH]) {
    const { id, n } = path.exec(pathname)?.groups ?? {};

    if (id !== undefined && n !== undefined) {
      return versionAsk(request, { id, n }, path === CODE_PATH);
    }
  }

  const id = SET_PATH.exec(pathname)?.groups?.id;

  return id === undefined ? listAsk(request) : setAsk(request, id);
};

/** What a machine asks with a one-time code, which stands in for a sign-in. */
export const takeDotfilesAsk = (request: HubRequest) => {
  if (request.method !== "POST") {
    return refuse(405, "Use POST.", { allow: "POST" });
  }

  return Result.match(
    sentIn(request, Taking, 'Send {"code": "<one-time code>"}.'),
    {
      onFailure: (refused) => refused,
      onSuccess: (sent) =>
        ({ ...sent, ask: "take-dotfiles" }) satisfies DotfilesAsk,
    }
  );
};
