import type { Role } from "@/lib/roles";

import type { Random } from "../../../../../packages/cli/test/search/search";
import type { LineState } from "./line";
import type { PageStep } from "./page";

const SECOND = 1000;

export const answer = (at: number) =>
  ({ at, do: "answer", lost: false }) as const;

export const finish = (works: boolean) => ({ do: "finish", works }) as const;
export const go = (to: string) => ({ do: "go", to }) as const;
export const hubIs = (now: LineState) => ({ do: "hub", now }) as const;

export const machine = (now: "gone" | "offline" | "online") =>
  ({ do: "machine", name: "edge-7", now }) as const;

export const press = (name: string) => ({ do: "press", name }) as const;
export const quiet = (on: boolean) => ({ do: "quiet", on }) as const;
export const roleIs = (now: Role) => ({ do: "role", role: now }) as const;
export const somebody = (what: string) => ({ do: "somebody", what }) as const;

export const type = (label: string, text: string) =>
  ({ do: "type", label, text }) as const;

export const wait = (seconds: number) =>
  ({ do: "wait", ms: seconds * SECOND }) as const;

/** What a search has a person do on its pages. */
export interface Doings {
  /** The names of what the person may press. */
  readonly buttons: readonly string[];
  readonly labels: readonly string[];
  readonly places: readonly string[];
  /** What a person sets out to do, among which everything else happens. */
  readonly plans: (random: Random) => readonly (readonly PageStep[])[];
  /** Where it all starts, when the plans do not say. */
  readonly start?: string;
  readonly texts: readonly string[];
  /** Whether a machine leaves, stops reporting and finishes what it was asked. */
  readonly withMachines?: boolean;
}

const oneOf = (random: Random, words: readonly string[]) =>
  words[random.int(words.length)] ?? "";

const planOf = (random: Random, { plans }: Doings) => {
  const all = plans(random);

  return all[random.int(all.length)] ?? [];
};

const pressOne = (random: Random, { buttons }: Doings) =>
  press(oneOf(random, buttons));

const ofMachine = (random: Random) =>
  random.pick<() => PageStep>([
    () => finish(random.chance(0.7)),
    () => quiet(random.chance(0.5)),
    () => machine(random.pick(["gone", "offline", "online"])),
  ])();

const anything = (random: Random, doings: Doings, others: readonly string[]) =>
  random.pick<() => PageStep>([
    () => pressOne(random, doings),
    () => pressOne(random, doings),
    () => somebody(oneOf(random, others)),
    () => wait(random.pick([1, 16])),
    () => hubIs(random.pick(["down", "quick", "slow"])),
    () => ({ ...answer(random.int(3)), lost: random.chance(0.2) }),
    () => go(oneOf(random, doings.places)),
    () => roleIs(random.pick(["viewer", "member", "owner"])),
    () => type(oneOf(random, doings.labels), oneOf(random, doings.texts)),
    () =>
      doings.withMachines === true
        ? ofMachine(random)
        : pressOne(random, doings),
    () =>
      doings.withMachines === true
        ? ofMachine(random)
        : somebody(oneOf(random, others)),
  ])();

/** One to three of the plans, with anything else that can happen between their steps. */
export const stepsAmong = (
  random: Random,
  doings: Doings,
  others: readonly string[]
) => [
  ...(doings.start === undefined ? [] : [go(doings.start), wait(1)]),
  ...Array.from({ length: 1 + random.int(3) }, () =>
    planOf(random, doings).flatMap((each) =>
      random.chance(0.35) ? [anything(random, doings, others), each] : [each]
    )
  ).flat(),
];
