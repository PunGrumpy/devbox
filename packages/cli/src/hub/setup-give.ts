import type { Inventory } from "@devbox/machine/inventory.ts";
import { waitsForRestart, whyStopped } from "@devbox/machine/run-tail.ts";
import {
  accountOf,
  isSameThing,
  restartsT3,
  standingsOf,
  THING_KINDS,
} from "@devbox/machine/setup.ts";
import type {
  MachineHere,
  Setup,
  SetupItem,
  Stand,
  ThingId,
  ThingKind,
} from "@devbox/machine/setup.ts";
import {
  AGENT_ANSWER_TOO_LONG,
  AGENT_BAD_STATUS,
  AGENT_DROPPED,
  AGENT_NOT_CONNECTED,
  AGENT_TIMED_OUT,
  ALREADY_RUNNING,
  ASKED_TOO_OFTEN,
  BUSY,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Effect, Option, Result, Schema } from "effect";

import { copyFields, refusalOf, sameMachine, spokeReply } from "./act.ts";
import type { Told } from "./ask.ts";
import type { Kv } from "./enroll.ts";
import type { People } from "./people.ts";
import type { HubDatabase, RecordBook } from "./record.ts";
import { idsOf } from "./setup-things.ts";
import { MOST_TRIES, without } from "./setup-waits.ts";
import type { Sent, WaitChange, WaitRow } from "./setup-waits.ts";
import type { KeptSetup, Setups } from "./setups-store.ts";
import { folderIn } from "./skill-lists.ts";

/** A machine as a hub lists it, with what its daemon.json allows where a devboxd reports it. */
export type Taker = Machine & {
  readonly host?: Pick<Inventory, "ops"> | undefined;
};

/** What a hub that gives machines what waits for them works with. */
export interface GivingHub<R> {
  readonly setups: Setups;
  readonly people: Pick<People, "find">;
  readonly record: Pick<RecordBook, "begin" | "end">;
  readonly atomically: HubDatabase["atomically"];
  readonly skillLists: Pick<Kv, "get">;
  /**
   * Signs a `copy` for the machine and sends it. `isStill` is asked once the machine gave its number
   * and right before the request is signed.
   */
  readonly send: (
    machine: Taker,
    fields: Fields,
    isStill: () => boolean
  ) => Effect.Effect<Told, never, R>;
  readonly now: () => number;
}

/** What one look at a machine gave it. */
export type Given =
  | { readonly kind: "started"; readonly run: string | null }
  | { readonly kind: "nothing" };

/** Gives machines what people pressed for. */
export interface Giver<R> {
  /**
   * Looks at one machine, settles the request that went to it last, and sends one more at most. It
   * fails with `WAITS_NOT_KEPT` alone.
   */
  readonly look: (looking: Looking) => Effect.Effect<Given, string, R>;
  /** Which of `things` a machine of the setup may still lack, all of them while it is off. */
  readonly lacks: (
    setup: KeptSetup,
    name: string,
    machines: readonly Taker[],
    things: readonly ThingId[]
  ) => readonly ThingId[];
}

const MINUTE_MS = 60_000;

const UNKNOWN_MS = 2 * MINUTE_MS;

const AGAIN_MS = 20_000;

const UNSAID_MS = 10 * MINUTE_MS;

const DONE = 200;

const NOTHING = { kind: "nothing" } as const satisfies Given;

/** What the hub's log says when it cannot read or write what waits. It names no thing. */
export const WAITS_NOT_KEPT =
  "the hub could not read or write what waits for its machines";

/** Whether the person with that GitHub id is an owner of the hub now. */
export const isOwner = (people: Pick<People, "find">, id: string) =>
  Option.exists(people.find(id), ({ role }) => role === "owner");

const isBusy = ({ runs, settingUp }: Pick<Taker, "runs" | "settingUp">) =>
  settingUp || runs?.some(({ status }) => status === "running") === true;

const isAllowed = ({ host }: Pick<Taker, "host">) =>
  host?.ops?.includes(WORKSPACE_ENTRY) !== false;

/**
 * Why a machine that is on takes no copy from this hub, however long one waits, or null when it does
 * or is off.
 */
export const takesNothing = (machine: Taker) => {
  const { name } = machine;

  if (machine.state === "offline" || machine.spoke === null) {
    return null;
  }

  if (machine.spoke !== "trusted") {
    return `${name} does not trust this hub's key, so it takes nothing from it.`;
  }

  if (!isAllowed(machine)) {
    return `${name} does not let this hub change what it has.`;
  }

  return machine.chosen === null || machine.copying === undefined
    ? `The devbox on ${name} is too old for this. Update it, then try again.`
    : null;
};

