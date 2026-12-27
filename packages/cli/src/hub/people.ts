import { Http } from "@devbox/machine/http.ts";
import { Effect, Option, Result, Schema } from "effect";

import type { GitHubSignIn } from "./github.ts";
import { json, refuse } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import type { Asker, Change, Sql } from "./record.ts";
import { Role } from "./roles.ts";

/** Where the page asks who may use the hub, and adds somebody. */
export const PEOPLE_PATH = "/api/people";

const PERSON_PATH = /^\/api\/people\/(?<id>[^/]+)$/u;

/** Whether a path is the list of people or one of them. */
export const isPeople = (pathname: string) =>
  pathname === PEOPLE_PATH || PERSON_PATH.test(pathname);

/** The most of a request about people the hub reads. */
export const MAX_PEOPLE_BYTES = 1024;

const Login = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][\w-]{0,99}$/u))
);

const UserId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,19}$/u))
);

/** A request to add somebody, to change what they may do, or to take them out. */
export type PeopleChange =
  | { readonly ask: "add-person"; readonly login: string; readonly role: Role }
  | { readonly ask: "change-role"; readonly id: string; readonly role: Role }
  | { readonly ask: "remove-person"; readonly id: string };

/** A request about the people of the hub, which every signed-in person may read the list of. */
export type PeopleAsk = PeopleChange | { readonly ask: "people" };

const CHANGES: ReadonlySet<string> = new Set<PeopleChange["ask"]>([
  "add-person",
  "change-role",
  "remove-person",
]);

/** Whether what was asked is a change to who may use the hub. */
export const isPeopleChange = (asked: {
  readonly ask: string;
}): asked is PeopleChange => CHANGES.has(asked.ask);

const Adding = Schema.fromJsonString(
  Schema.Struct({ login: Login, role: Role })
);

const Changing = Schema.fromJsonString(Schema.Struct({ role: Role }));

const STRICT = { onExcessProperty: "error" } as const;

const TOO_LONG = refuse(413, "The hub does not read that much.", {
  connection: "close",
});

const NOBODY = refuse(404, "Nobody on this hub has that id.");

const listAsk = ({ body, method }: HubRequest) => {
  if (method === "GET") {
    return { ask: "people" } satisfies PeopleAsk;
  }

  if (method !== "POST") {
    return refuse(405, "Use GET or POST.", { allow: "GET, POST" });
  }

  if (body === null) {
    return TOO_LONG;
  }

  return Option.match(Schema.decodeUnknownOption(Adding)(body, STRICT), {
    onNone: () =>
      refuse(
        400,
        'Send {"login": "<GitHub login>", "role": "viewer"}, or "member" or "owner".'
      ),
    onSome: (sent) => ({ ...sent, ask: "add-person" }) satisfies PeopleAsk,
  });
};

const personAsk = ({ body, method }: HubRequest, raw: string) => {
  if (method !== "PUT" && method !== "DELETE") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  const id = Schema.decodeUnknownOption(UserId)(raw);

  if (Option.isNone(id)) {
    return NOBODY;
  }

  if (method === "DELETE") {
    return { ask: "remove-person", id: id.value } satisfies PeopleAsk;
  }

  if (body === null) {
    return TOO_LONG;
  }

  return Option.match(Schema.decodeUnknownOption(Changing)(body, STRICT), {
    onNone: () =>
      refuse(400, 'Send {"role": "viewer"}, or "member" or "owner".'),
    onSome: ({ role }) =>
      ({ role, ask: "change-role", id: id.value }) satisfies PeopleAsk,
  });
};

/** What a signed-in request for a path `isPeople` takes asks, or the reply that refuses it. */
export const peopleAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const id = PERSON_PATH.exec(pathname)?.groups?.id;

  return id === undefined ? listAsk(request) : personAsk(request, id);
};

const TABLE = `CREATE TABLE IF NOT EXISTS people (
  github TEXT NOT NULL,
  id TEXT NOT NULL,
  login TEXT NOT NULL,
  role TEXT NOT NULL,
  added INTEGER NOT NULL,
  PRIMARY KEY (github, id)
)`;

