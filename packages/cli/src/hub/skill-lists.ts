import type { Answer } from "@devbox/machine/http.ts";
import { okBody } from "@devbox/machine/http.ts";
import type { FolderHere } from "@devbox/machine/setup.ts";
import { NO_WORKSPACE, WORKSPACE_NOT_ALLOWED } from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { AsideTold } from "@devbox/machine/skill-aside.ts";
import { LinkTold } from "@devbox/machine/skill-link.ts";
import {
  MOST_SKILLS,
  SKILLS_CHANGED,
  skillsFields,
  SkillsList,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import type { AsideRow, SkillRow } from "@devbox/machine/skills-list.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Effect, Fiber, Option, Result, Schema } from "effect";

import {
  decodedName,
  LIST_GONE,
  refusalOf,
  sameMachine,
  UNKNOWN_TO_AN_OLDER_SPOKE,
} from "./act.ts";
import type { Kv } from "./enroll.ts";
import { json, refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import type { HubDatabase } from "./record.ts";
import { tableIn } from "./table.ts";

/** How long the hub waits for one page. */
export const PAGE_MS = 8000;

const MOST_MS = 60_000;

const MOST_STARTS = 3;

const MOST_KEPT_BYTES = 1_900_000;

const BYTES_WIDE = 2;

const MINUTE_MS = 60_000;

const SOONEST_MS = 50_000;

const WAITS_MS = [1, 5, 15, 60].map((minutes) => minutes * MINUTE_MS);

const LONGEST_WAIT_MS = 60 * MINUTE_MS;

const SKILLS = "skills:";

const Why = Schema.Literals([
  "not-allowed",
  "old-devbox",
  "no-answer",
  "changing",
  "unreadable",
]);

type Why = typeof Why.Type;

const Tried = Schema.NullOr(
  Schema.Struct({ at: Schema.Number, count: Schema.Number, why: Why })
);

const Kept = Schema.fromJsonString(
  Schema.Struct({
    list: Schema.NullOr(SkillsList),
    keptAt: Schema.Number,
    tried: Tried,
  })
);

type Kept = typeof Kept.Type;

const KeptBrief = Schema.fromJsonString(
  Schema.Struct({
    list: Schema.NullOr(Schema.Struct({ rev: Schema.String })),
    keptAt: Schema.Number,
    tried: Tried,
  })
);

const NOTHING: Kept = { list: null, keptAt: 0, tried: null };

const keyOf = (name: string) => `${SKILLS}${name.toLowerCase()}`;

const keptIn = (kv: Pick<Kv, "get">, name: string) =>
  Option.getOrElse(
    Schema.decodeUnknownOption(Kept)(kv.get(keyOf(name))),
    () => NOTHING
  );

const put = (kv: Kv, name: string, kept: Kept) => {
  kv.put(keyOf(name), Schema.encodeSync(Kept)(kept));
};

const KvRow = Schema.Struct({ key: Schema.String, value: Schema.String });

const kvRows = Schema.decodeUnknownSync(Schema.Array(KvRow));

/** The lists in the SQLite of a hub that has no other place for them. */
export const skillListsIn = ({ sql }: Pick<HubDatabase, "sql">) => {
  const { asking, one, reading } = tableIn(
    sql,
    "CREATE TABLE IF NOT EXISTS skill_lists (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    kvRows
  );

  return {
    get: (key) =>
      Option.getOrUndefined(
        one("SELECT key, value FROM skill_lists WHERE key = ?", key)
      )?.value,
    put: (key, value) => {
      reading(
        "INSERT INTO skill_lists (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        key,
        value
      );
    },
    delete: (key) => {
      reading("DELETE FROM skill_lists WHERE key = ?", key);
    },
    list: (prefix) =>
      asking(
        "SELECT key, value FROM skill_lists WHERE substr(key, 1, length(?)) = ?",
        prefix,
        prefix
      ).map(({ key, value }) => [key, value]),
  } satisfies Kv;
};

/** Drops the list of the machine `name`, and what came of asking it. */
export const dropSkills = (kv: Kv, name: string) => {
  kv.delete(keyOf(name));
};

/** Drops the lists of all machines but `names`, for a hub no machine tells that it left. */
export const dropOtherSkills = (kv: Kv, names: readonly string[]) => {
  const known = new Set(names.map(keyOf));

  for (const [key] of kv.list(SKILLS)) {
    if (!known.has(key)) {
      kv.delete(key);
    }
  }
};

const isWithin = (since: number, ms: number, now: number) =>
  now >= since && now - since < ms;

const isSkillsDue = (kv: Kv, name: string, rev: string, now: number) => {
  const { keptAt, list, tried } = Option.getOrElse(
    Schema.decodeUnknownOption(KeptBrief)(kv.get(keyOf(name))),
    () => NOTHING
  );

  if (list?.rev === rev) {
    if (tried !== null) {
      put(kv, name, { ...keptIn(kv, name), tried: null });
    }

    return false;
  }

  if (tried !== null) {
    const wait = WAITS_MS[tried.count - 1] ?? LONGEST_WAIT_MS;

    return !isWithin(tried.at, wait, now);
  }

  return !isWithin(keptAt, SOONEST_MS, now);
};

/** What came of asking a machine for its list. */
export type SkillsRead = Result.Result<SkillsList, Why>;

const keepSkills = (
  kv: Kv,
  name: string,
  {
    now,
    read,
    rev,
  }: {
    readonly now: number;
    readonly read: SkillsRead;
    readonly rev: string | null;
  }
) => {
  const before = keptIn(kv, name);

  const failed = (why: Why) => ({
    why,
    at: now,
    count: Math.min((before.tried?.count ?? 0) + 1, WAITS_MS.length),
  });

  Result.match(read, {
    onFailure: (why) => {
      if (rev !== null) {
        put(kv, name, { ...before, tried: failed(why) });
      }
    },
    onSuccess: (list) => {
      const isSaid = rev === null || list.rev === rev;
      const tried = isSaid ? null : failed("changing");

      put(
        kv,
        name,
        before.list?.rev === list.rev
          ? { ...before, tried }
          : { list, tried, keptAt: now }
      );
    },
  });
};

const Page = Schema.fromJsonString(SkillsPage);

const REFUSALS: ReadonlyMap<string, Why> = new Map([
  [WORKSPACE_NOT_ALLOWED, "not-allowed"],
  [SKILLS_CHANGED, "changing"],
  [UNKNOWN_TO_AN_OLDER_SPOKE, "old-devbox"],
  [NO_WORKSPACE, "old-devbox"],
]);

const whyOf = (answered: Option.Option<Answer>) =>
  Option.match(refusalOf(answered), {
    onNone: () => (Option.isNone(answered) ? "no-answer" : "unreadable"),
    onSome: ({ error }) => REFUSALS.get(error) ?? "no-answer",
  });

const isInOrder = (skills: readonly SkillRow[]) =>
  skills.every(({ name }, i) => {
    const before = skills[i - 1];

    return before === undefined || before.name < name;
  });

const aboutOf = ({ accounts, knowsSources, left, rev }: SkillsList) =>
  JSON.stringify([rev, left, knowsSources, accounts]);

const isWhole = ({ accounts, next, skills }: SkillsPage) =>
  (next === null || skills.length > 0) &&
  skills.every(({ seenBy }) => seenBy.every((at) => at < accounts.length));

const isUpTo = (next: number | null, skills: readonly SkillRow[]) =>
  (next ?? skills.length) === skills.length &&
  skills.length <= MOST_SKILLS &&
  isInOrder(skills);

const keptBytes = (text: string) =>
  Math.max(new TextEncoder().encode(text).length, text.length * BYTES_WIDE);

const NO_ANSWER: SkillsRead = Result.fail("no-answer");

/** Sends a machine a request for its skills. None when no answer came. */
export type AskSkills<R> = (
  fields: Fields
) => Effect.Effect<Option.Option<Answer>, never, R>;

const readOnce = <R>(ask: AskSkills<R>) =>
  Effect.gen(function* () {
    const skills: SkillRow[] = [];
    const aside: AsideRow[] = [];
    let about = Option.none<string>();
    let rev: string | null = null;
    let bytes = 0;

    for (;;) {
      const answered: Option.Option<Answer> = yield* ask(
        skillsFields({ rev, from: skills.length })
      );

      const page: Option.Option<SkillsPage> = Option.flatMap(
        okBody(answered),
        Schema.decodeUnknownOption(Page)
      );

      if (Option.isNone(page)) {
        return Result.fail(whyOf(answered)) satisfies SkillsRead;
      }

      const { next, ...list } = page.value;
      const said = aboutOf(list);
      skills.push(...list.skills);
      aside.push(...(list.aside ?? []));
      bytes += keptBytes(JSON.stringify(list));

      if (
        Option.getOrElse(about, () => said) !== said ||
        !isWhole(page.value) ||
        !isUpTo(next, skills) ||
        bytes > MOST_KEPT_BYTES
      ) {
        return Result.fail("unreadable" satisfies Why) satisfies SkillsRead;
      }

      if (next === null) {
        const whole = { ...list, skills };

        return Result.succeed(
          list.aside === undefined ? whole : { ...whole, aside }
        ) satisfies SkillsRead;
      }

      about = Option.some(said);
      ({ rev } = list);
    }
  });

/**
 * Every skill of a machine, page by page. It begins again when the skills changed between two pages,
 * three times at most, and takes a minute at most. A list that lacks a page, or holds one twice, is none.
 */
export const readSkills = <R>(ask: AskSkills<R>) =>
  Effect.gen(function* () {
    let read: SkillsRead = Result.fail("changing");

    for (let start = 0; start < MOST_STARTS; start += 1) {
      read = yield* readOnce(ask);

      if (Result.isSuccess(read) || read.failure !== "changing") {
        break;
      }
    }

    return read;
  }).pipe(
    Effect.timeoutOption(MOST_MS),
    Effect.map(Option.getOrElse(() => NO_ANSWER))
  );

/** What the hub's log says when a list cannot be kept. It names no skill, whatever the storage said. */
export const SKILLS_NOT_KEPT =
  "the hub could not keep the list of a machine's skills";

const stored = <A>(run: () => A) =>
  Effect.try({ try: run, catch: () => SKILLS_NOT_KEPT });

/** A machine that said which list it has, and how to ask it for that. */
export interface Asking<R> {
  readonly name: string;
  /** The `rev` it said, or null after a request that may have changed its skills, to ask it at once. */
  readonly rev: string | null;
  readonly ask: AskSkills<R>;
  /** Whether the hub still keeps something of that machine, once an answer came. */
  readonly isKept: () => boolean;
}

/**
 * Asks a machine for its list where one is due, and keeps what comes. A machine is asked once at a
 * time, however often it says what it has. A `rev` of null is always due, and what an ask that began
 * before it still brings is not kept, since it may be older. It fails with `SKILLS_NOT_KEPT` alone.
 */
export const newSkillsAsker = (kv: Kv, now: () => number) => {
  const asking = new Map<string, symbol>();

  return <R>({ ask, isKept, name, rev }: Asking<R>) =>
    Effect.gen(function* () {
      const key = keyOf(name);

      if (
        rev !== null &&
        (asking.has(key) ||
          !(yield* stored(() => isSkillsDue(kv, name, rev, now()))))
      ) {
        return;
      }

      const mine = Symbol(key);
      const isNewest = () => asking.get(key) === mine;
      asking.set(key, mine);

      yield* readSkills(ask).pipe(
        Effect.flatMap((read) =>
          stored(() => {
            if (isNewest() && isKept()) {
              keepSkills(kv, name, { read, rev, now: now() });
            }
          })
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (isNewest()) {
              asking.delete(key);
            }
          })
        )
      );
    });
};