const canTake = (machine: Taker) =>
  machine.state !== "offline" &&
  machine.spoke === "trusted" &&
  takesNothing(machine) === null;

const isListed = ({ things }: Pick<KeptSetup, "things">, thing: ThingId) =>
  things.some((item) => item.state === "in" && isSameThing(item, thing));

const standsOn = (
  setup: Setup,
  name: string,
  machines: readonly MachineHere[]
) => {
  const standings =
    standingsOf(setup, machines).find(({ machine }) =>
      sameMachine(machine, name)
    )?.standings ?? [];

  return (thing: ThingId) =>
    standings.find((each) => isSameThing(each.thing, thing))?.stand;
};

const lackedOn = (
  setup: KeptSetup,
  name: string,
  machines: readonly MachineHere[],
  things: readonly ThingId[]
) => {
  const standOf = standsOn(
    { ...setup, waits: [], files: null },
    name,
    machines
  );

  const left = things.filter((thing) => {
    const stand = standOf(thing);

    return (
      stand === null ||
      stand?.answer === "missing" ||
      stand?.answer === "on-its-way"
    );
  });

  return { left, standOf };
};

const isThere = (stand: Stand | null | undefined) =>
  stand?.answer === "has" || stand?.answer === "sign-in";

const hasNow = (things: readonly ThingId[], machine: MachineHere) =>
  standsOn(
    {
      id: "",
      name: "",
      files: null,
      keeps: [],
      waits: [],
      machines: [{ name: machine.name, at: "", by: "" }],
      things: things.map((thing) => ({
        ...thing,
        name: thing.id,
        about: null,
        at: "",
        by: "",
        state: "in" as const,
      })),
    },
    machine.name,
    [machine]
  );

const idsFor = (things: readonly ThingId[], kind: ThingKind) =>
  things.flatMap((thing) => (thing.kind === kind ? [thing.id] : []));

const accountsIn = (things: readonly SetupItem[]) =>
  things.flatMap(({ about, id, kind, name }) => {
    if (kind !== "account") {
      return [];
    }

    const account = { ...accountOf(id), name };

    return [about === null ? account : { ...account, color: about }];
  });

const fieldsOf = (
  things: readonly SetupItem[],
  restart: boolean,
  machine: Taker
) =>
  copyFields(
    JSON.stringify({
      agents: idsFor(things, "agent"),
      apps: idsFor(things, "app"),
      tools: idsFor(things, "tool"),
      skills: idsFor(things, "skill"),
      accounts: accountsIn(things),
      restart,
    }),
    machine
  );

const inOrder = (things: readonly SetupItem[]) =>
  things.toSorted(
    (a, b) => THING_KINDS.indexOf(a.kind) - THING_KINDS.indexOf(b.kind)
  );

const hasT3 = ({ chosen, t3 }: Taker, things: readonly ThingId[]) =>
  t3 !== null ||
  chosen?.apps.includes("t3") === true ||
  things.some(({ id, kind }) => kind === "app" && id === "t3");

interface Part {
  readonly things: readonly SetupItem[];
  readonly fields: Fields;
}

const partOf = (
  things: readonly SetupItem[],
  restart: boolean,
  machine: Taker
) => {
  let part = Option.none<Part>();

  for (const thing of inOrder(things)) {
    const before = Option.match(part, {
      onNone: () => [],
      onSome: (held) => held.things,
    });

    if (thing.kind !== "account" || hasT3(machine, before)) {
      const next = [...before, thing];
      const fields = fieldsOf(next, restart, machine);

      if (Result.isSuccess(fields)) {
        part = Option.some({ things: next, fields: fields.success });
      }
    }
  }

  return part;
};

const NOT_A_TRY: ReadonlySet<string> = new Set([
  AGENT_NOT_CONNECTED,
  ALREADY_RUNNING,
  ASKED_TOO_OFTEN,
  BUSY,
]);

const MAY_HAVE_STARTED: ReadonlySet<string> = new Set([
  AGENT_ANSWER_TOO_LONG,
  AGENT_BAD_STATUS,
  AGENT_DROPPED,
  AGENT_TIMED_OUT,
]);

const Started = Schema.fromJsonString(Schema.Struct({ run: Schema.String }));
const Refused = Schema.fromJsonString(Schema.Struct({ error: Schema.String }));

const ACCEPTED = 202;

interface Ready {
  readonly row: string;
  readonly machine: Taker;
  readonly fields: Fields;
  readonly sent: Sent;
}

/** A machine to look at. */
export interface Looking {
  readonly name: string;
  readonly machines: () => readonly Taker[];
  /**
   * The row somebody just pressed for, and whether they agreed that T3 Code restarts, for a look that
   * no report began. Such a look sends that row or nothing.
   */
  readonly press?: { readonly row: string; readonly restart: boolean };
}

