import { countText } from "@/lib/count";
import type { Watch } from "@/lib/projects";
import type { Readout } from "@/lib/readout";
import { DAYS, percentText } from "@/lib/uptime";
import type { DayState } from "@/lib/uptime";

const DAY_MS = 86_400_000;
const PERCENT = 100;

/** One UTC day of a project's checks, as the strip draws it. */
interface CheckedDay {
  readonly checks: number;
  readonly failed: number;
  readonly from: number;
  readonly state: DayState;
}

const stateOf = ({ checks, failed }: Pick<CheckedDay, "checks" | "failed">) => {
  if (checks === 0) {
    return "none";
  }

  return failed === 0 ? "up" : "down";
};

const DATE = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const sum = (days: readonly CheckedDay[], key: "checks" | "failed") =>
  days.reduce((total, day) => total + day[key], 0);

/**
 * The last 30 UTC days of a project's checks to `now`, oldest first, with a day its machine did not
 * check left as `none`, and the share of the checks it answered.
 */
export const checkedDays = ({ days }: Pick<Watch, "days">, now: number) => {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const said = new Map(days.map((day) => [day.day, day]));

  const each = Array.from({ length: DAYS }, (_, index) => {
    const from = today - (DAYS - 1 - index) * DAY_MS;
    const day = said.get(new Date(from).toISOString().slice(0, 10));
    const counts = { checks: day?.checks ?? 0, failed: day?.failed ?? 0 };

    return { ...counts, from, state: stateOf(counts) } satisfies CheckedDay;
  });

  const checks = sum(each, "checks");
  const answered = checks - sum(each, "failed");

  return {
    checks,
    answered,
    days: each,
    share: checks === 0 ? null : percentText((answered / checks) * PERCENT),
  };
};

const CHECKED = {
  down: ({ checks, failed }) =>
    `${countText(failed)} of ${countText(checks)} checks failed`,
  none: () => "Not checked",
  up: ({ checks }) =>
    checks === 1
      ? "Its one check answered"
      : `All ${countText(checks)} checks answered`,
} satisfies Record<DayState, (day: CheckedDay) => string>;

/** What the popover on each day of the strip says. */
export const checkReadouts = (days: readonly CheckedDay[]) =>
  days.map(
    (day) =>
      ({
        head: DATE.format(day.from),
        lines: [CHECKED[day.state](day)],
      }) satisfies Readout
  );
