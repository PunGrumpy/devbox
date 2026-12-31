import type { Http } from "@devbox/machine/http.ts";
import { isSameThing, MAX_SETUP_WAITS } from "@devbox/machine/setup.ts";
import type { GiveAnswer, Setup, SetupFiles } from "@devbox/machine/setup.ts";
import { Array as Arr, Effect, Option, Result } from "effect";

import { movedLists } from "./dotfiles-move.ts";
import { newSetId } from "./dotfiles-store.ts";
import type { Dotfiles, VersionRow } from "./dotfiles-store.ts";
import { json, refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import { NO_LONGER, stillOwner } from "./people.ts";
import type { People } from "./people.ts";
import { loginOf, recorded } from "./record.ts";
import type { Asker, Change, HubDatabase, RecordBook } from "./record.ts";
import { leastFor } from "./roles.ts";
import type { NamedEdit } from "./setup-edit.ts";
import { isOwner, takesNothing } from "./setup-give.ts";
import type { Given, Giver, Taker } from "./setup-give.ts";
import { idsOf, listOf } from "./setup-things.ts";
import { shownWait } from "./setup-waits.ts";
import { NO_SETUP, NO_WAIT } from "./setups-ask.ts";
import type { GivingAsk, SetupsAsk, SetupsChange } from "./setups-ask.ts";
import type { KeptSetup } from "./setups-store.ts";

export interface SetupsAsking {
  /** Whose store holds the setups too, since the files of a setup are a set of dotfiles. */
  readonly dotfiles: Dotfiles;
  readonly record: RecordBook;
  readonly people: People;
  readonly by: Option.Option<Asker>;
  readonly now: () => number;
  readonly atomically: HubDatabase["atomically"];
  /** Every machine the hub lists. */
  readonly machines: () => readonly Taker[];
  /** Sends a machine what waits for it, by the same rows. */
  readonly give: Giver<Http>;
}

const NOT_ANSWERED = refuse(
  503,
  "The hub could not read or save its setups. Its disk may be full."
);

const NOT_FOR_AGENTS = refuse(
  403,
  "An agent's token reads and changes no setup."
);

const NOT_SENT = { kind: "nothing" } as const satisfies Given;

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
  { dotfiles, now, people }: SetupsAsking
) =>
  ({
    id,
    name,
    things: things.map((thing) => ({ ...thing })),
    keeps: keeps.map((keep) => ({ ...keep })),
    machines: machines.map((machine) => ({ ...machine })),
    waits: dotfiles.setups.waits
      .inSetup(id, now())
      .map((row) => shownWait(row, (person) => isOwner(people, person))),
    files: Option.getOrNull(Option.map(dotfiles.newest(id), filesOf)),
  }) satisfies Setup;

const listing = (asking: SetupsAsking) =>
  using(() =>
    json(200, {
      setups: asking.dotfiles.setups.all().map((kept) => shown(kept, asking)),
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
      onSuccess: () => json(200, shown(now, asking)),
    });
  });

const NOTHING_LEFT =
  "Nothing of that is in this setup any more. Look at it again, then press.";

const TOO_MANY_WAIT = `${MAX_SETUP_WAITS} presses wait for it already. Take one back first.`;

interface Kept {
  readonly machine: string;
  readonly wait: string;
}

