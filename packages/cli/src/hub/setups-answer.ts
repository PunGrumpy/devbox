import { accountOf } from "@devbox/machine/setup.ts";
import type { Setup, SetupFiles, ThingId } from "@devbox/machine/setup.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Effect, Option, Result } from "effect";

import { movedLists } from "./dotfiles-move.ts";
import { newSetId } from "./dotfiles-store.ts";
import type { Dotfiles, VersionRow } from "./dotfiles-store.ts";
import { json, refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import { NO_LONGER, stillOwner } from "./people.ts";
import type { People } from "./people.ts";
import { loginOf, recorded } from "./record.ts";
import type { Asker, Change, RecordBook } from "./record.ts";
import { leastFor } from "./roles.ts";
import type { NamedEdit } from "./setup-edit.ts";
import { NO_SETUP } from "./setups-ask.ts";
import type { SetupsAsk, SetupsChange } from "./setups-ask.ts";
import type { KeptSetup } from "./setups-store.ts";

export interface SetupsAsking {
  /** Whose store holds the setups too, since the files of a setup are a set of dotfiles. */
  readonly dotfiles: Dotfiles;
  readonly record: RecordBook;
  readonly people: People;
  readonly by: Option.Option<Asker>;
  readonly now: () => number;
  /** Every machine the hub lists. */
  readonly machines: () => readonly Pick<Machine, "name">[];
}

const NOT_ANSWERED = refuse(
  503,
  "The hub could not read or save its setups. Its disk may be full."
);

const NOT_FOR_AGENTS = refuse(
  403,
  "An agent's token reads and changes no setup."
);

const using = <A>(run: () => A) =>
  Effect.try({ catch: () => NOT_ANSWERED, try: run });

const filesOf = ({ at, bytes, by, files, hash, n, what }: VersionRow) =>
  ({
    n,
    hash,
    by,
    what,
    files,
    bytes,
    at: new Date(at).toISOString(),
  }) satisfies SetupFiles;

const shown = (
  { id, keeps, machines, name, things }: KeptSetup,
  dotfiles: Dotfiles
) =>
  ({
    id,
    name,
    things: things.map((thing) => ({ ...thing })),
    keeps: keeps.map((keep) => ({ ...keep })),
    machines: machines.map((machine) => ({ ...machine })),
    waits: [],
    files: Option.getOrNull(Option.map(dotfiles.newest(id), filesOf)),
  }) satisfies Setup;

const listing = ({ dotfiles }: SetupsAsking) =>
  using(() =>
    json(200, {
      setups: dotfiles.setups.all().map((kept) => shown(kept, dotfiles)),
    })
  );

const changesTo = (
  { before, id }: Extract<SetupsAsk, { readonly ask: "setup-changes" }>,
  { dotfiles: { setups } }: SetupsAsking
) =>
  using(() => {
    if (!setups.all().some((setup) => setup.id === id)) {
      return NO_SETUP;
    }

    const changes = setups.changes(id, before);
    const oldest = changes.at(-1)?.id;

    const isLast =
      oldest === undefined || setups.changes(id, Number(oldest)).length === 0;

    return json(200, {
      changes,
      before: isLast ? null : oldest,
    });
  });

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const known = (edit: NamedEdit, { machines }: SetupsAsking) => {
  const listed = machines().map(({ name }) => name);

  const named = (name: string) =>
    listed.find((each) => isMachine(each, name)) ?? name;

  const stranger = edit.join?.find(
    (name) => !listed.some((each) => isMachine(each, name))
  );

  return stranger === undefined
    ? Result.succeed({
        ...edit,
        join: edit.join?.map(named) ?? [],
        keep:
          edit.keep?.map((keep) => ({
            ...keep,
            machine: named(keep.machine),
          })) ?? [],
      } satisfies NamedEdit)
    : Result.fail(
        refuse(
          422,
          `Nothing was saved. This hub has no machine named ${stranger}.`
        )
      );
};

const conflict = (why: string) => refuse(409, `Nothing was saved. ${why}`);

const saying = ({ by, now }: SetupsAsking) => ({
  at: now(),
  by: loginOf(by),
});

const changing = (asked: SetupsChange, asking: SetupsAsking) =>
  using(() => {
    const { by, dotfiles, people } = asking;
    const { setups } = dotfiles;

    if (Option.isNone(stillOwner(by, people))) {
      return NO_LONGER;
    }

    if (asked.ask === "remove-setup") {
      return setups.stop(asked.id, saying(asking))
        ? json(200, { id: asked.id })
        : NO_SETUP;
    }

    const edit = known(
      asked.ask === "add-setup" ? asked.first : asked.edit,
      asking
    );

    if (Result.isFailure(edit)) {
      return edit.failure;
    }

    if (asked.ask === "add-setup") {
      const id = newSetId();

      return Result.match(
        setups.make(id, asked.name, edit.success, saying(asking)),
        { onFailure: conflict, onSuccess: () => json(201, { id }) }
      );
    }

    const did = setups.edit(asked.id, edit.success, saying(asking));
    const now = setups.all().find(({ id }) => id === asked.id);

    if (did === null || now === undefined) {
      return NO_SETUP;
    }

    return Result.match(did, {
      onFailure: conflict,
      onSuccess: () => json(200, shown(now, dotfiles)),
    });
  });

const MOST_NAMED = 40;

const listOf = (words: readonly string[]) =>
  words.length > MOST_NAMED
    ? `${words.slice(0, MOST_NAMED).join(",")},+${words.length - MOST_NAMED}`
    : words.join(",");

const idsOf = (things: readonly ThingId[] = []) =>
  listOf(
    things.map(({ id, kind }) => (kind === "account" ? accountOf(id).id : id))
  );

const aboutEdit = ({ add, drop, join, keep, leave }: NamedEdit) =>
  Object.fromEntries(
    Object.entries({
      added: idsOf(add),
      dropped: idsOf(drop),
      kept: idsOf(keep),
      joined: listOf(join ?? []),
      left: listOf(leave ?? []),
    }).filter(([, ids]) => ids !== "")
  );

const nameOf = (id: string, { dotfiles }: SetupsAsking) =>
  Option.getOrElse(
    Option.flatMap(Option.liftThrowable(dotfiles.sets)(), (sets) =>
      Option.fromNullishOr(sets.find((set) => set.id === id)?.name)
    ),
    () => id
  );

const changeOf = (asked: SetupsChange, asking: SetupsAsking) => {
  const setup =
    asked.ask === "add-setup" ? asked.name : nameOf(asked.id, asking);

  if (asked.ask === "remove-setup") {
    return {
      action: asked.ask,
      machine: null,
      about: { setup },
    } satisfies Change;
  }

  const edit = asked.ask === "add-setup" ? asked.first : asked.edit;
  const about: Change["about"] = { setup, ...aboutEdit(edit) };

  return {
    action: asked.ask,
    machine: null,
    about: edit.name === undefined ? about : { ...about, name: edit.name },
  } satisfies Change;
};

const answering = (asked: SetupsAsk, asking: SetupsAsking) => {
  if (asked.ask === "setups") {
    return listing(asking);
  }

  return asked.ask === "setup-changes"
    ? changesTo(asked, asking)
    : changing(asked, asking);
};

const isAgent = (by: SetupsAsking["by"]) =>
  Option.exists(by, ({ kind }) => kind === "agent");

/**
 * Answers what `setupsAsk` reads. An agent gets none of it, the reads too, since the lists name every
 * account. The record holds the ids of accounts, as a name may be an email.
 */
export const answerSetups = (asked: SetupsAsk, asking: SetupsAsking) => {
  const { by, dotfiles, now, record } = asking;

  if (isAgent(by)) {
    return Effect.succeed<Reply>(NOT_FOR_AGENTS);
  }

  const change =
    asked.ask === "setups" || asked.ask === "setup-changes"
      ? Option.none<Change>()
      : Option.some<Change>(changeOf(asked, asking));

  return recorded(
    record,
    { by, now, asked: { change, least: leastFor(asked.ask) } },
    Effect.andThen(
      Effect.mapError(movedLists(dotfiles), () => NOT_ANSWERED),
      answering(asked, asking)
    ).pipe(Effect.catch(Effect.succeed<Reply>))
  );
};