const Person = Schema.Struct({
  id: Schema.String,
  login: Schema.String,
  role: Role,
});

type Person = typeof Person.Type;

const persons = Schema.decodeUnknownSync(Schema.Array(Person));

const Account = Schema.fromJsonString(
  Schema.Struct({ id: Schema.Int, login: Schema.String, type: Schema.String })
);

const LOOK_UP_MS = 10_000;
const NOT_FOUND = 404;

/** Who may use the hub: the accounts its settings name, and those an owner added on the page. */
export interface People {
  /** What the account `id` may do, or none when it may not use the hub. */
  readonly roleOf: (id: string) => Option.Option<Role>;
  /** Whether the hub's settings name the account, which makes it an owner whatever the page says. */
  readonly isFixed: (id: string) => boolean;
  /** The accounts the settings name, by id alone, since the settings hold no login. */
  readonly fixed: readonly string[];
  readonly find: (id: string) => Option.Option<Person>;
  /** The people added on the page, in the order they were added. */
  readonly added: () => readonly Person[];
  /** Adds `person` and says whether they were new. */
  readonly add: (person: Person, now: number) => boolean;
  readonly change: (id: string, role: Role) => Option.Option<Person>;
  readonly remove: (id: string) => Option.Option<Person>;
  /** The GitHub account named `login`, or the reply that says why there is none. */
  readonly lookUp: (
    login: string
  ) => Effect.Effect<Result.Result<Omit<Person, "role">, Reply>, never, Http>;
}

const notSaid = (login: string) =>
  Result.fail(
    refuse(503, `GitHub did not say who ${login} is. Try again in a moment.`)
  );

const lookUpAt = (
  { clientId, clientSecret, hosts }: GitHubSignIn,
  login: string
) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const app = Buffer.from(`${clientId}:${clientSecret}`);

    const answered = yield* http.request(
      `${hosts.api}/users/${encodeURIComponent(login)}`,
      {
        method: "GET",
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Basic ${app.toString("base64")}`,
          "user-agent": "devbox-hub",
        },
      },
      LOOK_UP_MS
    );

    if (Option.isNone(answered)) {
      return notSaid(login);
    }

    const { body, status } = answered.value;

    if (status === NOT_FOUND) {
      return Result.fail(refuse(404, `GitHub has no account named ${login}.`));
    }

    return Option.match(Schema.decodeUnknownOption(Account)(body), {
      onNone: () => notSaid(login),
      onSome: ({ id, login: named, type }) =>
        type === "User"
          ? Result.succeed({ id: String(id), login: named })
          : Result.fail(
              refuse(400, `${named} on GitHub is not a person's account.`)
            ),
    });
  });

/**
 * The people of a hub that signs in with `signIn`, those added on the page kept in `sql`. An id means
 * somebody only on the GitHub it came from, so each GitHub has people of its own. An account the
 * settings name is dropped from those added, so taking it out of the settings takes it out of the hub.
 */
export const peopleIn = (sql: Sql, signIn: Option.Option<GitHubSignIn>) => {
  const { github, owners } = Option.match(signIn, {
    onNone: () => ({ github: "", owners: new Set<string>() }),
    onSome: ({ hosts, users }) => ({ github: hosts.web, owners: users }),
  });

  let isMade = false;

  const asking = (...asked: Parameters<Sql>) => {
    if (!isMade) {
      sql(TABLE);

      for (const id of owners) {
        sql("DELETE FROM people WHERE github = ? AND id = ?", github, id);
      }

      isMade = true;
    }

    return persons(sql(...asked));
  };

  const find = Option.liftThrowable((id: string) =>
    asking(
      "SELECT id, login, role FROM people WHERE github = ? AND id = ?",
      github,
      id
    ).at(0)
  );

  const found = (id: string) =>
    Option.flatMap(find(id), Option.fromUndefinedOr);

  found("");

  return {
    find: found,
    fixed: [...owners],
    isFixed: (id) => owners.has(id),
    roleOf: (id) =>
      owners.has(id)
        ? Option.some<Role>("owner")
        : Option.map(found(id), ({ role }) => role),
    added: () =>
      asking(
        "SELECT id, login, role FROM people WHERE github = ? ORDER BY added, id",
        github
      ),
    add: ({ id, login, role }, now) =>
      asking(
        "INSERT INTO people (github, id, login, role, added) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id, login, role",
        github,
        id,
        login,
        role,
        now
      ).length > 0,
    change: (id, role) =>
      Option.fromUndefinedOr(
        asking(
          "UPDATE people SET role = ? WHERE github = ? AND id = ? RETURNING id, login, role",
          role,
          github,
          id
        ).at(0)
      ),
    remove: (id) =>
      Option.fromUndefinedOr(
        asking(
          "DELETE FROM people WHERE github = ? AND id = ? RETURNING id, login, role",
          github,
          id
        ).at(0)
      ),
    lookUp: (login) =>
      Option.match(signIn, {
        onNone: () => Effect.succeed(notSaid(login)),
        onSome: (at) => lookUpAt(at, login),
      }),
  } satisfies People;
};

