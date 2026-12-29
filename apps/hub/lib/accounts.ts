import { ago, span } from "@/lib/machines";
import type { Account, Machine } from "@/lib/machines";
import { waitingSignIns } from "@/lib/sign-ins";

const FULL = 100;
const NEARLY_USED = 90;
const QUARTER = 25;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

const STANDINGS = ["signed-out", "nearly-used", "has-room", "unknown"] as const;

/** What an account asks of a person, in the order its cards come. `signed-out` waits for a sign-in. */
export type AccountStanding = (typeof STANDINGS)[number];

/** One limit of an account as it stands now. */
export interface LimitNow {
  readonly isNearlyUsed: boolean;
  readonly label: string;
  /** A whole percent, rounded down, or null when the limit has started over since it was read. */
  readonly percent: number | null;
  /** When it starts over, such as `resets in 4d`, or null when T3 Code does not know. */
  readonly resets: string | null;
}

/** An account as one machine has it. */
interface Place {
  readonly id: string;
  readonly machine: string;
}

/** An agent account, with its limits and what it asks of a person. */
export interface FleetAccount {
  readonly account: Account;
  readonly key: string;
  readonly limits: readonly LimitNow[];
  /** Where it is signed in, or the one place that waits for its sign-in. */
  readonly on: readonly [Place, ...Place[]];
  /** How long ago its limits were read, when that is more than an hour. */
  readonly readAgo: string | null;
  readonly standing: AccountStanding;
}

type Limit = Account["limits"][number];

const resetOf = ({ resetsAt }: Limit) => {
  const at = resetsAt === null ? Number.NaN : Date.parse(resetsAt);

  return Number.isNaN(at) ? null : at;
};

const hasStartedOver = (limit: Limit, now: number) => {
  const reset = resetOf(limit);

  return reset !== null && reset <= now;
};

const isUsed = (limit: Limit, percent: number, now: number) =>
  limit.usedPercent >= percent && !hasStartedOver(limit, now);

const resetsText = (limit: Limit, now: number) => {
  const reset = resetOf(limit);

  if (reset === null) {
    return null;
  }

  return reset <= now
    ? `reset ${span(now - reset)} ago`
    : `resets in ${span(reset - now)}`;
};

const limitNow = (limit: Limit, now: number) =>
  ({
    isNearlyUsed: isUsed(limit, NEARLY_USED, now),
    label: limit.label,
    percent: hasStartedOver(limit, now) ? null : Math.floor(limit.usedPercent),
    resets: resetsText(limit, now),
  }) satisfies LimitNow;

const isOldReading = ({ checkedAt }: Account, now: number) =>
  checkedAt !== null && now - Date.parse(checkedAt) > HOUR_MS;

const standingOf = (limits: readonly LimitNow[], waits: boolean) => {
  if (waits) {
    return "signed-out" satisfies AccountStanding;
  }

  if (limits.some(({ isNearlyUsed }) => isNearlyUsed)) {
    return "nearly-used" satisfies AccountStanding;
  }

  return limits.length === 0
    ? ("unknown" satisfies AccountStanding)
    : ("has-room" satisfies AccountStanding);
};

const quarterUsed = ({ limits }: FleetAccount) =>
  Math.floor(
    Math.max(0, ...limits.map(({ percent }) => percent ?? 0)) / QUARTER
  );

const resetsAhead = ({ limits }: Account, now: number) =>
  new Map(
    limits.flatMap((limit) => {
      const reset = resetOf(limit);

      return reset === null || reset <= now
        ? []
        : [[limit.label, reset] as const];
    })
  );

const startOverTogether = (one: Account, other: Account, now: number) => {
  const others = resetsAhead(other, now);

  const apart = [...resetsAhead(one, now)].flatMap(([label, reset]) => {
    const same = others.get(label);

    return same === undefined ? [] : [Math.abs(reset - same)];
  });

  return apart.length > 0 && apart.every((ms) => ms < MINUTE_MS);
};

/**
 * Whether two accounts of two machines are one. The hub's word decides where it has one for both. An
 * older devbox gives it nothing to say, so then they are one when their agent, name and plan are the
 * same and each limit both know starts over at the same moment. A name alone is not enough.
 */
const isOneAccount = (one: Account, other: Account, now: number) => {
  if (one.driver !== other.driver) {
    return false;
  }

  if (one.sameAs !== undefined && other.sameAs !== undefined) {
    return one.sameAs === other.sameAs;
  }

  return (
    one.name === other.name &&
    one.plan === other.plan &&
    startOverTogether(one, other, now)
  );
};