const keeping = (
  { asked, id }: Extract<GivingAsk, { readonly ask: "give" }>,
  asking: SetupsAsking,
  machines: readonly Taker[]
) => {
  const { by, dotfiles, give, now, people } = asking;
  const { all, waits } = dotfiles.setups;
  const owner = stillOwner(by, people);
  const setup = all().find((each) => each.id === id);

  if (Option.isNone(owner)) {
    return NO_LONGER;
  }

  if (setup === undefined) {
    return NO_SETUP;
  }

  const things = setup.things.flatMap(({ id: thing, kind, state }) =>
    state === "in" &&
    asked.things.some((each) => isSameThing(each, { kind, id: thing }))
      ? [{ kind, id: thing }]
      : []
  );

  if (things.length === 0) {
    return refuse(409, NOTHING_LEFT);
  }

  const keep = (name: string) => {
    const machine = setup.machines.find((each) => isMachine(each.name, name));
    const taker = machines.find((each) => isMachine(each.name, name));

    if (machine === undefined) {
      return Result.fail(`${name} does not share this setup.`);
    }

    const why = taker === undefined ? null : takesNothing(taker);

    if (why !== null) {
      return Result.fail(why);
    }

    const lacks = give.lacks(setup, machine.name, machines, things);

    if (lacks.length === 0) {
      return Result.fail(`${machine.name} lacks none of it.`);
    }

    const wait = newSetId();

    const isKept = waits.add({
      id: wait,
      set: id,
      machine: machine.name,
      things: lacks,
      byId: owner.value,
      by: loginOf(by),
      at: now(),
    });

    return isKept
      ? Result.succeed<Kept>({ wait, machine: machine.name })
      : Result.fail(TOO_MANY_WAIT);
  };

  const named = asked.machines.filter(
    (name, i) =>
      !asked.machines.slice(0, i).some((other) => isMachine(name, other))
  );

  const [kept, refused] = Arr.partition(named, (name) =>
    Result.mapError(keep(name), (why) => ({ why, machine: name }))
  );

  return { kept, refused };
};

const giving = (
  asked: Extract<GivingAsk, { readonly ask: "give" }>,
  asking: SetupsAsking
) =>
  Effect.gen(function* () {
    const machines = yield* using(asking.machines);

    const made = yield* using(() =>
      asking.atomically(() => keeping(asked, asking, machines))
    );

    if ("status" in made) {
      return made;
    }

    const { kept, refused } = made;
    const [first] = refused;

    if (kept.length === 0 && first !== undefined) {
      return json(409, {
        refused,
        started: [],
        waits: [],
        error: first.why,
      });
    }

    const looked = yield* Effect.forEach(
      kept,
      ({ machine, wait }) =>
        asking.give
          .look({
            name: machine,
            machines: () => machines,
            press: { row: wait, restart: asked.asked.restart },
          })
          .pipe(
            Effect.orElseSucceed(() => NOT_SENT),
            Effect.map((given) => ({ given, machine, wait }))
          ),
      { concurrency: "unbounded" }
    );

    return json(202, {
      refused,
      started: looked.flatMap(({ given, machine }) =>
        given.kind === "started" ? [{ machine, run: given.run }] : []
      ),
      waits: looked.flatMap(({ given, machine, wait }) =>
        given.kind === "started" ? [] : [{ machine, wait }]
      ),
    } satisfies GiveAnswer);
  });

const cancelling = (
  { id, wait }: Extract<GivingAsk, { readonly ask: "cancel-wait" }>,
  { by, dotfiles, now, people }: SetupsAsking
) =>
  using(() => {
    if (Option.isNone(stillOwner(by, people))) {
      return NO_LONGER;
    }

    return dotfiles.setups.waits.takeBack(id, wait, now())
      ? json(200, { id: wait })
      : NO_WAIT;
  });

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

const waitOf = (
  { id, wait }: Extract<GivingAsk, { readonly ask: "cancel-wait" }>,
  { dotfiles }: SetupsAsking
) =>
  Option.filter(
    Option.flatten(
      Option.liftThrowable(() => dotfiles.setups.waits.one(wait))()
    ),
    ({ set }) => set === id
  );

const pressOf = (asked: GivingAsk, asking: SetupsAsking) => {
  const setup = nameOf(asked.id, asking);

  if (asked.ask === "give") {
    const { machines, things } = asked.asked;

    return {
      action: asked.ask,
      machine: null,
      about: { setup, machines: listOf(machines), things: idsOf(things) },
    } satisfies Change;
  }

  return Option.match(waitOf(asked, asking), {
    onNone: () =>
      ({ action: asked.ask, machine: null, about: { setup } }) satisfies Change,
    onSome: ({ machine, things }) =>
      ({
        machine,
        action: asked.ask,
        about: { setup, things: idsOf(things) },
      }) satisfies Change,
  });
};

const changeOf = (asked: SetupsChange | GivingAsk, asking: SetupsAsking) => {
  if (asked.ask === "give" || asked.ask === "cancel-wait") {
    return pressOf(asked, asking);
  }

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

  if (asked.ask === "setup-changes") {
    return changesTo(asked, asking);
  }

  if (asked.ask === "give") {
    return giving(asked, asking);
  }

  return asked.ask === "cancel-wait"
    ? cancelling(asked, asking)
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
