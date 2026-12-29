import { Effect, Option, Result, Schema } from "effect";

import { Door, isNoReply, MAX_ALLOWED, MAX_REQUESTS } from "./access.ts";
import type { Allowed, Waiting } from "./access.ts";
import { TAKE_DOTFILES_PATH, takeDotfilesAsk } from "./dotfiles-ask.ts";
import type { DotfilesAsk } from "./dotfiles-ask.ts";
import { LINK_ASKS } from "./invite-ask.ts";
import type { InvitesAsk } from "./invite-ask.ts";
import { asksOf, json, refuse, sentIn, signedOut } from "./login.ts";
import type { Caller, HubRequest, Reply } from "./login.ts";
import { Login, NOT_SAVED, stillOwner } from "./people.ts";
import type { People } from "./people.ts";
import { askedOfHub, forRecord, recorded, writtenDown } from "./record.ts";
import type { Asker, Change, RecordBook } from "./record.ts";
import { Role } from "./roles.ts";

const ACCESS_PATH = "/api/access";

const ALLOWED_PATH = "/api/access/allowed";

/** Where somebody signed in to GitHub, who may not use the hub, asks to join. */
export const ASK_PATH = "/api/access/ask";

const ONE_ALLOWED = /^\/api\/access\/allowed\/(?<id>[^/]+)$/u;

const ONE_REQUEST = /^\/api\/access\/requests\/(?<id>[^/]+)$/u;

export const isAccess = (pathname: string) =>
  [ACCESS_PATH, ALLOWED_PATH, ASK_PATH].includes(pathname) ||
  ONE_ALLOWED.test(pathname) ||
  ONE_REQUEST.test(pathname);

export const MAX_ACCESS_BYTES = 2048;

export const MAX_NOTE = 200;

const MAX_EMAIL = 254;

const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";

const DOMAIN = new RegExp(`^(?:${LABEL}\\.)+${LABEL}$`, "iu");

const EMAIL = new RegExp(`^[!-?A-~]+@(?:${LABEL}\\.)+${LABEL}$`, "iu");

const LEADING_AT = /^@/u;

const Named = Schema.String.pipe(Schema.check(Schema.isMaxLength(MAX_EMAIL)));

const NOT_ONE_LINE =
  /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

const Note = Schema.String.pipe(
  Schema.check(
    Schema.isMaxLength(MAX_NOTE),
    Schema.makeFilter((text) => !NOT_ONE_LINE.test(text), {
      expected: "one line of text",
    })
  )
);

const Allowing = Schema.fromJsonString(
  Schema.Struct({ for: Named, role: Schema.optionalKey(Role) })
);

const Opening = Schema.fromJsonString(Schema.Struct({ door: Door }));

const Accepting = Schema.fromJsonString(Schema.Struct({ role: Role }));

const Asking = Schema.fromJsonString(Schema.Struct({ note: Note }));

const RowId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,14}$/u))
);

const AccountId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,19}$/u))
);

type Row = Pick<Allowed, "kind" | "named">;

type Guest = Extract<Caller, { readonly kind: "guest" }>["user"];

type AccessChange =
  | { readonly ask: "add-allowed"; readonly row: Row; readonly role: Role }
  | { readonly ask: "remove-allowed"; readonly id: string }
  | { readonly ask: "change-door"; readonly door: Door }
  | { readonly ask: "accept-request"; readonly id: string; readonly role: Role }
  | { readonly ask: "refuse-request"; readonly id: string };

interface Joining {
  readonly ask: "ask-to-join";
  readonly note: string;
  readonly user: Guest;
}

export type AccessAsk = AccessChange | Joining | { readonly ask: "access" };

export const isAccessAsk = asksOf<AccessAsk>(
  "access",
  "add-allowed",
  "remove-allowed",
  "change-door",
  "accept-request",
  "refuse-request",
  "ask-to-join"
);

const NO_ROW = refuse(404, "No row of the allow list has that id.");

