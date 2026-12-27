import { Effect, Option, Result, Schema } from "effect";

import type { GitHubSignIn } from "./github.ts";
import { MAX_INVITES } from "./invites.ts";
import type { Invite } from "./invites.ts";
import { json, refuse, sentIn, signedOut } from "./login.ts";
import type { GitHubUser, HubRequest, Reply } from "./login.ts";
import { Login, NOT_SAVED, stillOwner } from "./people.ts";
import type { People } from "./people.ts";
import { askedOfHub, recorded, writtenDown } from "./record.ts";
import type { Asker, Change, RecordBook } from "./record.ts";
import { Role } from "./roles.ts";

export const INVITES_PATH = "/api/invites";

/** Where somebody signed in to GitHub, who may not use the hub, takes an invite. */
export const TAKE_INVITE_PATH = "/api/invites/take";

/** Where anybody who holds a link asks what it is for, with no session. */
export const LOOK_INVITE_PATH = "/api/invites/look";

const ONE_PATH = /^\/api\/invites\/(?<id>[^/]+)$/u;

export const isInvites = (pathname: string) =>
  pathname === INVITES_PATH || ONE_PATH.test(pathname);

export const MAX_INVITES_BYTES = 1024;

const MAX_EMAIL = 254;

const Email = Schema.String.pipe(
  Schema.check(
    Schema.isMaxLength(MAX_EMAIL),
    Schema.isPattern(/^[^\s\p{C}@]+@[^\s\p{C}@]+$/u)
  )
);

const InviteId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,14}$/u))
);

const Token = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[\w-]{43}$/u))
);

const Making = Schema.fromJsonString(
  Schema.Struct({ for: Schema.Union([Login, Email]), role: Role })
);

const Held = Schema.fromJsonString(Schema.Struct({ token: Schema.String }));

export type InvitesAsk =
  | { readonly ask: "invites" }
  | { readonly ask: "add-invite"; readonly for: string; readonly role: Role }
  | { readonly ask: "remove-invite"; readonly id: string }
  | { readonly ask: "look-invite"; readonly token: string }
  | {
      readonly ask: "take-invite";
      readonly token: string;
      readonly user: GitHubUser;
    };

const ASKS: ReadonlySet<string> = new Set<InvitesAsk["ask"]>([
  "invites",
  "add-invite",
  "remove-invite",
  "look-invite",
  "take-invite",
]);

export const isInvitesAsk = (asked: {
  readonly ask: string;
}): asked is InvitesAsk => ASKS.has(asked.ask);

const NO_INVITE = refuse(404, "No open invite on this hub has that id.");

const isEmail = (invited: string) => invited.includes("@");

const listAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "invites" } satisfies InvitesAsk;
  }

  if (request.method !== "POST") {
    return refuse(405, "Use GET or POST.", { allow: "GET, POST" });
  }

  return Result.match(
    sentIn(
      request,
      Making,
      'Send {"for": "<GitHub login or email>", "role": "viewer"}, or "member" or "owner".'
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: (sent) =>
        sent.role === "owner" && isEmail(sent.for)
          ? refuse(
              400,
              "An invite to be an owner is for one GitHub account, so name its login and not an email."
            )
          : ({ ...sent, ask: "add-invite" } satisfies InvitesAsk),
    }
  );
};

/** Only for a path `isInvites` takes, from somebody who may use the hub. */
export const invitesAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const raw = ONE_PATH.exec(pathname)?.groups?.id;

  if (raw === undefined) {
    return listAsk(request);
  }

  if (request.method !== "DELETE") {
    return refuse(405, "Use DELETE.", { allow: "DELETE" });
  }

  return Option.match(Schema.decodeUnknownOption(InviteId)(raw), {
    onNone: () => NO_INVITE,
    onSome: (id) => ({ id, ask: "remove-invite" }) satisfies InvitesAsk,
  });
};

const POST_ONLY = refuse(405, "Use POST.", { allow: "POST" });

const tokenSent = (request: HubRequest) =>
  sentIn(request, Held, 'Send {"token": "<the end of the link>"}.');

