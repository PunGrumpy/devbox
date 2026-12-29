import { isTailscaleOnly } from "@/lib/machines";
import type { Machine, Storage } from "@/lib/machines";
import { isOffered } from "@/lib/storage-brief";
import type { Goes, Group } from "@/lib/storage-brief";

/** One thing that can go, as its machine lists it. `line` is what a request to clear names it by. */
export interface Line {
  readonly back: number | null;
  readonly kind: string;
  readonly line: number;
  readonly merged: string | null;
  readonly name: string;
  readonly pull: number | null;
  readonly repo: string | null;
  readonly thread: string | null;
}

/** The name of a list, and all that is on it. */
export interface WholeList {
  readonly lines: readonly Line[];
  readonly list: string;
}

/**
 * What a person chose of one kind: all of it or nothing, and the lines of the machine's list that
 * are the other way. `wanted` are lines of a list before, which are looked for on this one by what
 * they are, since a new list numbers them anew.
 */
export interface Choice {
  readonly but: readonly Line[];
  readonly isOn: boolean;
  readonly wanted: readonly Line[];
}

/** What a person chose, by kind. A kind that is not in it goes, since all that can go is ticked. */
export type Choices = ReadonlyMap<string, Choice>;

export const NO_CHOICES: Choices = new Map();

const EVERYTHING: Choice = { but: [], isOn: true, wanted: [] };

const NOTHING: Choice = { but: [], isOn: false, wanted: [] };

const choiceOf = (choices: Choices, kind: string) =>
  choices.get(kind) ?? EVERYTHING;

const withChoice = (choices: Choices, kind: string, choice: Choice) => {
  const others = [...choices].filter(([each]) => each !== kind);
  const isPlain = choice.isOn && choice.but.length + choice.wanted.length === 0;

  return new Map(
    isPlain ? others : [...others, [kind, choice] as const]
  ) satisfies Choices;
};

const isThis = ({ line }: Line) => {
  const number = line;

  return (each: Line) => each.line === number;
};

const isLike =
  ({ kind, name, repo }: Line) =>
  (each: Line) =>
    each.kind === kind && each.name === name && each.repo === repo;

const settledOn = (kind: string, choice: Choice, { lines }: WholeList) => {
  const { but, isOn } = choice;

  const isAll =
    but.length > 0 &&
    lines.every((each) => each.kind !== kind || but.some(isThis(each)));

  if (!isAll) {
    return choice;
  }

  return isOn ? NOTHING : EVERYTHING;
};

/** `choices` with all of `kinds` ticked, or none of them. */
export const chooseKinds = (
  choices: Choices,
  kinds: readonly string[],
  isOn: boolean
) => {
  let next = choices;

  for (const kind of kinds) {
    next = withChoice(next, kind, isOn ? EVERYTHING : NOTHING);
  }

  return next;
};

/** `choices` with one line ticked or not. `whole` is the machine's list once all of it is read. */
export const chooseLine = (
  choices: Choices,
  line: Line,
  isOn: boolean,
  whole: WholeList | null
) => {
  const { kind } = line;
  const choice = choiceOf(choices, kind);
  const others = choice.but.filter((each) => !isThis(line)(each));
  const but = choice.isOn === isOn ? others : [...others, line];

  if (whole === null) {
    return withChoice(choices, kind, { ...choice, but });
  }

  return withChoice(choices, kind, {
    ...settledOn(kind, { ...choice, but }, whole),
    wanted: choice.wanted.filter((each) => !isLike(line)(each)),
  });
};

/** `choices` for a newer list, before any of that is read: each line chosen by itself is looked for. */
export const choicesAnew = (choices: Choices) =>
  new Map(
    [...choices].map(([kind, { but, isOn, wanted }]) => [
      kind,
      {
        isOn,
        but: [],
        wanted: [...wanted.filter((each) => !but.some(isLike(each))), ...but],
      } satisfies Choice,
    ])
  ) satisfies Choices;

const found = ({ but, isOn, wanted }: Choice, line: Line) => {
  if (!wanted.some(isLike(line))) {
    return { but, isOn, wanted } satisfies Choice;
  }

  return !isOn && but.some(isLike(line))
    ? {
        isOn,
        but: but.filter((each) => !isLike(line)(each)),
        wanted: wanted.filter((each) => !isLike(line)(each)),
      }
    : { but: [...but, line], isOn, wanted };
};

/**
 * `choices` with what a person chose on an older list found among `lines`, the next ones read of this
 * one. Where two lines cannot be told apart, both stay. What is not found once the `whole` of it is
 * read is gone.
 */
