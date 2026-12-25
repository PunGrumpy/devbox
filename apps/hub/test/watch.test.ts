import { expect, test } from "bun:test";

import { checkedDays, checkReadouts } from "@/lib/watch";

const NOW = Date.parse("2026-12-02T10:00:00Z");

const DAYS = [
  { checks: 1440, day: "2026-11-30", failed: 0 },
  { checks: 1440, day: "2026-12-01", failed: 12 },
  { checks: 1, day: "2026-12-02", failed: 0 },
];

test("a project's checks are the last 30 days, with those nobody checked left empty", () => {
  const { checks, days, share } = checkedDays({ days: DAYS }, NOW);

  expect(days).toHaveLength(30);
  expect(days.slice(-4).map(({ state }) => state)).toEqual([
    "none",
    "up",
    "down",
    "up",
  ]);
  expect(checks).toBe(2881);
  expect(share).toBe("99.58%");
  expect(checkReadouts(days).slice(-4)).toEqual([
    { head: "Nov 29", lines: ["Not checked"] },
    { head: "Nov 30", lines: ["All 1,440 checks answered"] },
    { head: "Dec 1", lines: ["12 of 1,440 checks failed"] },
    { head: "Dec 2", lines: ["Its one check answered"] },
  ]);
});

test("a project nobody checked yet has no share", () => {
  expect(checkedDays({ days: [] }, NOW).share).toBeNull();
});
