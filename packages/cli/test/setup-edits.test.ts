import { expect, test } from "bun:test";

import { isSameThing, THING_KINDS } from "@devbox/machine/setup.ts";
import type { ThingId, Want } from "@devbox/machine/setup.ts";
import { Option, Result } from "effect";

import { dotfilesIn } from "../src/hub/dotfiles-store.ts";
import type { NamedEdit } from "../src/hub/setup-edit.ts";
import type { KeptSetup } from "../src/hub/setups-store.ts";
import { seeded } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const ROUNDS = 60;
const STEPS = 25;
const MACHINES = ["edge-7", "desk-1", "laptop"] as const;
const IDS = ["codex:work_1", "codex:home_1"] as const;

const editFrom = (random: Random) => {
  const some = <T>(make: () => T) =>
    Array.from({ length: random.int(2) }, make);

  const ref = () => ({ kind: random.pick(THING_KINDS), id: random.pick(IDS) });
  const machine = () => random.pick<string>(MACHINES);

  const add = some(() => ({
    ...ref(),
    name: random.pick(["Work", "Home"]),
    about: null,
  }));

  const drop = some(ref).filter(
    (thing) => !add.some((each) => isSameThing(each, thing))
  );

  const keep = some(() => ({
    ...ref(),
    machine: machine(),
    want: random.pick<Want | null>(["has", "not", null]),
  }));

  const join = some(machine);
  const leave = some(machine).filter((name) => !join.includes(name));

  return { add, drop, join, keep, leave } satisfies NamedEdit;
};

type Edit = ReturnType<typeof editFrom>;

const empty = () => ({
  keeps: new Map<string, string>(),
  machines: new Set<string>(),
  things: new Map<string, string>(),
});

type Plain = ReturnType<typeof empty>;

const keyOf = ({ id, kind }: ThingId, machine = "") =>
  `${machine} ${kind} ${id}`;

const fits = ({ join, keep, leave }: Edit, plain: Plain, other: Plain) =>
  join.every((name) => !other.machines.has(name)) &&
  keep.every(
    ({ machine, want }) =>
      want === null ||
      join.includes(machine) ||
      (plain.machines.has(machine) && !leave.includes(machine))
  );

const after = (
  { add, drop, join, keep, leave }: Edit,
  { keeps, machines, things }: Plain
) => {
  const kept = new Map([
    ...keeps,
    ...keep.map(
      (each) => [keyOf(each, each.machine), each.want ?? ""] as const
    ),
  ]);

  return {
    keeps: new Map(
      [...kept].filter(
        ([key, want]) =>
          want !== "" && !leave.some((name) => key.startsWith(`${name} `))
      )
    ),
    machines: new Set(
      [...machines, ...join].filter((name) => !leave.includes(name))
    ),
    things: new Map([
      ...things,
      ...add.map((thing) => [keyOf(thing), `in ${thing.name}`] as const),
      ...drop.flatMap((thing) => {
        const last = things.get(keyOf(thing));

        return last === undefined
          ? []
          : [[keyOf(thing), last.replace("in ", "out ")] as const];
      }),
    ]),
  } satisfies Plain;
};

const plainOf = ({ keeps, machines, things }: KeptSetup) =>
  ({
    keeps: new Map<string, string>(
      keeps.map((keep) => [keyOf(keep, keep.machine), keep.want])
    ),
    machines: new Set(machines.map(({ name }) => name)),
    things: new Map(
      things.map((thing) => [keyOf(thing), `${thing.state} ${thing.name}`])
    ),
  }) satisfies Plain;

test("two setups hold what a plain list of each edit would, and nothing of one they refuse", () => {
  for (let seed = 1; seed <= ROUNDS; seed += 1) {
    const random = seeded(seed);
    const { setups } = dotfilesIn(databaseOver(memorySql()), Option.none());
    const plain = { one: empty(), two: empty() };

    setups.make("one", "One", {}, { at: 0, by: "user-4242" });
    setups.make("two", "Two", {}, { at: 0, by: "user-4242" });

    for (let at = 1; at <= STEPS; at += 1) {
      const id = random.pick<"one" | "two">(["one", "two"]);
      const edit = editFrom(random);
      const isFit = fits(edit, plain[id], id === "one" ? plain.two : plain.one);
      const did = setups.edit(id, edit, { at, by: "user-4242" });

      plain[id] = isFit ? after(edit, plain[id]) : plain[id];

      const [one, two] = setups.all().map(plainOf);

      expect({
        at,
        one,
        seed,
        two,
        isDone: did !== null && Result.isSuccess(did),
      }).toEqual({ ...plain, at, seed, isDone: isFit });
    }
  }
});
