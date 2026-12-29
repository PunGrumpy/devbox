import { calledOf, kindWords, placeWords, thingKey } from "@/lib/setups-view";

import { accountOf, isSameThing } from "../../../packages/machine/src/setup";
import type {
  Setup,
  SetupChange,
  Thing,
  ThingId,
} from "../../../packages/machine/src/setup";

const NAMED = 2;

/** `things` by name where they are one or two, and else how many of each kind. */
export const thingWords = (things: readonly Thing[]) =>
  things.length > NAMED
    ? kindWords(things)
    : things.map(calledOf).join(" and ");

const namedIn = (setup: Pick<Setup, "things">, id: ThingId) =>
  setup.things.find((thing) => isSameThing(thing, id)) ?? {
    about: null,
    id: id.id,
    kind: id.kind,
    name: id.kind === "account" ? accountOf(id.id).id : id.id,
  };

type Keep = NonNullable<SetupChange["what"]["keep"]>[number];

const KEEP_WORDS = [
  ["has", (thing, on) => `Kept ${thing} on ${on} alone`],
  ["not", (thing, on) => `Left ${thing} out on ${on}`],
  [null, (thing, on) => `Let ${thing} follow the setup on ${on} again`],
] as const satisfies readonly (readonly [
  Keep["want"],
  (thing: string, on: string) => string,
])[];

const keptWords = (
  setup: Pick<Setup, "things">,
  { add = [], keep = [] }: SetupChange["what"]
) => {
  const added = new Set(add.map(thingKey));

  return KEEP_WORDS.flatMap(([want, words]) => {
    const kept = keep.filter(
      (each) =>
        each.want === want && (want !== null || !added.has(thingKey(each)))
    );

    const things = new Map(kept.map((each) => [thingKey(each), each]));
    const machines = [...new Set(kept.map(({ machine }) => machine))];

    return kept.length === 0
      ? []
      : [
          words(
            thingWords(
              [...things.values()].map((thing) => namedIn(setup, thing))
            ),
            placeWords(machines)
          ),
        ];
  });
};

/**
 * What a change did, one sentence for each thing it did, without a full stop. The first is what it
 * was for.
 */
export const changeWords = (
  setup: Pick<Setup, "things">,
  { machines, what }: SetupChange
) => {
  const {
    add = [],
    drop = [],
    join = [],
    leave = [],
    name,
    renamed,
    shares,
  } = what;

  if (shares === false) {
    return ["Stopped sharing"];
  }

  const said = [
    shares === true
      ? `Made from ${placeWords(join.length === 0 ? machines : join)}`
      : null,
    name === undefined || shares === true ? null : `Named ${name}`,
    renamed === undefined
      ? null
      : `${renamed.from} joined the hub again as ${renamed.to}`,
    join.length === 0 || shares === true ? null : `${placeWords(join)} joined`,
    leave.length === 0 ? null : `${placeWords(leave)} left`,
    add.length === 0 ? null : `Added ${thingWords(add)}`,
    drop.length === 0
      ? null
      : `Took out ${thingWords(drop.map((thing) => namedIn(setup, thing)))}`,
  ].flatMap((words) => words ?? []);

  return [...said, ...keptWords(setup, what)];
};
