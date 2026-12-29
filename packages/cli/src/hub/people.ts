import type { Http } from "@devbox/machine/http.ts";
import { Effect, Option, Result, Schema } from "effect";

import { ACCESS_TABLES, accessIn } from "./access.ts";
import type { Access, Allowed, Waiting } from "./access.ts";
import {
  askGitHub,
  githubSignInOf,
  ownersNamedIn,
  signInTrouble,
} from "./github.ts";
import type { GitHubSettings, GitHubSignIn, Members } from "./github.ts";
import { INVITES_TABLE, invitesIn } from "./invites.ts";
import type { Invites } from "./invites.ts";
import { asksOf, json, refuse } from "./login.ts";
import type { GitHubUser, HubRequest, Reply, Standing } from "./login.ts";
import { forRecord, RECORD_TABLES, recordIn } from "./record.ts";
import type { Asker, Change, HubDatabase, Sql, Written } from "./record.ts";
import { Role } from "./roles.ts";
import { madeOnce } from "./table.ts";

const PEOPLE_PATH = "/api/people";

const PERSON_PATH = /^\/api\/people\/(?<id>[^/]+)$/u;

export const isPeople = (pathname: string) =>
  pathname === PEOPLE_PATH || PERSON_PATH.test(pathname);

export const MAX_PEOPLE_BYTES = 1024;

/** A login GitHub could give. */
export const Login = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][\w-]{0,99}$/u))
);

const UserId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,19}$/u))
);

export type PeopleChange =
  | { readonly ask: "add-person"; readonly login: string; readonly role: Role }
  | { readonly ask: "change-role"; readonly id: string; readonly role: Role }
  | { readonly ask: "remove-person"; readonly id: string };

/** Every signed-in person may read the list, whatever their role. */
export type PeopleAsk = PeopleChange | { readonly ask: "people" };

export const isPeopleChange = asksOf<PeopleChange>(
  "add-person",
  "change-role",
  "remove-person"
);

const Adding = Schema.fromJsonString(
  Schema.Struct({ login: Login, role: Role })
);

const Changing = Schema.fromJsonString(Schema.Struct({ role: Role }));

const STRICT = { onExcessProperty: "error" } as const;

const TOO_LONG = refuse(413, "The hub does not read that much.", {
  connection: "close",
});

const NOBODY = refuse(404, "Nobody on this hub has that id.");

const NO_ROW = refuse(404, "No row of the allow list has that id.");

const LAST_OWNER = refuse(
  409,
  "This is the only owner of this hub. Make somebody else an owner first."
);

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

/** What a signed-in request asks of a path `isPeople` takes, or the reply that refuses it. */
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

const LOWERED = `CREATE TABLE IF NOT EXISTS people_lowered (
  github TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (github, id)
)`;

const COLUMNS = "id, NULLIF(login, '') AS login, role";

const LEAVES_AN_OWNER = `(role <> 'owner' OR EXISTS (
  SELECT 1 FROM people AS other
  WHERE other.github = people.github AND other.role = 'owner' AND other.id <> people.id
))`;

const Person = Schema.Struct({
  id: Schema.String,
  login: Schema.NullOr(Schema.String),
  role: Role,
});

type Person = typeof Person.Type;

const persons = Schema.decodeUnknownSync(Schema.Array(Person));

const ids = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ id: Schema.String }))
);

const Account = Schema.fromJsonString(
  Schema.Struct({ id: Schema.Int, login: Schema.String, type: Schema.String })
);

type Named = Pick<Person, "id"> & { readonly login: string };

const NOT_FOUND = 404;

/**
 * Who may use the hub, which only an owner of it changes. A login is null for an owner the settings
 * named by id, until GitHub says it.
 */