const lookInviteAsk = (request: HubRequest) =>
  request.method === "POST"
    ? Result.match(tokenSent(request), {
        onFailure: (refused) => refused,
        onSuccess: ({ token }) =>
          ({ token, ask: "look-invite" }) satisfies InvitesAsk,
      })
    : POST_ONLY;

const takeInviteAsk = (request: HubRequest) => {
  const { caller, method } = request;

  if (caller.kind !== "guest" && caller.kind !== "signed-in") {
    return signedOut(request);
  }

  if (method !== "POST") {
    return POST_ONLY;
  }

  return Result.match(tokenSent(request), {
    onFailure: (refused) => refused,
    onSuccess: ({ token }) =>
      ({
        token,
        ask: "take-invite",
        user: caller.user,
      }) satisfies InvitesAsk,
  });
};

/**
 * What a request asks about an invite whose link somebody holds, by path. A look needs no session, and
 * taking one needs a GitHub account and no role.
 */
export const LINK_ASKS: ReadonlyMap<
  string,
  (request: HubRequest) => InvitesAsk | Reply
> = new Map<string, (request: HubRequest) => InvitesAsk | Reply>([
  [LOOK_INVITE_PATH, lookInviteAsk],
  [TAKE_INVITE_PATH, takeInviteAsk],
]);

const GONE = refuse(
  404,
  "This invite cannot be used. It may have been used, withdrawn or replaced, or be more than 3 days old. Ask for a new one."
);

const FOR_ANOTHER = refuse(
  403,
  "This invite is for another GitHub account. Sign in as the one it was made for."
);

const NO_LONGER = refuse(
  403,
  "You are no longer an owner of this hub, so it changed no invite."
);

const TOO_MANY = refuse(
  409,
  `This hub has ${MAX_INVITES} open invites, the most it keeps. Withdraw one first.`
);

const ENDS = /^(?<first>.)[^@]*@/u;

const forRecord = (invited: string) => invited.replace(ENDS, "$<first>…@");

const shown = ({ expires, id, invited, role }: Invite) => ({
  id,
  role,
  for: invited,
  expiresAt: new Date(expires).toISOString(),
});

export interface InvitesAsking {
  readonly people: People;
  readonly record: RecordBook;
  readonly github: Option.Option<GitHubSignIn>;
  readonly by: Option.Option<Asker>;
  readonly now: () => number;
}

const linkTo = (github: InvitesAsking["github"], token: string) =>
  `${Option.match(github, { onNone: () => "", onSome: ({ origin }) => origin })}/#/invite/${token}`;

const making = (
  asked: Extract<InvitesAsk, { readonly ask: "add-invite" }>,
  { by, github, now, people }: InvitesAsking
) =>
  Effect.gen(function* () {
    const { role } = asked;

    const found: Result.Result<
      Pick<Invite, "account" | "invited">,
      Reply
    > = isEmail(asked.for)
      ? Result.succeed({ account: null, invited: asked.for })
      : Result.map(
          yield* people.lookUp(asked.for),
          ({ id: account, login: invited }) => ({ account, invited })
        );

    if (Result.isFailure(found)) {
      return found.failure;
    }

    const { account, invited } = found.success;
    const maker = stillOwner(by, people);

    if (Option.isNone(maker)) {
      return NO_LONGER;
    }

    if (account !== null && Option.isSome(people.find(account))) {
      return refuse(
        409,
        `${invited} may use this hub already. Change their role instead.`
      );
    }

    return Option.match(
      people.invites.make(
        { account, invited, role, maker: maker.value },
        now()
      ),
      {
        onNone: () => TOO_MANY,
        onSome: ({ invite, token }) =>
          json(201, { ...shown(invite), link: linkTo(github, token) }),
      }
    );
  });

type Taken = Extract<InvitesAsk, { readonly ask: "take-invite" }>;

type Looked = Extract<InvitesAsk, { readonly ask: "look-invite" }>;

const openedBy = (token: string, { now, people }: InvitesAsking) =>
  Option.flatMap(Schema.decodeUnknownOption(Token)(token), (sent) =>
    people.invites.heldBy(sent, now())
  );

