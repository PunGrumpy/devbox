import { ago, span } from "@/lib/machines";
import type { Account, Machine } from "@/lib/machines";
import { waitingSignIns } from "@/lib/sign-ins";

const FULL = 100;
const NEARLY_USED = 90;
const QUARTER = 25;
const HOUR_MS = 60 * 60 * 1000;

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

/** An agent account on one machine, with its limits and what it asks of a person. */
export interface FleetAccount {
  readonly account: Account;
  readonly key: string;
  readonly limits: readonly LimitNow[];
  readonly machine: string;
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

/**
 * Every agent account on the machines that are not offline, those that ask for a person first: signed
 * out, then nearly used up. After them come the ones with the most room, by the quarter their fullest
 * limit is in, so two cards do not change places over one percent. Within that they keep the order
 * they have in T3 Code.
 *
 * The same name on two machines is two accounts here. Nothing a machine reports says whether they are
 * one, since no email or id of an account leaves it.
 */
export const fleetAccounts = (machines: readonly Machine[], now: number) =>
  machines
    .flatMap((machine) => {
      const { accounts = [], name, state } = machine;

      if (state === "offline") {
        return [];
      }

      const waiting = new Set(waitingSignIns(machine));

      return accounts.map((account) => {
        const limits = account.limits.map((limit) => limitNow(limit, now));

        return {
          account,
          limits,
          key: [name, account.id].join("\n"),
          machine: name,
          readAgo:
            account.checkedAt !== null && isOldReading(account, now)
              ? ago(account.checkedAt, now)
              : null,
          standing: standingOf(limits, waiting.has(account)),
        } satisfies FleetAccount;
      });
    })
    .toSorted(
      (one, other) =>
        STANDINGS.indexOf(one.standing) - STANDINGS.indexOf(other.standing) ||
        quarterUsed(one) - quarterUsed(other)
    );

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