export interface People extends Members {
  readonly invites: Invites;
  readonly find: (id: string) => Option.Option<Person>;
  readonly all: () => readonly Person[];
  /** Adds `person` and says whether they were new. */
  readonly add: (person: Named & Pick<Person, "role">, now: number) => boolean;
  /**
   * Fails with the reply that says why, as for the last owner, who stays one. The invites of somebody
   * who is an owner no longer go too.
   */
  readonly change: (id: string, role: Role) => Result.Result<Person, Reply>;
  /**
   * Adds `person` with the role of the invite `token` opens, which it uses up. Both or neither. None
   * when no invite is theirs to take, or they have a role already.
   */
  readonly comeIn: (
    token: string,
    person: Named,
    now: number
  ) => Option.Option<Role>;
  /**
   * Fails as `change` does. An open invite and a row of the allow list for them alone go too, and no
   * other row lets them back in, nor may they ask to join, until an owner names their account.
   */
  readonly remove: (id: string) => Result.Result<Person, Reply>;
  readonly access: Access;
  /** Adds a row to the allow list. One that names an account makes it a person here and then. */
  readonly allow: (
    row: Pick<Allowed, "kind" | "named" | "role" | "who">,
    now: number
  ) => Option.Option<Allowed>;
  /**
   * Takes a row off the allow list and everybody who is in by it out of the hub, or changes nothing
   * and fails with the reply that says why.
   */
  readonly disallow: (id: string) => Result.Result<Allowed, Reply>;
  /** Gives somebody who asked to join `role`. None when they do not wait any more. */
  readonly accept: (
    id: string,
    role: Role,
    now: number
  ) => Option.Option<Person>;
  /** Says no to somebody who asked to join. None when they do not wait any more. */
  readonly refuse: (id: string, now: number) => Option.Option<Waiting>;
  /** Keeps a request to join. False when `user` may not ask, or too many wait. */
  readonly ask: (
    user: Pick<GitHubUser, "id" | "login">,
    note: string,
    now: number
  ) => boolean;
  /** Asks GitHub which account `login` names. */
  readonly lookUp: (
    login: string
  ) => Effect.Effect<Result.Result<Named, Reply>, never, Http>;
  /** Asks GitHub for each login the hub does not know, and keeps what it says in time. */
  readonly learnLogins: Effect.Effect<void, never, Http>;
}

const notSaid = (login: string) =>
  Result.fail(
    refuse(503, `GitHub did not say who ${login} is. Try again in a moment.`)
  );