export const choicesAmong = (
  choices: Choices,
  lines: readonly Line[],
  whole: WholeList | null
) => {
  let next = choices;

  for (const line of lines) {
    next = withChoice(next, line.kind, found(choiceOf(next, line.kind), line));
  }

  if (whole !== null) {
    for (const [kind, choice] of next) {
      next = withChoice(next, kind, {
        ...settledOn(kind, choice, whole),
        wanted: [],
      });
    }
  }

  return next;
};

/** Whether `choices` name lines of an older list, which have to be found on the machine's newest. */
export const isAnyWanted = (choices: Choices) =>
  [...choices.values()].some(({ wanted }) => wanted.length > 0);

export type Ticked = boolean | "mixed";

const tickedIn = ({ but, isOn, wanted }: Choice) =>
  but.length + wanted.length === 0 ? isOn : "mixed";

/** Whether all of `kinds` goes, or none of it, or a part. */
export const tickedOf = (choices: Choices, kinds: readonly string[]) => {
  const [first = false, ...others] = kinds.map((kind) =>
    tickedIn(choiceOf(choices, kind))
  );

  return (
    others.every((each) => each === first) ? first : "mixed"
  ) satisfies Ticked;
};

export const isLineOn = (choices: Choices, line: Line) => {
  const { but, isOn } = choiceOf(choices, line.kind);

  return but.some(isThis(line)) ? !isOn : isOn;
};

const sumOf = (parts: readonly Pick<Line, "back">[]) => {
  let sum = 0;

  for (const { back } of parts) {
    sum += back ?? 0;
  }

  return sum;
};

const lostOf = (each: Goes, choices: Choices, whole: WholeList | null) => {
  const { but, isOn, wanted } = choiceOf(choices, each.kind);
  const all = each.back ?? 0;

  if (!isOffered(each) || wanted.length > 0) {
    return all;
  }

  if (isOn) {
    return Math.min(all, sumOf(but));
  }

  if (but.length === 0 || whole === null) {
    return all;
  }

  return Math.min(
    all,
    sumOf(
      whole.lines.filter(
        (line) => line.kind === each.kind && !but.some(isThis(line))
      )
    )
  );
};

/**
 * The bytes that come back of what is ticked, and never more: what clearing everything gives, less
 * what that loses without each thing that is not ticked. Two that share a file each count for it,
 * so the page may say less than comes back.
 */
export const backOf = (
  { back, goes }: Pick<Storage, "back" | "goes">,
  choices: Choices,
  whole: WholeList | null
) => {
  let left = back;

  for (const each of goes) {
    left -= lostOf(each, choices, whole);
  }

  return Math.max(0, left);
};

/** What `backOf` counts of one group, or null where the owner of all that is ticked cannot say. */
export const groupBack = (
  storage: Pick<Storage, "back" | "goes">,
  { goes }: Group,
  choices: Choices,
  whole: WholeList | null
) => {
  if (goes.every(({ back }) => back === null)) {
    return null;
  }

  let sum = 0;

  for (const each of goes) {
    sum += (each.back ?? 0) - lostOf(each, choices, whole);
  }

  return Math.min(sum, backOf(storage, choices, whole));
};

const isAnyOn = (choices: Choices, kind: string) =>
  tickedIn(choiceOf(choices, kind)) !== false;

/** Whether anything a machine can clear is ticked. */
export const isAnyTicked = (goes: readonly Goes[], choices: Choices) =>
  goes.some((each) => isOffered(each) && isAnyOn(choices, each.kind));

/** Whether what is ticked holds something whose owner cannot say how much it gives back. */
export const isAnyUnsized = (goes: readonly Goes[], choices: Choices) =>
  goes.some(
    (each) =>
      isOffered(each) && each.back === null && isAnyOn(choices, each.kind)
  );

/**
 * What a request to clear names of what is ticked: a whole kind by its name, and a part of one by
 * the numbers of its lines. Null while a part of a kind has lines the page has not read.
 */
export const namedIn = (
  goes: readonly Goes[],
  choices: Choices,
  whole: WholeList | null
) => {
  const named: (number | string)[] = [];

  for (const each of goes.filter(isOffered)) {
    const { kind } = each;
    const { but, isOn, wanted } = choiceOf(choices, kind);

    if (but.length + wanted.length === 0) {
      named.push(...(isOn ? [kind] : []));
    } else if (wanted.length > 0 || whole === null) {
      return null;
    } else {
      const lines = isOn
        ? whole.lines.filter(
            (line) => line.kind === kind && !but.some(isThis(line))
          )
        : but;

      named.push(...lines.map(({ line }) => line));
    }
  }

  return named;
};

/** The machines Storage shows: those with a devbox of this hub, and one that had one and is away. */
export const storageMachines = (machines: readonly Machine[]) =>
  machines.filter(
    (machine) =>
      machine.storage !== undefined ||
      machine.spoke !== null ||
      (machine.state === "offline" && !isTailscaleOnly(machine))
  );