const looking = ({ token }: Looked, asking: InvitesAsking) =>
  Option.match(openedBy(token, asking), {
    onNone: () => GONE,
    onSome: ({ account, expires, invited, maker, role }) =>
      json(200, {
        role,
        login: account === null ? null : invited,
        expiresAt: new Date(expires).toISOString(),
        by: Option.match(asking.people.find(maker), {
          onNone: () => null,
          onSome: ({ login }) => login,
        }),
      }),
  });

const saving = (run: () => Reply) =>
  Effect.sync(run).pipe(Effect.catchDefect(() => Effect.succeed(NOT_SAVED)));

const taking = ({ token, user }: Taken, asking: InvitesAsking) => {
  const { now, people, record } = asking;
  const held = people.find(user.id);

  if (Option.isSome(held)) {
    return Effect.succeed(
      refuse(
        409,
        `You may use this hub already, with the role of ${held.value.role}. This invite did not change it.`
      )
    );
  }

  const invite = openedBy(token, asking);

  if (Option.isNone(invite)) {
    return Effect.succeed(GONE);
  }

  const { account, invited, role } = invite.value;

  if (account !== null && account !== user.id) {
    return Effect.succeed(FOR_ANOTHER);
  }

  return writtenDown(
    record,
    {
      now,
      by: { kind: "person", id: user.id, login: user.login },
      change: {
        action: "take-invite",
        machine: null,
        about: { role, invite: forRecord(invited) },
      },
    },
    saving(() =>
      Option.match(people.comeIn(token, user, now()), {
        onNone: () => GONE,
        onSome: (given) => json(200, { role: given }),
      })
    )
  );
};

type Owning = Exclude<InvitesAsk, Looked | Taken>;

type Changing = Exclude<Owning, { readonly ask: "invites" }>;

const aboutOf = (asked: Changing, { by, now, people }: InvitesAsking) => {
  const role: Change["about"] =
    asked.ask === "add-invite" ? { role: asked.role } : {};

  const owner = Option.filter(
    by,
    (asker) => asker.kind === "person" && asker.role === "owner"
  );

  if (Option.isNone(stillOwner(owner, people))) {
    return role;
  }

  const invited =
    asked.ask === "add-invite"
      ? asked.for
      : Option.match(people.invites.find(asked.id, now()), {
          onNone: () => asked.id,
          onSome: (invite) => invite.invited,
        });

  return { ...role, invite: forRecord(invited) };
};

const withdrawing = (id: string, { by, now, people }: InvitesAsking) =>
  Option.isNone(stillOwner(by, people))
    ? NO_LONGER
    : Option.match(people.invites.withdraw(id, now()), {
        onNone: () => NO_INVITE,
        onSome: (invite) => json(200, shown(invite)),
      });

const owning = (asked: Owning, asking: InvitesAsking) => {
  const { by, now, people, record } = asking;

  if (asked.ask === "invites") {
    return recorded(
      record,
      { by, now, asked: { least: "owner", change: Option.none() } },
      saving(() => json(200, { invites: people.invites.all(now()).map(shown) }))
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
    asked.ask === "add-invite"
      ? making(asked, asking).pipe(
          Effect.catchDefect(() => Effect.succeed(NOT_SAVED))
        )
      : saving(() => withdrawing(asked.id, asking))
  );
};

const answering = (asked: InvitesAsk, asking: InvitesAsking) => {
  if (asked.ask === "look-invite") {
    return Effect.succeed(looking(asked, asking));
  }

  return asked.ask === "take-invite"
    ? taking(asked, asking)
    : owning(asked, asking);
};

/**
 * Checks what each ask needs and writes each change to the record. Everybody with a role reads the
 * record, so it holds the first letter and the domain of an email, and no name out of a request it
 * refused. A look, and a try with a token that opens nothing, are not written down, since anybody may
 * be asking. Nor are they counted: a token is 32 random bytes, and a try costs the hub one read.
 */
export const answerInvites = (asked: InvitesAsk, asking: InvitesAsking) =>
  Effect.suspend(() => answering(asked, asking)).pipe(
    Effect.catchDefect(() => Effect.succeed(NOT_SAVED))
  );