const NOBODY_WAITS = refuse(
  404,
  "Nobody with that id waits for an answer. Another owner may have given it, or the request ended."
);

const rowNamed = (text: string) => {
  const domain = text.replace(LEADING_AT, "");

  if (EMAIL.test(text)) {
    return Option.some<Row>({ kind: "email", named: text });
  }

  if (DOMAIN.test(domain)) {
    return Option.some<Row>({ kind: "domain", named: domain.toLowerCase() });
  }

  return Schema.is(Login)(text)
    ? Option.some<Row>({ kind: "account", named: text })
    : Option.none<Row>();
};

const ROW_WANTED =
  'Send {"for": "<GitHub login, email or domain>"}, with "role" as "viewer", "member" or "owner". It is a viewer without one.';

const domainIn = (named: string) =>
  named.slice(named.lastIndexOf("@") + 1).toLowerCase();

const allowAsk = (request: HubRequest) =>
  Result.match(sentIn(request, Allowing, ROW_WANTED), {
    onFailure: (refused) => refused,
    onSuccess: ({ for: text, role = "viewer" }) => {
      const row = rowNamed(text);

      if (Option.isNone(row)) {
        return refuse(400, ROW_WANTED);
      }

      const { kind, named } = row.value;

      if (kind !== "account" && role === "owner") {
        return refuse(
          400,
          "Only a GitHub account may own the hub, so name a login to make an owner, and not an email or a domain."
        );
      }

      if (kind !== "account" && isNoReply(domainIn(named))) {
        return refuse(
          400,
          "GitHub gives every account an address there. Name the GitHub login instead."
        );
      }

      return { role, row: row.value, ask: "add-allowed" } satisfies AccessAsk;
    },
  });

const hubAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "access" } satisfies AccessAsk;
  }

  if (request.method !== "PUT") {
    return refuse(405, "Use GET or PUT.", { allow: "GET, PUT" });
  }

  return Result.match(
    sentIn(request, Opening, 'Send {"door": "invited"}, or "requests".'),
    {
      onFailure: (refused) => refused,
      onSuccess: ({ door }) =>
        ({ door, ask: "change-door" }) satisfies AccessAsk,
    }
  );
};

const oneAllowedAsk = ({ method }: HubRequest, raw: string) => {
  if (method !== "DELETE") {
    return refuse(405, "Use DELETE.", { allow: "DELETE" });
  }

  return Option.match(Schema.decodeUnknownOption(RowId)(raw), {
    onNone: () => NO_ROW,
    onSome: (id) => ({ id, ask: "remove-allowed" }) satisfies AccessAsk,
  });
};

const oneRequestAsk = (request: HubRequest, raw: string) => {
  const { method } = request;

  if (method !== "PUT" && method !== "DELETE") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  const known = Schema.decodeUnknownOption(AccountId)(raw);

  if (Option.isNone(known)) {
    return NOBODY_WAITS;
  }

  const id = known.value;

  if (method === "DELETE") {
    return { id, ask: "refuse-request" } satisfies AccessAsk;
  }

  return Result.match(
    sentIn(
      request,
      Accepting,
      'Send {"role": "viewer"}, or "member" or "owner".'
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: ({ role }) =>
        ({ id, role, ask: "accept-request" }) satisfies AccessAsk,
    }
  );
};

const POST_ONLY = refuse(405, "Use POST.", { allow: "POST" });

/** Only for a path `isAccess` takes, from somebody who may use the hub. */
export const accessAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const row = ONE_ALLOWED.exec(pathname)?.groups?.id;
  const waiting = ONE_REQUEST.exec(pathname)?.groups?.id;

  if (row !== undefined) {
    return oneAllowedAsk(request, row);
  }

  if (waiting !== undefined) {
    return oneRequestAsk(request, waiting);
  }

  if (pathname === ACCESS_PATH) {
    return hubAsk(request);
  }

  return request.method === "POST" ? allowAsk(request) : POST_ONLY;
};