const personIn = (asked: PeopleChange, people: People) =>
  asked.ask === "add-person"
    ? asked.login
    : Option.match(people.find(asked.id), {
        onNone: () => asked.id,
        onSome: ({ login }) => login,
      });

/** What the record says of a change to who may use the hub, naming a person by login if it can. */
export const changeToPeople = (asked: PeopleChange, people: People) => {
  const person = personIn(asked, people);

  const change: Change = {
    action: asked.ask,
    machine: null,
    about:
      asked.ask === "remove-person" ? { person } : { person, role: asked.role },
  };

  return change;
};

const NOT_SAVED = refuse(
  503,
  "The hub could not read or save who may use it. Its disk may be full."
);

const FIXED = refuse(
  409,
  "The hub's HUB_GITHUB_USERS setting names this account, so it is always an owner. Change the setting instead."
);

const listOf = (people: People) =>
  json(200, {
    people: [
      ...people.fixed.map((id) => ({
        id,
        login: null,
        role: "owner",
        isFixed: true,
      })),
      ...people.added().map((person) => ({ ...person, isFixed: false })),
    ],
  });

/** What a request about the people is asked of, by whom and when. */
export interface Asking {
  readonly people: People;
  readonly by: Option.Option<Asker>;
  readonly now: number;
}

const NO_LONGER = refuse(
  403,
  "You are no longer an owner of this hub, so it added nobody."
);

const isStillOwner = (by: Asking["by"], people: People) =>
  Option.isSome(by) &&
  by.value.kind === "person" &&
  Option.getOrNull(people.roleOf(by.value.id)) === "owner";

const adding = (
  { login, role }: Extract<PeopleChange, { readonly ask: "add-person" }>,
  { by, now, people }: Asking
) =>
  Effect.map(people.lookUp(login), (found) => {
    if (Result.isFailure(found)) {
      return found.failure;
    }

    if (!isStillOwner(by, people)) {
      return NO_LONGER;
    }

    const person = { ...found.success, role };

    if (people.isFixed(person.id)) {
      return FIXED;
    }

    return people.add(person, now)
      ? json(201, person)
      : refuse(
          409,
          `${person.login} may use this hub already. Change their role instead.`
        );
  });

const changing = (
  asked: Exclude<PeopleChange, { readonly ask: "add-person" }>,
  people: People
) => {
  if (people.isFixed(asked.id)) {
    return FIXED;
  }

  return Option.match(
    asked.ask === "change-role"
      ? people.change(asked.id, asked.role)
      : people.remove(asked.id),
    { onNone: () => NOBODY, onSome: (person) => json(200, person) }
  );
};

/**
 * Lists the people of the hub, or adds, changes or removes one, for a caller who may. GitHub can take
 * its time to say who a login is, so whoever adds somebody must still be an owner once it has.
 */
export const answerPeople = (asked: PeopleAsk, asking: Asking) =>
  Effect.suspend(() => {
    if (asked.ask === "people") {
      return Effect.succeed(listOf(asking.people));
    }

    return asked.ask === "add-person"
      ? adding(asked, asking)
      : Effect.succeed(changing(asked, asking.people));
  }).pipe(Effect.catchDefect(() => Effect.succeed(NOT_SAVED)));