interface Held {
  readonly account: Account;
  readonly isOut: boolean;
  readonly machine: string;
}

type Together = readonly [Held, ...Held[]];

const heldBy = (machine: Machine) => {
  const { accounts = [], name, state } = machine;

  if (state === "offline") {
    return [];
  }

  const waiting = new Set(waitingSignIns(machine));

  return accounts.map(
    (account) =>
      ({ account, isOut: waiting.has(account), machine: name }) satisfies Held
  );
};

const isWith = (others: Together, each: Held, now: number) =>
  !each.isOut &&
  others.every(({ isOut, machine }) => !isOut && machine !== each.machine) &&
  others.some(({ account }) => isOneAccount(account, each.account, now));

const togetherOf = (held: readonly Held[], now: number) => {
  const all: Together[] = [];

  for (const each of held) {
    const at = all.findIndex((others) => isWith(others, each, now));
    const others = all[at];

    if (others === undefined) {
      all.push([each]);
    } else {
      all[at] = [...others, each];
    }
  }

  return all;
};

const readAtOf = ({ account: { checkedAt } }: Held) =>
  checkedAt === null ? 0 : Date.parse(checkedAt);

const placeOf = ({ account: { id }, machine }: Held) =>
  ({ id, machine }) satisfies Place;

const fleetAccount = (held: Together, now: number) => {
  const [first, ...others] = held;

  const [{ account, isOut } = first] = held.toSorted(
    (one, other) => readAtOf(other) - readAtOf(one)
  );

  const key = [first.machine, first.account.id].join("\n");
  const limits = account.limits.map((limit) => limitNow(limit, now));

  return {
    account,
    key,
    limits,
    on: [placeOf(first), ...others.map(placeOf)],
    readAgo:
      account.checkedAt !== null && isOldReading(account, now)
        ? ago(account.checkedAt, now)
        : null,
    standing: standingOf(limits, isOut),
  } satisfies FleetAccount;
};

/**
 * Every agent account on the machines that are not offline, those that ask for a person first: signed
 * out, then nearly used up. After them come the ones with the most room, by the quarter their fullest
 * limit is in, so two cards do not change places over one percent. Within that they keep the order
 * they have in T3 Code.
 *
 * An account that is signed in on more than one machine comes once, with the newest reading of its
 * limits, since each machine reads the same ones. Where a machine waits for its sign-in it comes on
 * its own, since the sign-in is on that machine.
 */
export const fleetAccounts = (machines: readonly Machine[], now: number) =>
  togetherOf(machines.flatMap(heldBy), now)
    .map((held) => fleetAccount(held, now))
    .toSorted(
      (one, other) =>
        STANDINGS.indexOf(one.standing) - STANDINGS.indexOf(other.standing) ||
        quarterUsed(one) - quarterUsed(other)
    );

/** The machines `accounts` are on, each once. */
export const machinesOf = (accounts: readonly FleetAccount[]) => [
  ...new Set(accounts.flatMap(({ on }) => on.map(({ machine }) => machine))),
];

/** Those of `accounts` that the machine called `name` has. */
export const accountsOn = (accounts: readonly FleetAccount[], name: string) =>
  accounts.filter(({ on }) => on.some(({ machine }) => machine === name));

const names = new Intl.ListFormat("en", { type: "conjunction" });

const NAMED = 2;

/** Which machines an account is on, by name while they are few, such as `edge-7, edge-9, and 3 more`. */
export const placesText = ({ on }: Pick<FleetAccount, "on">) => {
  const machines = on.map(({ machine }) => machine);
  const more = machines.length - NAMED;

  return names.format(
    more > 1 ? [...machines.slice(0, NAMED), `${more} more`] : machines
  );
};

/**
 * What stands between an account and its next run, as the data shows it now, or null. A full limit
 * that does not say when it starts over counts only while its reading is fresh.
 */
export const accountTrouble = (account: Account, now: number) => {
  if (account.signedIn === false) {
    return "Its account is signed out";
  }

  const full = account.limits.find(
    (limit) =>
      isUsed(limit, FULL, now) &&
      (resetOf(limit) !== null || !isOldReading(account, now))
  );

  if (full === undefined) {
    return null;
  }

  const resets = resetsText(full, now);

  return resets === null
    ? "Its account is at its limit"
    : `Its account is at its limit, which ${resets}`;
};