type Run = NonNullable<Machine["runs"]>[number];

const troubleOf = ({ name }: Pick<Machine, "name">, run: Run | undefined) => {
  if (run === undefined) {
    return `${name} did not say that it started, and still does not have it.`;
  }

  return run.status === "failed"
    ? whyStopped(run.tail ?? [])
    : `${name} says that it is done, and still does not have it.`;
};

const holdOf = (
  row: Pick<WaitRow, "needsRestart">,
  held: readonly ThingId[],
  left: readonly ThingId[]
) => {
  if (row.needsRestart === "said") {
    return row.needsRestart;
  }

  return held.length > 0 && held.length === left.length ? "rule" : null;
};

const stored = <A>(run: () => A) =>
  Effect.try({ try: run, catch: () => WAITS_NOT_KEPT });

/**
 * Gives machines what people pressed for. A look at a machine first settles the request that went to it
 * last, by what the machine reports now, and then sends one more at most: the oldest row that passes
 * the five checks of `docs/hub.md`, or as much of it as one request carries. The row is marked in the
 * database before anything is sent, so two looks at once, or a hub that stops in between, send nothing
 * twice. Only the look that a press itself begins may ask T3 Code to restart.
 *
 * A request that was not answered may still start for as long as a signed one is good, so the hub waits
 * `UNKNOWN_MS` before it calls that a try. A report that says a run ended can hold a list from before
 * that, so what is not there yet counts as a try only `AGAIN_MS` later, or `UNSAID_MS` later while the
 * machine does not say whether it has a thing.
 */