/** How long the reply to a request that changes skills waits for the new list, which the page reads next. */
export const LIST_WAIT_MS = 3000;

const Linked = Schema.fromJsonString(LinkTold);

const Moved = Schema.fromJsonString(AsideTold);

const NO_REPLIES = new Set([502, 504]);

const mayHaveNewList = ({ body, status }: Reply) =>
  status === LIST_GONE ||
  NO_REPLIES.has(status) ||
  Option.isSome(Schema.decodeUnknownOption(Moved)(body)) ||
  Option.exists(
    Schema.decodeUnknownOption(Linked)(body),
    ({ skills }) => skills > 0
  );

/**
 * The reply of `changing`, a request that changes skills, after `list` asked the machine for its new
 * list where it may have one: it changed some, its list was another than the person saw, or no answer came.
 * That goes on by itself where it takes longer than `LIST_WAIT_MS`.
 */
export const withListAfter = <E, R, R2>(
  changing: Effect.Effect<Reply, E, R>,
  list: Effect.Effect<void, never, R2>
) =>
  Effect.gen(function* () {
    const reply = yield* changing;

    if (mayHaveNewList(reply)) {
      const asking = yield* Effect.forkDetach(list);
      yield* Effect.timeoutOption(Fiber.join(asking), LIST_WAIT_MS);
    }

    return reply;
  });

