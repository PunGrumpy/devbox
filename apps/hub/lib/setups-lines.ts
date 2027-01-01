import { notReady } from "@/lib/copy-setup";
import type { NoCopy } from "@/lib/copy-setup";
import { isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { countWords } from "@/lib/host";
import { lastWords, unsureOf, unsureWords } from "@/lib/setups-folder";
import type { Note, Unsure } from "@/lib/setups-folder";
import type { SetupMachine } from "@/lib/setups-lists";
import { calledOf, standsStill, thingKey } from "@/lib/setups-view";

import {
  MAX_SETUP_MACHINES,
  missingOn,
} from "../../../packages/machine/src/setup";
import type {
  MachineStandings,
  SetupWait,
  Thing,
} from "../../../packages/machine/src/setup";

type NotBlocked = "busy" | "offline" | "role";

type Plain = "gone" | "reporting";

/**
 * How a machine stands with its setup, which is one line on the page and at most one button. `held`
 * was tried and did not end well: `waits` says that it stopped before it would have ended the agent
 * sessions open there, for a person to say yes. `reporting` took what it lacked, and the machine has
 * not said so yet. `unsure` lacks nothing that anybody can tell, and nobody can tell all its skills.
 * `silent` is that for the other things: it said some of what it has, or none of it. `in-the-way` has
 * another skill by the name of one in the setup, which a press would write over. `fewer` has skills of
 * each whole repo, and another machine has more of them. `waiting` lacks only what the hub gives it by
 * itself, by what a person pressed for.
 */
export type MachineLine =
  | { readonly kind: Plain }
  | {
      readonly kind: "all";
      /** How many skills have another text there than on the other machines. */
      readonly texts: number;
    }
  | {
      readonly kind: "behind";
      readonly things: readonly Thing[];
      /** Why it may lack more, or null where that is all. */
      readonly unsure: Unsure | null;
      /** How many things the hub gives it by itself, beside these. */
      readonly waits: number;
    }
  | {
      readonly behind: number;
      readonly kind: "blocked";
      readonly why: Exclude<NoCopy, NotBlocked>;
    }
  | { readonly behind: number; readonly kind: "busy" }
  | { readonly count: number; readonly kind: "getting" }
  | { readonly count: number; readonly kind: "fewer"; readonly repo: string }
  | { readonly kind: "in-the-way"; readonly things: readonly Thing[] }
  | {
      readonly kind: "offline";
      /** What its last list says of the skills of the setup, or null without one. */
      readonly last: string | null;
      /** How many things wait until it is back. */
      readonly waits: number;
      /** Why the hub kept nothing of the last press for it, or null. */
      readonly why: string | null;
    }
  | {
      readonly count: number;
      /** Whether a request for some of it is on its way. */
      readonly isGoing: boolean;
      readonly kind: "waiting";
      /** Why a try changed nothing, or null. */
      readonly trouble: string | null;
    }
  | { readonly kind: "unsure"; readonly why: Unsure }
  | {
      readonly kind: "held";
      /** Whether the update ended well and these skills did not come by it. */
      readonly isEmpty?: boolean;
      /** Whether nobody tried it yet, since what is left would restart T3 Code. */
      readonly isUntried?: boolean;
      readonly things: readonly Thing[];
      readonly waits: boolean;
      readonly why: string | null;
    }
  | {
      readonly accounts: readonly Thing[];
      readonly kind: "another" | "sign-in";
    }
  | { readonly kind: "silent"; readonly saidSome: boolean };

const heldBy = (copying: Copying | null) => {
  if (copying?.phase === "refused") {
    return { waits: false, why: copying.message };
  }

  return copying?.phase === "stopped"
    ? { waits: copying.waits, why: copying.why }
    : null;
};

/** A thing on one machine, with what it has of it that the others have not. */
interface Noted {
  readonly note: Note;
  readonly thing: Thing;
}

interface Asked {
  /** The keys of what the last copy was to bring, where this page followed it and it ended well. */
  readonly brought?: ReadonlySet<string> | undefined;
  readonly copying: Copying | null;
  /** The machine as the hub lists it, or null where it does not. */
  readonly machine: SetupMachine | null;
  readonly notes?: readonly Noted[];
  readonly now?: number;
  readonly standings: MachineStandings;
}

const NOTHING: ReadonlySet<string> = new Set();

/**
 * What the copy that this page followed was to bring, once the machine says that it ended well, or
 * undefined before that. `copying` is what `copyingTo` makes of it and of the machine.
 */
export const broughtBy = (
  followed: Copying | undefined,
  copying: Copying | null
) =>
  followed?.phase === "done" &&
  copying?.phase === "ended" &&
  copying.run === followed.run
    ? followed.keys
    : undefined;

const unknownSkills = ({ standings }: MachineStandings) =>
  standings.flatMap(({ stand, thing }) =>
    stand === null && thing.kind === "skill" ? [thing] : []
  );

const cannotFor = (
  { standings }: MachineStandings,
  why: "another-account" | "another-skill"
) =>
  standings.flatMap(({ stand, thing }) =>
    stand?.answer === "cannot" && stand.why === why ? [thing] : []
  );

const waitsIn = ({ standings }: MachineStandings) =>
  standings.flatMap(({ stand, thing }) =>
    stand?.answer === "waits" ? [{ thing, wait: stand.wait }] : []
  );

const STOPPED = "It stopped, and said nothing.";

const waitingLine = (waits: readonly SetupWait[], copying: Copying | null) => {
  const count = waits.length;
  const isGoing = waits.some(({ state }) => state === "going");
  const tried = waits.find(({ tries }) => tries > 0);
  const held = heldBy(copying);

  if (isGoing) {
    return {
      count,
      isGoing,
      kind: "waiting",
      trouble: held === null ? null : (held.why ?? STOPPED),
    } satisfies MachineLine;
  }

  return {
    count,
    isGoing,
    kind: "waiting",
    trouble: tried === undefined ? null : (tried.trouble ?? STOPPED),
  } satisfies MachineLine;
};

const stillLine = (still: readonly SetupWait[], things: readonly Thing[]) => {
  const asks = still.find(({ state }) => state === "needs-restart");
  const stopped = still.find(({ state }) => state === "stopped");

  if (asks !== undefined) {
    return {
      things,
      kind: "held",
      isUntried: asks.trouble === null,
      waits: true,
      why: asks.trouble,
    } satisfies MachineLine;
  }

  return stopped === undefined
    ? null
    : ({
        things,
        kind: "held",
        waits: false,
        why: stopped.trouble,
      } satisfies MachineLine);
};

const missedLine = (
  { brought = NOTHING, copying }: Asked,
  things: readonly Thing[]
) => {
  const held = heldBy(copying);

  if (held !== null) {
    return { ...held, things, kind: "held" } satisfies MachineLine;
  }

  return things.every(
    (thing) => thing.kind === "skill" && brought.has(thingKey(thing))
  )
    ? ({
        things,
        kind: "held",
        isEmpty: true,
        waits: false,
        why: null,
      } satisfies MachineLine)
    : null;
};

const lackingLine = (
  asked: Asked,
  missing: readonly Thing[],
  unsure: Unsure | null
) => {
  const { copying, machine, standings } = asked;
  const waits = waitsIn(standings);
  const why = machine === null ? null : notReady(machine);
  const behind = missing.length + waits.length;

  if (why === "busy") {
    return { behind, kind: "busy" } satisfies MachineLine;
  }

  if (why !== null && why !== "offline") {
    return { behind, why, kind: "blocked" } satisfies MachineLine;
  }

  const still = waits.filter(({ wait }) => standsStill(wait));
  const things = [...missing, ...still.map(({ thing }) => thing)];
  const comes = waits.filter(({ wait }) => !standsStill(wait));

  if (things.length === 0) {
    return waitingLine(
      comes.map(({ wait }) => wait),
      copying
    );
  }

  return (
    stillLine(
      still.map(({ wait }) => wait),
      things
    ) ??
    (comes.length === 0 ? missedLine(asked, things) : null) ??
    ({
      things,
      unsure,
      kind: "behind",
      waits: comes.length,
    } satisfies MachineLine)
  );
};

const fewerIn = (notes: readonly Noted[]) => {
  const fewer = notes.flatMap(({ note, thing }) =>
    note.kind === "fewer" ? [{ count: note.of - note.has, repo: thing.id }] : []
  );

  return fewer.toSorted((a, b) => b.count - a.count).at(0);
};

const unsureLine = (machine: SetupMachine, unsure: Unsure) => {
  const why = notReady(machine);

  return (
    why === "silent" || why === "untrusted" || why === "not-set-up"
      ? { why, behind: 0, kind: "blocked" }
      : { kind: "unsure", why: unsure }
  ) satisfies MachineLine;
};

const restOf = ({ standings }: MachineStandings, notes: readonly Noted[]) => {
  const said = standings.filter(({ stand }) => stand !== null);
  const fewer = fewerIn(notes);

  if (said.length < standings.length) {
    return { kind: "silent", saidSome: said.length > 0 } satisfies MachineLine;
  }

  return (
    fewer === undefined
      ? {
          kind: "all",
          texts: notes.filter(({ note }) => note.kind === "text").length,
        }
      : { ...fewer, kind: "fewer" }
  ) satisfies MachineLine;
};

const nothingBehind = (
  standings: MachineStandings,
  machine: SetupMachine,
  { notes, unsure }: { notes: readonly Noted[]; unsure: Unsure | null }
) => {
  const accounts = standings.standings.flatMap(({ stand, thing }) =>
    stand?.answer === "sign-in" ? [thing] : []
  );

  if (accounts.length > 0) {
    return { accounts, kind: "sign-in" } satisfies MachineLine;
  }

  const others = cannotFor(standings, "another-account");

  if (others.length > 0) {
    return { accounts: others, kind: "another" } satisfies MachineLine;
  }

  if (unsure !== null) {
    return unsureLine(machine, unsure);
  }

  const inTheWay = cannotFor(standings, "another-skill");

  return inTheWay.length > 0
    ? ({ kind: "in-the-way", things: inTheWay } satisfies MachineLine)
    : restOf(standings, notes);
};

/** How a machine that shares a setup stands, by what stands in the way first. */
export const lineOf = (asked: Asked) => {
  const { copying, machine, notes = [], now = 0, standings } = asked;

  if (machine === null) {
    return { kind: "gone" } satisfies MachineLine;
  }

  if (isCopying(copying)) {
    return { count: copying.keys.size, kind: "getting" } satisfies MachineLine;
  }

  const unknown = unknownSkills(standings);

  if (machine.state === "offline") {
    return {
      kind: "offline",
      last: lastWords(machine, unknown, now),
      waits: waitsIn(standings).length,
      why: copying?.phase === "refused" ? copying.message : null,
    } satisfies MachineLine;
  }

  if (copying?.phase === "done") {
    return { kind: "reporting" } satisfies MachineLine;
  }

  const things = missingOn(standings);
  const unsure = unknown.length === 0 ? null : unsureOf(machine);

  return things.length + waitsIn(standings).length > 0
    ? lackingLine(asked, things, unsure)
    : nothingBehind(standings, machine, { notes, unsure });
};

/** Whether one press brings the machine what it lacks. */
export const canUpdate = (
  line: MachineLine
): line is Extract<MachineLine, { kind: "behind" | "held" }> =>
  line.kind === "behind" || line.kind === "held";

const allWords = ({ texts }: Extract<MachineLine, { kind: "all" }>) =>
  texts === 0
    ? "Has it all"
    : `Has it all. ${countWords(texts, "skill has", "skills have")} another text`;

const inSentences = (parts: readonly (string | null)[]) =>
  parts.filter((part) => part !== null).join(". ");

const waitWords = (count: number) => (count === 0 ? null : `${count} wait`);

const behindWords = ({
  things,
  unsure,
  waits,
}: Extract<MachineLine, { kind: "behind" }>) =>
  inSentences([
    `${countWords(things.length, "thing")} behind`,
    waitWords(waits),
    unsure === null ? null : unsureWords(unsure),
  ]);

const waitingWords = ({
  count,
  isGoing,
  trouble,
}: Extract<MachineLine, { kind: "waiting" }>) => {
  if (trouble !== null) {
    return isGoing ? trouble : `${trouble} The hub tries once more.`;
  }

  return isGoing
    ? `${countWords(count, "thing")} on the way`
    : countWords(count, "thing waits", "things wait");
};

const anotherWords = (names: readonly string[], many: string) =>
  names.length === 1 ? `Has another ${names[0]}` : `${names.length} ${many}`;

const withBehind = (words: string, count: number) =>
  count === 0 ? words : `${words}. ${count} behind`;

const BLOCKED = {
  "not-set-up": "devbox is not set up",
  old: "Needs a newer devbox",
  silent: "Has not said what it has",
  untrusted: "Takes nothing from this hub",
} satisfies Record<Extract<MachineLine, { kind: "blocked" }>["why"], string>;

const heldWords = ({
  isEmpty = false,
  isUntried = false,
  things,
  waits,
  why,
}: Extract<MachineLine, { kind: "held" }>) => {
  const [first] = things;

  if (isEmpty && first !== undefined) {
    const what =
      things.length === 1 ? calledOf(first) : `${things.length} skills`;

    return `The update ended, and ${what} did not come by it`;
  }

  if (isUntried) {
    return "Waits for a yes to restart T3 Code";
  }

  return waits
    ? "Waits to restart T3 Code. Agent sessions are open."
    : (why ?? STOPPED);
};

const offlineWords = (
  { last, waits, why }: Extract<MachineLine, { kind: "offline" }>,
  seen: string | null
) =>
  inSentences([
    seen === null ? "Offline" : `Offline, seen ${seen}`,
    waitWords(waits),
    why ?? (waits === 0 ? last : null),
  ]);

/** What a machine's line says. `seen` is when it last answered, or null where nobody knows. */
export const lineWords = (line: MachineLine, seen: string | null) => {
  switch (line.kind) {
    case "all": {
      return allWords(line);
    }

    case "another": {
      return anotherWords(
        line.accounts.map(({ name }) => name),
        "accounts are other ones"
      );
    }

    case "behind": {
      return behindWords(line);
    }

    case "blocked": {
      return withBehind(BLOCKED[line.why], line.behind);
    }

    case "busy": {
      return withBehind("Setting itself up", line.behind);
    }

    case "fewer": {
      return `Lacks ${countWords(line.count, "skill")} of ${line.repo} that others have`;
    }

    case "getting": {
      return line.count === 0
        ? "Getting what it lacks"
        : `Getting ${countWords(line.count, "thing")}`;
    }

    case "gone": {
      return "Not on this hub any more";
    }

    case "held": {
      return heldWords(line);
    }

    case "in-the-way": {
      return anotherWords(line.things.map(calledOf), "skills are other ones");
    }

    case "offline": {
      return offlineWords(line, seen);
    }

    case "reporting": {
      return "Took it. The hub hears what it has in a minute";
    }

    case "sign-in": {
      return `${countWords(line.accounts.length, "account")} to sign in`;
    }

    case "silent": {
      return line.saidSome
        ? "Has not said all of what it has"
        : "Does not say what it has";
    }

    case "unsure": {
      return unsureWords(line.why);
    }

    case "waiting": {
      return waitingWords(line);
    }

    default: {
      return line satisfies never;
    }
  }
};

/** `names` as a question says them: all of a few, and the first of many. */
export const manyNamed = (names: readonly string[], most = 4) =>
  names.length > most
    ? `${names.slice(0, most - 1).join(", ")} and ${names.length - most + 1} more`
    : [names.slice(0, -1).join(", "), names.at(-1)]
        .filter((part) => part !== "" && part !== undefined)
        .join(" and ");

interface Restarting {
  readonly machine: string;
  /** What has T3 Code restart there, by name. */
  readonly restarts: readonly string[];
}

/** What installing on machines ends there, with each of them by name, or null where it ends nothing. */
export const restartWords = (lacking: readonly Restarting[]) => {
  const ended = lacking.filter(({ restarts }) => restarts.length > 0);

  if (ended.length === 0) {
    return null;
  }

  const what = manyNamed([
    ...new Set(ended.flatMap(({ restarts }) => restarts)),
  ]);

  const on = manyNamed(
    ended.map(({ machine }) => machine),
    MAX_SETUP_MACHINES
  );

  return `Installing ${what} restarts T3 Code on ${on}, which ends the agent sessions open in it.`;
};
