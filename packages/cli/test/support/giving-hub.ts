import { copyAskOf } from "@devbox/daemon/copy.ts";
import { Http } from "@devbox/machine/http.ts";
import { accountOf, isSameThing } from "@devbox/machine/setup.ts";
import type { ThingId } from "@devbox/machine/setup.ts";
import {
  ALREADY_RUNNING,
  handOut,
  newChallenges,
  verifyRequest,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import type { Challenges } from "@devbox/machine/signed.ts";
import type { Run } from "@devbox/machine/vitals.ts";
import { Down } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { constVoid } from "effect/Function";

import { dotfilesIn, NOT_SEALED } from "../../src/hub/dotfiles-store.ts";
import { peopleIn } from "../../src/hub/people.ts";
import { askerOf, recordIn } from "../../src/hub/record.ts";
import { Calls } from "../../src/hub/relay.ts";
import type { Line } from "../../src/hub/relay.ts";
import type { Role } from "../../src/hub/roles.ts";
import type { NamedEdit } from "../../src/hub/setup-edit.ts";
import { newGiver } from "../../src/hub/setup-give.ts";
import type { Taker } from "../../src/hub/setup-give.ts";
import { overSocket } from "../../src/hub/setup-send.ts";
import { answerSetups } from "../../src/hub/setups-answer.ts";
import type { SetupsAsk } from "../../src/hub/setups-ask.ts";
import { SIGNED_IN } from "./callers.ts";
import { SIGNER, snapshotAt } from "./hubs.ts";
import { readJson } from "./json.ts";
import { memoryKv } from "./kv.ts";
import { databaseOver, memorySql } from "./record.ts";
import { thing } from "./setups.ts";

/** The id of the one setup these hubs have. */
export const SETUP = "0123456789ab";

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

/** Three people who may press, by the number in their GitHub id. */
export const OWNERS = ["4242", "4343", "4444"] as const;

export type Owner = (typeof OWNERS)[number];

const callerOf = (id: Owner, role: Role) => ({
  ...SIGNED_IN,
  role,
  user: { ...SIGNED_IN.user, id, login: `user-${id}` },
});

/** A copy as the hub signs it for a machine. */
export interface Signed {
  readonly machine: string;
  readonly things: readonly ThingId[];
  readonly restart: boolean;
  readonly signature: string;
}

/** A copy a machine was sent and could verify. */
interface Copy extends Signed {
  readonly at: number;
  readonly body: string;
}

type Doing = "answers" | "holds" | "hides its answer" | "refuses";

/**
 * A machine as it is, whatever the hub heard of it. `held` are the frames it `holds`, and `heard` counts
 * all it got. T3 Code runs there with `hasT3`, and with `saysAccounts` it says which accounts it has.
 */
export interface Box {
  isOn: boolean;
  isAllowed: boolean;
  isTrusting: boolean;
  readonly hasT3: boolean;
  does: Doing;
  has: readonly ThingId[];
  runs: readonly Run[];
  runningFor: readonly ThingId[];
  readonly held: Down[];
  saysAccounts: boolean;
  heard: number;
  readonly line: Line;
}

const idsOf = (things: readonly ThingId[], kind: ThingId["kind"]) =>
  things.flatMap((each) => (each.kind === kind ? [each.id] : []));

const isOneOf = (things: readonly ThingId[], one: ThingId) =>
  things.some((each) => isSameThing(each, one));

const Shown = Schema.Struct({
  setups: Schema.Array(
    Schema.Struct({
      waits: Schema.Array(
        Schema.Struct({
          by: Schema.String,
          state: Schema.String,
          tries: Schema.Number,
          trouble: Schema.NullOr(Schema.String),
          until: Schema.String,
        })
      ),
    })
  ),
});

const NO_HTTP = Layer.succeed(Http, {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("this hub dials nothing"),
});

const namedIn = (body: string) => {
  const {
    at: _at,
    do: _do,
    nonce: _nonce,
    ...fields
  } = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))
  )(body);

  const { accounts, add, restart } = Result.getOrThrow(copyAskOf(fields));

  return {
    restart,
    things: [
      ...add.agents.map((id) => ({ id, kind: "agent" as const })),
      ...add.apps.map((id) => ({ id, kind: "app" as const })),
      ...add.tools.map((id) => ({ id, kind: "tool" as const })),
      ...accounts.map(({ driver, id }) => ({
        id: `${driver}:${id}`,
        kind: "account" as const,
      })),
    ] satisfies readonly ThingId[],
  };
};