export const newGiver = <R>({
  atomically,
  now,
  people,
  record,
  send,
  setups,
  skillLists,
}: GivingHub<R>) => {
  const withFolders = (machines: readonly Taker[]) =>
    machines.map((each) => ({ ...each, folder: folderIn(skillLists, each) }));

  const written = (row: WaitRow, arrived: readonly ThingId[], sent: Sent) => {
    const name = setups.all().find(({ id }) => id === row.set)?.name;

    const at = now();

    const line = record.begin(
      { kind: "person", id: row.byId, login: row.by },
      {
        action: "given",
        machine: row.machine,
        about: {
          setup: name ?? row.set,
          things: idsOf(arrived),
          waited: String(Math.max(0, sent.at - row.at)),
        },
      },
      at
    );

    record.end(line, DONE);
  };

  const change = (row: Pick<WaitRow, "id">, changed: WaitChange) => {
    setups.waits.change(row.id, changed);
  };

  const settled = (row: WaitRow, sent: Sent, machine: Taker & MachineHere) => {
    const at = now();
    const run = machine.runs?.find(({ id }) => id === sent.run);

    if (isBusy(machine) || (run === undefined && at - sent.at < UNKNOWN_MS)) {
      return false;
    }

    const standOf = hasNow(sent.things, machine);
    const arrived = sent.things.filter((thing) => isThere(standOf(thing)));
    const lacks = without(sent.things, arrived);
    const isUnsaid = lacks.some((thing) => standOf(thing) === null);
    const waited = sent.doneAt === null ? 0 : at - sent.doneAt;

    if (
      lacks.length > 0 &&
      (sent.doneAt === null || waited < (isUnsaid ? UNSAID_MS : AGAIN_MS))
    ) {
      if (sent.doneAt === null) {
        change(row, { sent: { ...sent, doneAt: at } });
      }

      return false;
    }

    if (arrived.length > 0) {
      written(row, arrived, sent);
    }

    const tail = run?.status === "failed" ? (run.tail ?? []) : [];

    change(row, {
      sent: null,
      things: without(row.things, arrived),
      tries: arrived.length > 0 ? 0 : row.tries + 1,
      trouble: lacks.length === 0 ? null : troubleOf(machine, run),
      needsRestart:
        lacks.length > 0 && waitsForRestart(tail) ? "said" : row.needsRestart,
    });

    return true;
  };

  const isOwed = ({ byId, things, until }: WaitRow) =>
    until > now() && things.length > 0 && isOwner(people, byId);

  const setupFor = (row: WaitRow, machine: Taker) =>
    Option.fromUndefinedOr(
      setups
        .all()
        .find(
          ({ id, machines }) =>
            id === row.set &&
            machines.some(({ name }) => sameMachine(name, machine.name))
        )
    ).pipe(Option.filter(() => canTake(machine)));

  const readyIn = (
    row: WaitRow,
    machine: Taker & MachineHere,
    machines: readonly MachineHere[],
    restart: boolean
  ) =>
    Option.flatMap(
      isOwed(row) ? setupFor(row, machine) : Option.none(),
      (setup) => {
        const { left, standOf } = lackedOn(
          setup,
          machine.name,
          machines,
          row.things
        );

        const lacks = left.filter(
          (thing) => standOf(thing)?.answer === "missing"
        );

        const held = restart
          ? []
          : lacks.filter((thing) => restartsT3(machine, thing));

        const goes = without(lacks, held);
        const needsRestart = holdOf(row, held, left);

        if (
          left.length < row.things.length ||
          needsRestart !== row.needsRestart
        ) {
          change(row, { needsRestart, things: left });
        }

        return isBusy(machine) ||
          row.tries >= MOST_TRIES ||
          needsRestart !== null
          ? Option.none()
          : partOf(
              setup.things.filter((item) =>
                goes.some((thing) => isSameThing(item, thing))
              ),
              restart,
              machine
            );
      }
    );

  const looked = ({ machines, name, press }: Looking) => {
    const { waits } = setups;

    if (waits.forMachine(name).length === 0) {
      return Option.none<Ready>();
    }

    const all = withFolders(machines());

    const machine = all.find((each) => sameMachine(each.name, name));

    return atomically(() => {
      waits.expire(now());

      if (machine === undefined || machine.state === "offline") {
        return Option.none<Ready>();
      }

      for (const row of waits.forMachine(name)) {
        if (
          row.sent !== null &&
          (press !== undefined || !settled(row, row.sent, machine))
        ) {
          return Option.none<Ready>();
        }
      }

      const restart = press?.restart === true;

      for (const row of waits.forMachine(name)) {
        const part =
          press === undefined || press.row === row.id
            ? readyIn(row, machine, all, restart)
            : Option.none<Part>();

        if (Option.isSome(part)) {
          const { fields, things } = part.value;

          const sent = {
            at: now(),
            run: null,
            doneAt: null,
            things: things.map(({ id, kind }) => ({ id, kind })),
          } satisfies Sent;

          change(row, { sent });

          return Option.some<Ready>({ fields, machine, sent, row: row.id });
        }
      }

      return Option.none<Ready>();
    });
  };

  const isStill = ({ machine, row, sent }: Ready) =>
    Option.getOrElse(
      Option.liftThrowable(() => {
        const { all, waits } = setups;

        return Option.exists(waits.one(row), (waiting) => {
          const setup = all().find(({ id }) => id === waiting.set);

          const isIn = (thing: ThingId) =>
            waiting.things.some((each) => isSameThing(each, thing)) &&
            setup !== undefined &&
            isListed(setup, thing) &&
            !setup.keeps.some(
              (keep) =>
                sameMachine(keep.machine, machine.name) &&
                isSameThing(keep, thing)
            );

          return (
            waiting.until > now() &&
            isOwner(people, waiting.byId) &&
            setup?.machines.some(({ name }) =>
              sameMachine(name, machine.name)
            ) === true &&
            sent.things.every(isIn)
          );
        });
      })(),
      () => false
    );

  const answered = (
    { machine, row: id, sent }: Ready,
    { answered: said, sent: wasSent }: Told
  ) => {
    const row = Option.getOrNull(setups.waits.one(id));

    if (row === null) {
      return NOTHING;
    }

    const error = Option.getOrNull(refusalOf(said))?.error ?? "";

    if (!wasSent || NOT_A_TRY.has(error)) {
      change(row, { sent: null });

      return NOTHING;
    }

    if (Option.isNone(said) || MAY_HAVE_STARTED.has(error)) {
      return NOTHING;
    }

    const reply = spokeReply("copy", machine.name, said);
    const body = String(reply.body);

    if (reply.status === ACCEPTED) {
      const run = Option.match(Schema.decodeUnknownOption(Started)(body), {
        onNone: () => null,
        onSome: (started) => started.run,
      });

      change(row, { sent: { ...sent, run } });

      return { run, kind: "started" } satisfies Given;
    }

    change(row, {
      sent: null,
      tries: row.tries + 1,
      trouble: Option.match(Schema.decodeUnknownOption(Refused)(body), {
        onNone: () => null,
        onSome: (refused) => refused.error,
      }),
    });

    return NOTHING;
  };

  const look = (looking: Looking) =>
    Effect.gen(function* () {
      const ready = yield* stored(() => looked(looking));

      if (Option.isNone(ready)) {
        return NOTHING satisfies Given;
      }

      const { fields, machine } = ready.value;
      const told = yield* send(machine, fields, () => isStill(ready.value));

      return yield* stored(() => atomically(() => answered(ready.value, told)));
    });

  return {
    look,
    lacks: (setup, name, machines, things) =>
      lackedOn(setup, name, withFolders(machines), things).left,
  } satisfies Giver<R>;
};