const askToJoinAsk = (request: HubRequest) => {
  const { caller, method } = request;

  if (caller.kind !== "guest" && caller.kind !== "signed-in") {
    return signedOut(request);
  }

  if (method !== "POST") {
    return POST_ONLY;
  }

  return Result.match(
    sentIn(
      request,
      Asking,
      `Send {"note": "<one line of at most ${MAX_NOTE} characters, or none>"}.`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: ({ note }) =>
        ({
          note: note.trim(),
          ask: "ask-to-join",
          user: caller.user,
        }) satisfies AccessAsk,
    }
  );
};

type GuestAsk = AccessAsk | DotfilesAsk | InvitesAsk | Reply;

/**
 * What somebody with no role may ask, by path: what an invite's link opens, to join, and what a
 * one-time code for dotfiles gives.
 */
export const GUEST_ASKS = new Map<string, (request: HubRequest) => GuestAsk>([
  ...LINK_ASKS,
  [ASK_PATH, askToJoinAsk],
  [TAKE_DOTFILES_PATH, takeDotfilesAsk],
]);

const NO_LONGER = refuse(
  403,
  "You are no longer an owner of this hub, so it changed nothing."
);

const NOT_NOW = {
  closed: refuse(
    403,
    "This hub takes no requests to join. Ask an owner for an invite."
  ),
  sent: refuse(
    409,
    "You asked already. An owner of this hub has yet to answer."
  ),
  refused: refuse(403, "An owner of this hub said no."),
} as const;

const TOO_MANY = refuse(
  503,
  "Too many people wait for an answer on this hub. Try again later, or ask an owner for an invite."
);

interface AccessAsking {
  readonly people: People;
  readonly record: RecordBook;
  readonly by: Option.Option<Asker>;
  readonly now: () => number;
}

const shownRow = ({ id, kind, named, people, role }: Allowed) => ({
  id,
  kind,
  role,
  people,
  for: named,
});

const shownRequest = ({ asked, expires, id, login, note }: Waiting) => ({
  id,
  login,
  note,
  askedAt: new Date(asked).toISOString(),
  expiresAt: new Date(expires).toISOString(),
});

const saving = (run: () => Reply) =>
  Effect.sync(run).pipe(Effect.catchDefect(() => Effect.succeed(NOT_SAVED)));

const joining = (
  { note, user }: Joining,
  { now, people, record }: AccessAsking
) => {
  const held = people.find(user.id);

  if (Option.isSome(held)) {
    return Effect.succeed(
      refuse(
        409,
        `You may use this hub already, with the role of ${held.value.role}.`
      )
    );
  }

  const standing = people.standingOf(user.id);

  if (standing !== "open") {
    return Effect.succeed(NOT_NOW[standing]);
  }

  if (people.access.requests(now()).length >= MAX_REQUESTS) {
    return Effect.succeed(TOO_MANY);
  }

  return writtenDown(
    record,
    {
      now,
      by: { kind: "person", id: user.id, login: user.login },
      change: { action: "ask-to-join", machine: null, about: {} },
    },
    saving(() =>
      people.ask(user, note, now()) ? json(201, { request: "sent" }) : TOO_MANY
    )
  );
};

const personIn = (id: string, { now, people }: AccessAsking) =>
  Option.match(people.access.request(id, now()), {
    onNone: () => id,
    onSome: ({ login }) => login || id,
  });

const allowedIn = (id: string, { people }: AccessAsking) =>
  Option.match(people.access.find(id), {
    onNone: () => id,
    onSome: ({ named }) => forRecord(named),
  });

const aboutOf = (asked: AccessChange, asking: AccessAsking) => {
  const owner = Option.filter(
    asking.by,
    (asker) => asker.kind === "person" && asker.role === "owner"
  );

  let about: Change["about"] = {};

  if (Option.isNone(stillOwner(owner, asking.people))) {
    return about;
  }

  if (asked.ask === "change-door") {
    about = { door: asked.door };
  } else if (asked.ask === "add-allowed") {
    about = { allowed: forRecord(asked.row.named), role: asked.role };
  } else if (asked.ask === "remove-allowed") {
    about = { allowed: allowedIn(asked.id, asking) };
  } else if (asked.ask === "accept-request") {
    about = { person: personIn(asked.id, asking), role: asked.role };
  } else {
    about = { person: personIn(asked.id, asking) };
  }

  return about;
};