/** What of a machine the read of its skills needs. */
export type Telling = Pick<Machine, "name" | "skills" | "spoke">;

const isNewer = (list: SkillsList | null, readAt: string) =>
  list !== null && Date.parse(list.readAt) > Date.parse(readAt);

const stateOf = ({ list, tried }: Kept, { skills, spoke }: Telling) => {
  if (skills === undefined) {
    return "untold";
  }

  if (
    list?.rev === skills.rev ||
    (tried === null && isNewer(list, skills.readAt))
  ) {
    return "current";
  }

  return spoke === "untrusted" ? "untrusted" : (tried?.why ?? "asking");
};

const shortOf = ({
  aside: _aside,
  asideLeft: _asideLeft,
  cutAt: _cutAt,
  skills,
  ...list
}: SkillsList) => ({
  ...list,
  skills: skills.map(
    ({
      description: _description,
      isCut: _isCut,
      isLink: _isLink,
      keptBy: _keptBy,
      ownOf: _ownOf,
      ...skill
    }) => skill
  ),
});

const listingOf = (kv: Pick<Kv, "get">, machine: Telling) => {
  const kept = keptIn(kv, machine.name);
  const state = stateOf(kept, machine);

  const list =
    kept.list !== null && kept.list.rev === machine.skills?.rev
      ? { ...kept.list, readAt: machine.skills.readAt }
      : kept.list;

  return { list, state, machine: machine.name };
};