const SILENT_MS = 3 * MINUTE;

const breath = async () => {
  await Bun.sleep(0);
  await Bun.sleep(0);
};

/**
 * A hub with one setup and machines that share it, over the socket each holds to the hub. A machine
 * checks each signed request as its spoke does and works on one at a time until `finish`. The hub knows
 * of a machine what it said in its last `report`, and that it is off a few minutes after that. `restart` starts the hub again on what it stored,
 * with whatever was on its way lost. `pass` moves the clock and ends what waits that long for an answer,
 * and `take` lets a machine that holds what it is sent work on the first of it. After `finish` a machine
 * has what it `gets`, which is all its run was for unless a test says less. `stored` is every row of
 * every table.
 */
export const givingHub = (
  machines: readonly string[],
  things: readonly ThingId[],
  {
    t3 = [],
    onSigned = constVoid,
  }: {
    readonly t3?: readonly string[];
    readonly onSigned?: (signed: Signed) => void;
  } = {}
) => {
  let now = Date.parse("2026-12-01T08:00:00.000Z");
  let started = 0;
  const sql = memorySql();
  const copies: Copy[] = [];
  const said = new Map<
    string,
    { readonly at: number; readonly tells: Taker }
  >();
  let challenges: Challenges = newChallenges();
  let looking: Promise<unknown>[] = [];

  const hubOf = () => {
    const life = { isOver: false };

    const calls = new Calls((run, ms) => {
      const timer = { run, at: now + ms };
      timers.add(timer);

      return () => {
        timers.delete(timer);
      };
    });

    const alive = databaseOver((statement, ...values) => {
      if (life.isOver) {
        throw new Error("this hub stopped");
      }

      return sql(statement, ...values);
    });

    const dotfiles = dotfilesIn(alive, Option.some(NOT_SEALED));
    const people = peopleIn(alive, Option.none(), new Set());
    const record = recordIn(alive);

    const give = newGiver({
      people,
      record,
      atomically: alive.atomically,
      now: () => now,
      setups: dotfiles.setups,
      skillLists: memoryKv(),
      send: overSocket(
        () => calls,
        (name) => {
          const box = boxes.get(name);

          return box?.isOn === true ? [box.line] : [];
        },
        SIGNER,
        () => now
      ),
    });

    return { alive, calls, dotfiles, give, life, people, record };
  };

  const timers = new Set<{
    readonly run: () => void;
    readonly at: number;
  }>();

  const boxes = new Map<string, Box>();

  const answer = (name: string, down: Down) => {
    const box = boxOf(name);

    if (down.ask === "challenge") {
      hub.calls.answer(box.line, {
        id: down.id,
        nonce: handOut(challenges, now),
      });

      return;
    }

    if (down.ask !== "do") {
      return;
    }

    const verdict = verifyRequest(
      down,
      [SIGNER.key],
      { wall: now, steady: now },
      challenges
    );

    const reply = (
      status: number,
      body: Readonly<Record<string, boolean | string>>
    ) => {
      if (box.does !== "hides its answer") {
        hub.calls.answer(box.line, {
          status,
          id: down.id,
          body: JSON.stringify(body),
        });
      }
    };

    if (!verdict.ok) {
      reply(403, { error: verdict.why });

      return;
    }

    ({ challenges } = verdict);
    copies.push({
      ...namedIn(down.body),
      at: now,
      machine: name,
      body: down.body,
      signature: down.signature ?? "",
    });

    if (box.does === "refuses") {
      reply(400, { error: "this machine takes no copy today" });
    } else if (box.runs.some(({ status }) => status === "running")) {
      reply(409, { error: ALREADY_RUNNING });
    } else {
      started += 1;

      const id = `20261201T080000000Z-${started.toString(16).padStart(6, "0")}`;
      box.runningFor = copies.at(-1)?.things ?? [];
      box.runs = [
        {
          id,
          what: "copy",
          status: "running",
          startedAt: new Date(now).toISOString(),
          endedAt: null,
          tail: [],
        },
        ...box.runs,
      ].slice(0, 5);
      reply(202, { asked: true, run: id });
    }
  };

  const boxOf = (name: string) => {
    const box = boxes.get(name);

    if (box === undefined) {
      throw new Error("no machine by that name");
    }

    return box;
  };

  for (const name of machines) {
    const box: Box = {
      isOn: true,
      isAllowed: true,
      isTrusting: true,
      hasT3: t3.includes(name),
      does: "answers",
      has: [],
      runs: [],
      runningFor: [],
      held: [],
      saysAccounts: true,
      heard: 0,
      line: {
        send: (frame) => {
          const down = Schema.decodeUnknownSync(Down)(frame);
          box.heard += 1;

          if (down.ask === "do") {
            onSigned({
              ...namedIn(down.body),
              machine: name,
              signature: down.signature ?? "",
            });
          }

          if (box.does === "holds") {
            box.held.push(down);
          } else {
            queueMicrotask(() => {
              answer(name, down);
            });
          }
        },
      },
    };

    boxes.set(name, box);
  }

  const [base] = snapshotAt(now).machines;

  if (base === undefined) {
    throw new Error("no machine to begin with");
  }

  const offline = (name: string) =>
    ({
      ...base,
      name,
      state: "offline",
      spoke: null,
      chosen: null,
    }) satisfies Taker;

  const tellsOf = (name: string) => {
    const box = boxOf(name);
    const { has } = box;

    return {
      ...base,
      name,
      state: "online",
      spoke: box.isTrusting ? "trusted" : "untrusted",
      host: { ops: box.isAllowed ? [WORKSPACE_ENTRY] : [] },
      t3: box.hasT3
        ? {
            environmentId: "env-1",
            label: name,
            version: "1.0.0",
            url: null,
            latencyMs: null,
            link: null,
          }
        : null,
      chosen: {
        agents: idsOf(has, "agent"),
        apps: [...(box.hasT3 ? ["t3"] : []), ...idsOf(has, "app")],
        tools: idsOf(has, "tool"),
        skills: null,
        skillRefs: [],
        anyTool: true,
      },
      installed: { agents: idsOf(has, "agent"), tools: idsOf(has, "tool") },
      runs: box.runs,
      copying: { off: [], unlisted: 0, signsIn: true },
      ...(box.hasT3 &&
        box.saysAccounts && {
          accounts: idsOf(has, "account").map((each) => ({
            ...accountOf(each),
            name: each,
            plan: null,
            signedIn: false,
            limits: [],
            checkedAt: null,
          })),
        }),
    } satisfies Taker;
  };

  let hub = hubOf();

  for (const id of OWNERS) {
    hub.people.add({ id, login: `user-${id}`, role: "owner" }, now);
  }

  const known = () =>
    machines.map((name) => {
      const last = said.get(name);

      return last === undefined || now - last.at > SILENT_MS
        ? offline(name)
        : last.tells;
    });

  const setups = () => hub.dotfiles.setups;

  setups().make(
    SETUP,
    "Everyday",
    {
      add: things.map(({ id, kind }) => thing(kind, id)),
      join: machines,
      keep: [],
    },
    { at: now, by: "user-4242" }
  );

  const settle = async () => {
    const all = looking;
    looking = [];
    await Promise.all(all);
  };

  const report = async (name: string) => {
    said.set(name, { at: now, tells: tellsOf(name) });

    const looked = Effect.runPromise(
      hub.give.look({ name, machines: known }).pipe(Effect.option)
    );

    looking.push(looked);

    await looked;
  };

  const ask = async (asked: SetupsAsk, by: Owner = "4242") => {
    const role = Option.getOrNull(hub.people.find(by))?.role ?? "viewer";

    const reply = await Effect.runPromise(
      answerSetups(asked, {
        atomically: hub.alive.atomically,
        by: askerOf(callerOf(by, role)),
        dotfiles: hub.dotfiles,
        give: hub.give,
        machines: known,
        now: () => now,
        people: hub.people,
        record: hub.record,
      }).pipe(Effect.provide(NO_HTTP))
    );

    return { status: reply.status, body: String(reply.body) };
  };

  return {
    ask,
    breath,
    copies,
    report,
    settle,
    box: boxOf,
    now: () => now,
    press: async (
      names: readonly string[],
      wanted: readonly ThingId[] = things,
      {
        by = "4242",
        restart = false,
      }: { readonly by?: Owner; readonly restart?: boolean } = {}
    ) =>
      await ask(
        {
          ask: "give",
          id: SETUP,
          asked: { restart, machines: names, things: wanted },
        },
        by
      ),
    edit: (edit: NamedEdit) => {
      setups().edit(SETUP, edit, { at: now, by: "user-4242" });
    },
    role: (id: Owner, role: Role) =>
      Result.isSuccess(hub.people.change(id, role)),
    setup: () => {
      const [setup] = setups().all();

      if (setup === undefined) {
        throw new Error("the setup is gone");
      }

      return setup;
    },
    rows: () => machines.flatMap((name) => setups().waits.forMachine(name)),
    pass: async (ms: number) => {
      now += ms;

      for (const timer of timers) {
        if (timer.at <= now) {
          timers.delete(timer);
          timer.run();
        }
      }

      await breath();
    },
    take: async (name: string) => {
      const down = boxOf(name).held.shift();

      if (down !== undefined) {
        answer(name, down);
      }

      await breath();
    },
    turnOff: (name: string) => {
      const box = boxOf(name);
      box.isOn = false;
      box.held.length = 0;
      said.delete(name);
      hub.calls.drop(box.line);
    },
    turnOn: (name: string) => {
      boxOf(name).isOn = true;
    },
    finish: (
      name: string,
      {
        gets,
        tail = [],
      }: {
        readonly gets?: readonly ThingId[];
        readonly tail?: readonly string[];
      } = {}
    ) => {
      const box = boxOf(name);
      const arrives = gets ?? box.runningFor;
      const isDone = box.runningFor.every((each) => isOneOf(arrives, each));

      box.has = [
        ...box.has,
        ...arrives.filter((each) => !isOneOf(box.has, each)),
      ];
      box.runs = box.runs.map((run) =>
        run.status === "running"
          ? {
              ...run,
              tail,
              endedAt: new Date(now).toISOString(),
              status: isDone || tail.length === 0 ? "ok" : "failed",
            }
          : run
      );
      box.runningFor = [];
    },
    restart: () => {
      hub.life.isOver = true;

      for (const box of boxes.values()) {
        box.held.length = 0;
      }

      hub = hubOf();
      looking = [];
    },
    shown: async () => {
      const { body } = await ask({ ask: "setups" });

      return readJson(Shown, body).setups.flatMap(({ waits }) => waits);
    },
    recorded: () =>
      hub.record.read(null, now).map(({ about, action, by, machine }) => ({
        about,
        action,
        by,
        machine,
      })),
    stored: () =>
      JSON.stringify(
        sql("SELECT name FROM sqlite_master WHERE type = 'table'").flatMap(
          (table) =>
            sql(
              `SELECT * FROM ${Schema.decodeUnknownSync(Schema.Struct({ name: Schema.String }))(table).name}`
            )
        )
      ),
  };
};
