import { notReady } from "@/lib/copy-setup";
import type { NoCopy } from "@/lib/copy-setup";
import { isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import type { Machine } from "@/lib/machines";

import {
  MAX_SETUP_MACHINES,
  missingOn,
} from "../../../packages/machine/src/setup";
import type {
  MachineStandings,
  Thing,
} from "../../../packages/machine/src/setup";

type NotBlocked = "busy" | "offline" | "role";

type Plain = "all" | "gone" | "offline" | "reporting";

/**
 * How a machine stands with its setup, which is one line on the page and at most one button. `held`
 * was tried and did not end well: `waits` says that it stopped before it would have ended the agent
 * sessions open there, for a person to say yes. `reporting` has it all, and the machine has not said
 * so yet. `silent` lacks nothing that anybody can tell: it said some of what it has, or none of it.
 */
export type MachineLine =
  | { readonly kind: Plain }
  | { readonly kind: "behind"; readonly things: readonly Thing[] }
  | {
      readonly behind: number;
      readonly kind: "blocked";
      readonly why: Exclude<NoCopy, NotBlocked>;
    }
  | { readonly behind: number; readonly kind: "busy" }
  | { readonly count: number; readonly kind: "getting" }
  | {
      readonly kind: "held";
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

interface Asked {
  readonly copying: Copying | null;
  /** The machine as the hub lists it, or null where it does not. */
  readonly machine: Machine | null;
  readonly standings: MachineStandings;
}

/** How a machine that shares a setup stands, by what stands in the way first. */
export const lineOf = ({ copying, machine, standings }: Asked) => {
  if (machine === null) {
    return { kind: "gone" } satisfies MachineLine;
  }

  if (isCopying(copying)) {
    return { count: copying.keys.size, kind: "getting" } satisfies MachineLine;
  }

  const why = notReady(machine);

  if (why === "offline") {
    return { kind: "offline" } satisfies MachineLine;
  }

  const things = missingOn(standings);
  const behind = things.length;

  if (copying?.phase === "done") {
    return { kind: "reporting" } satisfies MachineLine;
  }

  if (behind > 0) {
    if (why === "busy") {
      return { behind, kind: "busy" } satisfies MachineLine;
    }

    if (why !== null) {
      return { behind, why, kind: "blocked" } satisfies MachineLine;
    }

    const held = heldBy(copying);

    return held === null
      ? ({ kind: "behind", things } satisfies MachineLine)
      : ({ ...held, things, kind: "held" } satisfies MachineLine);
  }

  const accounts = standings.standings.flatMap(({ stand, thing }) =>
    stand?.answer === "sign-in" ? [thing] : []
  );

  if (accounts.length > 0) {
    return { accounts, kind: "sign-in" } satisfies MachineLine;
  }

  const others = standings.standings.flatMap(({ stand, thing }) =>
    stand?.answer === "cannot" && stand.why === "another-account" ? [thing] : []
  );

  if (others.length > 0) {
    return { accounts: others, kind: "another" } satisfies MachineLine;
  }

  const said = standings.standings.filter(({ stand }) => stand !== null);

  return (
    said.length === standings.standings.length
      ? { kind: "all" }
      : { kind: "silent", saidSome: said.length > 0 }
  ) satisfies MachineLine;
};

/** Whether one press brings the machine what it lacks. */
export const canUpdate = (
  line: MachineLine
): line is Extract<MachineLine, { kind: "behind" | "held" }> =>
  line.kind === "behind" || line.kind === "held";

const behindWords = (count: number) =>
  `${count} ${count === 1 ? "thing" : "things"} behind`;

const withBehind = (words: string, count: number) =>
  count === 0 ? words : `${words}. ${count} behind`;

const BLOCKED = {
  "not-set-up": "devbox is not set up",
  old: "Needs a newer devbox",
  silent: "Has not said what it has",
  untrusted: "Takes nothing from this hub",
} satisfies Record<Extract<MachineLine, { kind: "blocked" }>["why"], string>;

const heldWords = ({ waits, why }: Extract<MachineLine, { kind: "held" }>) =>
  waits
    ? "Waits to restart T3 Code. Agent sessions are open."
    : (why ?? "It stopped, and said nothing.");

const signInWords = (count: number) =>
  `${count} ${count === 1 ? "account" : "accounts"} to sign in`;

/** What a machine's line says. `seen` is when it last answered, or null where nobody knows. */
export const lineWords = (line: MachineLine, seen: string | null) => {
  switch (line.kind) {
    case "all": {
      return "Has it all";
    }

    case "another": {
      const [first] = line.accounts;

      return line.accounts.length === 1 && first !== undefined
        ? `Has another ${first.name}`
        : `${line.accounts.length} accounts are other ones`;
    }

    case "behind": {
      return behindWords(line.things.length);
    }

    case "blocked": {
      return withBehind(BLOCKED[line.why], line.behind);
    }

    case "busy": {
      return withBehind("Setting itself up", line.behind);
    }

    case "getting": {
      return line.count === 0
        ? "Getting what it lacks"
        : `Getting ${line.count} ${line.count === 1 ? "thing" : "things"}`;
    }

    case "gone": {
      return "Not on this hub any more";
    }

    case "held": {
      return heldWords(line);
    }

    case "offline": {
      return seen === null ? "Offline" : `Offline, seen ${seen}`;
    }

    case "reporting": {
      return "Has it. The hub hears so in a minute";
    }

    case "sign-in": {
      return signInWords(line.accounts.length);
    }

    case "silent": {
      return line.saidSome
        ? "Has not said all of what it has"
        : "Does not say what it has";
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