/**
 * What the skills folder of a machine holds now, for `standingsOf`, or null where the hub cannot tell:
 * a list speaks for the folder only while the machine says that it is still the one it has.
 */
export const folderIn = (
  kv: Pick<Kv, "get">,
  { name, skills }: Pick<Machine, "name" | "skills">
) => {
  const { list } = skills === undefined ? NOTHING : keptIn(kv, name);

  return skills === undefined || list === null || list.rev !== skills.rev
    ? null
    : ({
        knowsSources: list.knowsSources,
        left: list.left,
        skills: list.skills,
        unread: skills.unread,
      } satisfies FolderHere);
};

const inShort = ({ list, ...listing }: ReturnType<typeof listingOf>) => ({
  ...listing,
  list: list === null ? null : shortOf(list),
});

const PATH = /^\/api\/machines\/(?<name>[^/]+)\/skills$/u;

/** Whether a path is that of the skills of a machine. */
export const isSkillsOf = (pathname: string) => PATH.test(pathname);

/**
 * The reply to a signed-in `GET /api/machines/<name>/skills`: the list the hub keeps of that machine,
 * and those of the others without what their skills are for. `state` is `current` where the machine
 * last said that this is its list, and the list then has the time the machine last said so, or where the
 * hub read the list after that, as it does once somebody changed its skills. It is `asking` until the first try, `untold`
 * where the machine does not say what it has, as one that is off may not, `untrusted` where it takes
 * no request from this hub, and else why the last try gave none. `list` is then the one before, or
 * null. It asks no machine, so it answers for one that is off.
 */
export const skillsReply = (
  { method, pathname }: { readonly method: string; readonly pathname: string },
  kv: Pick<Kv, "get">,
  machines: readonly Telling[]
) => {
  if (method !== "GET") {
    return refuse(405, "Use GET.", { allow: "GET" });
  }

  const name = Option.getOrElse(
    decodedName(PATH.exec(pathname)?.groups?.name ?? ""),
    () => ""
  );

  const asked =
    machines.find((machine) => machine.name === name) ??
    machines.find((machine) => sameMachine(machine.name, name));

  return asked === undefined
    ? refuse(404, "No machine has that name.")
    : json(200, {
        ...listingOf(kv, asked),
        others: machines.flatMap((machine) =>
          machine === asked ? [] : [inShort(listingOf(kv, machine))]
        ),
      });
};