const lookUpAt = (signIn: GitHubSignIn, login: string) =>
  Effect.gen(function* () {
    const answered = yield* askGitHub(
      signIn,
      `/users/${encodeURIComponent(login)}`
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

const loginAt = (signIn: GitHubSignIn, id: string) =>
  Effect.map(askGitHub(signIn, `/user/${id}`), (answered) =>
    answered.pipe(
      Option.flatMap(({ body }) => Schema.decodeUnknownOption(Account)(body)),
      Option.filter((account) => String(account.id) === id),
      Option.map(({ login }) => login)
    )
  );

const LEARN_MS = 2000;
const LEARN_AT_ONCE = 5;

const settledIn = (access: Access, id: string) => {
  access.welcome(id);
  access.dropRequest(id);
  access.forgetRowOf(id);
};

/**
 * An id means somebody only on the GitHub it came from, so each GitHub has people of its own. Each id
 * in `named` is made an owner, but for one that an owner removed or lowered. That is written down by
 * itself and not read from who is missing, since an older hub drops everybody in `named` at its
 * start. A hub left with no owner takes them all, or nobody could get back in.
 */
export const peopleIn = (
  { atomically, sql }: HubDatabase,
  signIn: Option.Option<GitHubSignIn>,
  named: ReadonlySet<string>
) => {
  const github = Option.match(signIn, {
    onNone: () => "",
    onSome: ({ hosts }) => hosts.web,
  });

  const book = recordIn({ atomically, sql });

  const owned = () =>
    sql(
      "SELECT 1 FROM people WHERE github = ? AND role = 'owner' LIMIT 1",
      github
    ).length > 0;

  const own = (id: string) => {
    sql(
      "INSERT INTO people (github, id, login, role, added) VALUES (?, ?, '', 'owner', 0) ON CONFLICT (github, id) DO UPDATE SET role = 'owner' WHERE role <> 'owner'",
      github,
      id
    );
    sql("DELETE FROM people_lowered WHERE github = ? AND id = ?", github, id);
    settledIn(accessIn(sql, github), id);
  };

  const bringIn = () => {
    const lowered = new Set(
      ids(sql("SELECT id FROM people_lowered WHERE github = ?", github)).map(
        ({ id }) => id
      )
    );

    for (const id of named) {
      if (!lowered.has(id)) {
        own(id);
      }
    }

    if (!owned()) {
      for (const id of named) {
        own(id);
      }
    }
  };

  const ready = madeOnce(() => {
    atomically(() => {
      sql(TABLE);
      sql(LOWERED);
      sql(INVITES_TABLE);

      for (const statement of [...RECORD_TABLES, ...ACCESS_TABLES]) {
        sql(statement);
      }

      if (Option.isSome(signIn)) {
        bringIn();
      }
    });
  });

  const reading = (...asked: Parameters<Sql>) => {
    ready();

    return sql(...asked);
  };

  const asking = (...asked: Parameters<Sql>) => persons(reading(...asked));

  const invites = invitesIn(reading, github);
  const access = accessIn(reading, github);

  const get = (id: string) =>
    Option.fromUndefinedOr(
      asking(
        `SELECT ${COLUMNS} FROM people WHERE github = ? AND id = ?`,
        github,
        id
      ).at(0)
    );

  const find = (id: string) =>
    Option.flatten(Option.liftThrowable(() => get(id))());

  const isOwner = (id: string) =>
    Option.exists(get(id), ({ role }) => role === "owner");

  const writing = <A>(id: string, write: () => A) => {
    ready();

    return atomically(() => {
      const was = isOwner(id);
      const made = write();
      const is = isOwner(id);

      if (was !== is) {
        sql(
          is
            ? "DELETE FROM people_lowered WHERE github = ? AND id = ?"
            : "INSERT OR IGNORE INTO people_lowered (github, id) VALUES (?, ?)",
          github,
          id
        );
        invites.dropBy(id);
      }

      return made;
    });
  };

  const adding = (
    { id, login, role }: Named & Pick<Person, "role">,
    now: number
  ) => {
    const isNew =
      asking(
        `INSERT INTO people (github, id, login, role, added) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
        github,
        id,
        login,
        role,
        now
      ).length > 0;

    if (isNew) {
      settledIn(access, id);
    }

    return isNew;
  };

  const takingOut = (id: string) => {
    const gone = asking(
      `DELETE FROM people WHERE github = ? AND id = ? AND ${LEAVES_AN_OWNER} RETURNING ${COLUMNS}`,
      github,
      id
    );

    if (gone.length > 0) {
      invites.dropFor(id);
      access.dropAccount(id);
      access.forgetRowOf(id);
    }

    return gone;
  };

  const changed = (id: string, write: () => readonly Person[]) =>
    Result.fromOption(Option.fromUndefinedOr(writing(id, write).at(0)), () =>
      Option.isSome(get(id)) ? LAST_OWNER : NOBODY
    );

  const standingOf = (id: string, now: number) => {
    if (access.isTurnedAway(id)) {
      return "refused" satisfies Standing;
    }

    if (Option.isSome(access.request(id, now))) {
      return "sent" satisfies Standing;
    }

    return (
      access.door() === "requests" ? "open" : "closed"
    ) satisfies Standing;
  };

  const written = (
    { id, login }: Named,
    { action, about }: Pick<Written, "about" | "action">,
    now: number
  ) => {
    book.end(
      book.begin(
        { id, login, kind: "person" },
        { about, action, machine: null },
        now
      ),
      200
    );
  };

  const arriving = (
    user: Named,
    addresses: Option.Option<readonly string[]>,
    now: number
  ) => {
    const { id, login } = user;
    const held = get(id);
    const row = access.rowOf(id);

    const isSettled = Option.match(held, {
      onNone: () => access.isTurnedAway(id),
      onSome: ({ role }) => role === "owner" || Option.isNone(row),
    });

    if (isSettled) {
      return true;
    }

    if (Option.isNone(addresses)) {
      return (
        Option.isNone(held) &&
        (!access.needsAddresses() ||
          access.door() === "requests" ||
          invites.isInvited(id, now))
      );
    }

    const matching = access.matching(addresses.value);

    if (Option.isSome(held) && Option.isSome(row)) {
      const { id: cameBy, named: allowed } = row.value;

      if (matching.some((each) => each.id === cameBy)) {
        return true;
      }

      takingOut(id);
      written(
        user,
        { action: "go-out", about: { allowed: forRecord(allowed) } },
        now
      );
    }

    const [by] = matching;

    if (by !== undefined) {
      const { role } = by;
      adding({ id, login, role }, now);
      access.cameBy(id, by.id);
      written(
        user,
        { action: "come-in", about: { role, allowed: forRecord(by.named) } },
        now
      );
    }

    return true;
  };

  const all = () =>
    asking(
      `SELECT ${COLUMNS} FROM people WHERE github = ? ORDER BY added, id`,
      github
    );

  const learn = (at: GitHubSignIn, id: string) =>
    Effect.flatMap(loginAt(at, id), (login) =>
      Effect.ignore(
        Effect.try(() =>
          Option.map(login, (known) =>
            asking(
              "UPDATE people SET login = ? WHERE github = ? AND id = ?",
              known,
              github,
              id
            )
          )
        )
      )
    );

  Option.liftThrowable(ready)();

  return {
    access,
    all,
    find,
    invites,
    isInvited: (id) =>
      Option.getOrElse(
        Option.liftThrowable(() => invites.isInvited(id, Date.now()))(),
        () => false
      ),
    takesRequests: () =>
      Option.getOrElse(
        Option.liftThrowable(() => access.door() === "requests")(),
        () => false
      ),
    standingOf: (id) =>
      Option.getOrElse(
        Option.liftThrowable(() => standingOf(id, Date.now()))(),
        () => "closed"
      ),
    needsAddresses: () =>
      Option.getOrElse(
        Option.liftThrowable(access.needsAddresses)(),
        () => false
      ),
    arrive: (user, addresses) =>
      Option.getOrElse(
        Option.liftThrowable(() => {
          ready();

          return atomically(() => arriving(user, addresses, Date.now()));
        })(),
        () => false
      ),
    isOwned: Option.liftThrowable(() => {
      ready();

      return owned();
    }),
    roleOf: (id) => Option.map(find(id), ({ role }) => role),
    add: (person, now) => writing(person.id, () => adding(person, now)),
    comeIn: (token, person, now) =>
      writing(person.id, () =>
        Option.isSome(get(person.id))
          ? Option.none()
          : Option.map(invites.take(token, person.id, now), ({ role }) => {
              adding({ ...person, role }, now);

              return role;
            })
      ),
    change: (id, role) =>
      changed(id, () => {
        const given = asking(
          `UPDATE people SET role = ? WHERE github = ? AND id = ? AND (? = 'owner' OR ${LEAVES_AN_OWNER}) RETURNING ${COLUMNS}`,
          role,
          github,
          id,
          role
        );

        if (role === "owner") {
          access.forgetRowOf(id);
        }

        return given;
      }),
    remove: (id) =>
      changed(id, () => {
        const gone = takingOut(id);

        if (gone.length > 0) {
          access.turnAway(id);
        }

        return gone;
      }),
    allow: (row, now) =>
      writing(row.who, () => {
        const isAccount = row.kind === "account";

        if (isAccount && Option.isSome(get(row.who))) {
          return Option.none();
        }

        const added = access.allow(row);

        if (isAccount && Option.isSome(added)) {
          adding({ id: row.who, login: row.named, role: row.role }, now);
        }

        return Option.flatMap(added, ({ id }) => access.find(id));
      }),
    disallow: (id) => {
      ready();

      return atomically(() => {
        const row = access.find(id);

        if (Option.isNone(row)) {
          return Result.fail(NO_ROW);
        }

        const { kind, who } = row.value;

        if (kind === "account") {
          return Result.map(
            changed(who, () => takingOut(who)),
            () => row.value
          );
        }

        for (const person of access.inBy(id)) {
          if (!isOwner(person)) {
            takingOut(person);
          }
        }

        access.drop(id);

        return Result.succeed(row.value);
      });
    },
    accept: (id, role, now) =>
      writing(id, () =>
        Option.flatMap(access.request(id, now), ({ login }) => {
          adding({ id, login, role }, now);

          return get(id);
        })
      ),
    refuse: (id, now) => {
      ready();

      return atomically(() =>
        Option.map(access.request(id, now), (waiting) => {
          access.dropRequest(id);
          access.turnAway(id);

          return waiting;
        })
      );
    },
    ask: ({ id, login }, note, now) => {
      ready();

      return atomically(
        () =>
          Option.isNone(get(id)) &&
          standingOf(id, now) === "open" &&
          access.ask({ id, login, note }, now)
      );
    },
    lookUp: (login) =>
      Option.match(signIn, {
        onNone: () => Effect.succeed(notSaid(login)),
        onSome: (at) => lookUpAt(at, login),
      }),
    learnLogins: Option.match(signIn, {
      onNone: () => Effect.void,
      onSome: (at) =>
        Effect.suspend(() =>
          Effect.forEach(
            all().filter(({ login }) => login === null),
            ({ id }) => learn(at, id),
            { concurrency: LEARN_AT_ONCE, discard: true }
          )
        ).pipe(Effect.timeoutOption(LEARN_MS), Effect.asVoid),
    }),
  } satisfies People;
};

/** GitHub sign-in as `settings` has it, who may use the hub, and what to log about the two. */
export const membersIn = (database: HubDatabase, settings: GitHubSettings) => {
  const read = githubSignInOf(settings);
  const named = ownersNamedIn(settings);
  const signIn = Result.getSuccess(read);

  const people = peopleIn(
    database,
    signIn,
    Result.getOrElse(named, () => new Set<string>())
  );

  return {
    people,
    signIn,
    trouble: signInTrouble(read, named, people.isOwned()),
  };
};

const personIn = (asked: PeopleChange, people: People) =>
  asked.ask === "add-person"
    ? asked.login
    : Option.match(people.find(asked.id), {
        onNone: () => asked.id,
        onSome: ({ id, login }) => login ?? id,
      });

/** The change as the record keeps it, naming a person by login if it can. */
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

export const NOT_SAVED = refuse(
  503,
  "The hub could not read or save who may use it. Its disk may be full."
);

const listOf = (people: People) =>
  Effect.map(people.learnLogins, () => json(200, { people: people.all() }));

interface Asking {
  readonly people: People;
  readonly by: Option.Option<Asker>;
  readonly now: number;
}

export const NO_LONGER = refuse(
  403,
  "You are no longer an owner of this hub, so it changed nothing."
);

/** The id of whoever asks, when they are an owner still. */
export const stillOwner = (by: Asking["by"], people: People) => {
  const owners = people.all().filter(({ role }) => role === "owner");

  return Option.flatMap(by, (asker) =>
    asker.kind === "person" && owners.some(({ id }) => id === asker.id)
      ? Option.some(asker.id)
      : Option.none()
  );
};

const adding = (
  { login, role }: Extract<PeopleChange, { readonly ask: "add-person" }>,
  { by, now, people }: Asking
) =>
  Effect.map(people.lookUp(login), (found) => {
    if (Result.isFailure(found)) {
      return found.failure;
    }

    if (Option.isNone(stillOwner(by, people))) {
      return NO_LONGER;
    }

    const person = { ...found.success, role };

    return people.add(person, now)
      ? json(201, person)
      : refuse(
          409,
          `${person.login} may use this hub already. Change their role instead.`
        );
  });

const changing = (
  asked: Exclude<PeopleChange, { readonly ask: "add-person" }>,
  { by, people }: Asking
) => {
  if (Option.isNone(stillOwner(by, people))) {
    return NO_LONGER;
  }

  return Result.match(
    asked.ask === "change-role"
      ? people.change(asked.id, asked.role)
      : people.remove(asked.id),
    {
      onFailure: (refused) => refused,
      onSuccess: (person) => json(200, person),
    }
  );
};

/**
 * `recorded` checks the role a change needs before this, by what it was when the request came in. So
 * whoever asks must still be an owner where the change is written, also once GitHub has said who a
 * login is.
 */
export const answerPeople = (asked: PeopleAsk, asking: Asking) =>
  Effect.suspend(() => {
    if (asked.ask === "people") {
      return listOf(asking.people);
    }

    return asked.ask === "add-person"
      ? adding(asked, asking)
      : Effect.succeed(changing(asked, asking));
  }).pipe(Effect.catchDefect(() => Effect.succeed(NOT_SAVED)));