type Adding = Extract<AccessChange, { readonly ask: "add-allowed" }>;

const adding = ({ role, row }: Adding, { by, now, people }: AccessAsking) =>
  Effect.gen(function* () {
    const { kind, named } = row;

    const found = yield* kind === "account"
      ? people.lookUp(named)
      : Effect.succeed(
          Result.succeed({ id: named.toLowerCase(), login: named })
        );

    if (Result.isFailure(found)) {
      return found.failure;
    }

    if (Option.isNone(stillOwner(by, people))) {
      return NO_LONGER;
    }

    const { id: who, login } = found.success;

    if (kind === "account" && Option.isSome(people.find(who))) {
      return refuse(
        409,
        `${login} may use this hub already. Change their role instead.`
      );
    }

    return Option.match(
      people.allow({ kind, role, who, named: login }, now()),
      {
        onNone: () =>
          refuse(
            409,
            people.access.all().length < MAX_ALLOWED
              ? `${login} is on the allow list already. Take that row out first to give it another role.`
              : `The allow list has ${MAX_ALLOWED} rows, the most it keeps. Take one out first.`
          ),
        onSome: (added) => json(201, shownRow(added)),
      }
    );
  });

const changing = (
  asked: Exclude<AccessChange, Adding>,
  { by, now, people }: AccessAsking
) => {
  if (Option.isNone(stillOwner(by, people))) {
    return NO_LONGER;
  }

  switch (asked.ask) {
    case "remove-allowed": {
      return Result.match(people.disallow(asked.id), {
        onFailure: (refused) => refused,
        onSuccess: (row) => json(200, shownRow(row)),
      });
    }

    case "change-door": {
      people.access.setDoor(asked.door);

      return json(200, { door: asked.door });
    }

    case "accept-request": {
      return Option.match(people.accept(asked.id, asked.role, now()), {
        onNone: () => NOBODY_WAITS,
        onSome: (person) => json(200, person),
      });
    }

    case "refuse-request": {
      return Option.match(people.refuse(asked.id, now()), {
        onNone: () => NOBODY_WAITS,
        onSome: ({ id, login }) => json(200, { id, login }),
      });
    }

    default: {
      return asked satisfies never;
    }
  }
};

const reading = ({ now, people: { access } }: AccessAsking) =>
  json(200, {
    door: access.door(),
    allowed: access.all().map(shownRow),
    requests: access.requests(now()).map(shownRequest),
  });

const answering = (asked: AccessAsk, asking: AccessAsking) => {
  const { by, now, record } = asking;

  if (asked.ask === "ask-to-join") {
    return joining(asked, asking);
  }

  if (asked.ask === "access") {
    return recorded(
      record,
      { by, now, asked: { least: "owner", change: Option.none() } },
      saving(() => reading(asking))
    );
  }

  return recorded(
    record,
    {
      by,
      now,
      asked: askedOfHub({
        about: aboutOf(asked, asking),
        action: asked.ask,
        machine: null,
      }),
    },
    asked.ask === "add-allowed"
      ? adding(asked, asking).pipe(
          Effect.catchDefect(() => Effect.succeed(NOT_SAVED))
        )
      : saving(() => changing(asked, asking))
  );
};

/**
 * Checks what each ask needs and writes each change to the record, which holds no email in full, no
 * note, and no name out of a request it refused. Somebody who may not ask to join, or asks again, is
 * not written down, so nobody without a role can fill the record.
 */
export const answerAccess = (asked: AccessAsk, asking: AccessAsking) =>
  Effect.suspend(() => answering(asked, asking)).pipe(
    Effect.catchDefect(() => Effect.succeed(NOT_SAVED))
  );
