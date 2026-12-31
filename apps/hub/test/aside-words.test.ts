import { describe, expect, test } from "bun:test";

import {
  asideFact,
  askWords,
  KEPT_DAYS,
  leftFor,
  movedWords,
  withoutGone,
} from "@/lib/aside-words";
import type { AsideRow } from "@/lib/aside-words";
import { asideWayOf, linkWayOf, waysSaid } from "@/lib/skill-link";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { allowing, machine } from "./support/machine";
import { listOf, refOf, told } from "./support/skills";

const NAMES = ["Personal", "Work", "Client", "Lab"];
const NOW = Date.parse("2026-12-31T12:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

type Told = Parameters<typeof askWords>[0];

type Other = SkillsAnswer["others"][number];

const has = (
  name: string,
  skills: SkillsList["skills"],
  over: Partial<Other> = {}
) =>
  ({
    list: listOf(skills),
    machine: name,
    state: "current",
    ...over,
  }) satisfies Other;

const asks = (
  over: Partial<Told> = {},
  others: Other[] = [],
  machines = others.map((other) => machine(other.machine))
) =>
  askWords(
    told("knots", { seenBy: [0, 1, 2], ...over }),
    { others },
    NAMES,
    [machine("edge-7"), ...machines],
    "edge-7"
  );

describe("what the page asks first", () => {
  test("says who loses it, that it can come back and that nobody else has it", () => {
    expect(asks()).toBe(
      "It goes from edge-7, and Personal, Work and Client lose it. You can put it back for 30 days. No other machine has it."
    );
  });

  test("counts the accounts where all of many lose it", () => {
    expect(asks({ seenBy: [0, 1, 2, 3] })).toStartWith(
      "It goes from edge-7, and all 4 accounts lose it."
    );
  });

  test("says nothing of accounts where none sees it", () => {
    expect(asks({ seenBy: [] })).toStartWith("It goes from edge-7. You can");
  });

  test("names the account that has one of its own, which stays", () => {
    expect(asks({ keptBy: [1], seenBy: [0, 1] })).toStartWith(
      "It goes from edge-7, and Personal loses it. Work still sees one of that name."
    );
  });

  test("says that it is in one account's own folder", () => {
    expect(asks({ ownOf: 2, seenBy: [2] })).toStartWith(
      "It goes from Client’s own folder on edge-7, and Client loses it."
    );
  });

  test("says that what a link leads to stays", () => {
    expect(asks({ isLink: true })).toContain(
      "Only the link to it goes, and the folder it leads to stays."
    );
  });

  test("says of a broken one that no agent can read it", () => {
    expect(asks({ broken: "gone", hashes: [], seenBy: [] })).toStartWith(
      "It goes from edge-7. No agent can read it."
    );
  });

  test("tells a machine that has the same from one with another text", () => {
    expect(
      asks({}, [
        has("build-1", [told("knots")]),
        has("box-6", [told("knots", { hashes: ["bbbbbbbb"] })]),
        has("lab", []),
      ])
    ).toEndWith("build-1 has it too. box-6 has one with another text.");
  });

  test("promises nothing for a machine that is off or cannot say", () => {
    const off = has("box-6", [told("knots")]);

    expect(asks({}, [off], [machine("box-6", { state: "offline" })])).toEndWith(
      "box-6 had it too when the hub last read its skills."
    );
    expect(
      asks({}, [has("box-6", [], { list: null, state: "no-answer" })])
    ).toEndWith("No other machine that the hub can ask has it.");
    expect(
      asks({}, [has("box-6", [], { list: listOf([], { left: 4 }) })])
    ).toEndWith("No other machine that the hub can ask has it.");
  });
});

describe("what came of it", () => {
  test("is short where all of it went well", () => {
    expect(movedWords({ act: "off", left: 0, links: 3 }, "knots", null)).toBe(
      "Took knots off."
    );
    expect(movedWords({ act: "back", left: 0, links: 3 }, "knots", null)).toBe(
      "Put knots back."
    );
  });

  test("cuts a name that would fill a small screen", () => {
    expect(
      movedWords({ act: "off", left: 0, links: 0 }, "W".repeat(255), null)
    ).toBe(`Took ${"W".repeat(60)}… off.`);
  });

  test("says which part did not come back", () => {
    expect(
      movedWords({ act: "back", left: 1, links: 2 }, "knots", "marlowe/kit")
    ).toBe(
      "Put knots back. 1 link to it did not come back, since something else has its place. Updates from marlowe/kit may not reach it any more."
    );
  });
});

const row = (name: string, days: number, source: string | null = null) =>
  ({
    goes: new Date(NOW + days * DAY_MS).toISOString(),
    name,
    source,
  }) satisfies AsideRow;

const fact = (aside: AsideRow[], asideLeft = 0) =>
  asideFact(listOf([], { aside, asideLeft }), NOW);

describe("what was taken off", () => {
  test("is not a line where nothing was", () => {
    expect(fact([])).toBeNull();
    expect(asideFact(listOf([]), NOW)).toBeNull();
  });

  test("says until when it can come back", () => {
    expect(fact([row("knots", 12)])).toBe(
      "1 skill was taken off, and goes for good in 12 days."
    );
    expect(fact([row("knots", 12), row("tides", 12)])).toBe(
      "2 skills were taken off, and go for good in 12 days."
    );
    expect(fact([row("knots", 30), row("tides", 1)])).toBe(
      "2 skills were taken off, and the first goes for good in 1 day."
    );
  });

  test("counts those that did not fit in the list", () => {
    expect(fact([row("knots", 30)], 2100)).toBe(
      "2,101 skills were taken off, and each goes for good 30 days after."
    );
  });

  test("never says more days than there are, by a clock that is behind", () => {
    const { goes } = row("knots", KEPT_DAYS);
    const late = { ...row("knots", 0), goes };

    expect(leftFor(late, NOW - HOUR_MS)).toBe("30 days left");
    expect(leftFor(late, NOW + 29.5 * DAY_MS)).toBe("1 day left");
    expect(leftFor(late, NOW + 31 * DAY_MS)).toBe("goes soon");
    expect(leftFor({ ...late, goes: "" }, NOW)).toBe("30 days at most");
  });
});

test("what a press took off is not said to be missing", () => {
  const missing = ["marlowe/kit@knots", "marlowe/kit", "marlowe/rest"].map(
    (ref) => ({ ref: refOf(ref) })
  );

  const left = (gone: string[]) =>
    withoutGone(missing, new Set(gone), {
      aside: [row("knots", 30, "Marlowe/kit")],
    }).map(({ ref }) => String(ref));

  expect(left(["knots"])).toEqual(["marlowe/rest"]);
  expect(left([])).toHaveLength(3);
});

describe("whether a person can take one off", () => {
  const list = listOf([told("knots", { canLink: true })], { aside: [] });

  const way = (
    over: Parameters<typeof machine>[1] = {},
    state: SkillsAnswer["state"] = "current"
  ) => asideWayOf({ list, state }, machine("edge-7", over));

  test("is for an owner, with the list the machine has", () => {
    expect(way()).toEqual({ can: "now", said: null });

    for (const over of [
      { role: "member" },
      { role: "viewer" },
      { state: "offline" },
      { spoke: "untrusted" },
    ] as const) {
      expect(way(over)).toEqual({ can: "no", said: null });
    }

    expect(way({}, "no-answer")).toEqual({ can: "no", said: null });
  });

  test("says one reason for both where neither can be done", () => {
    const rest = listOf([told("knots", { seenBy: [0] })]);

    const old = { list: rest, state: "current" } as const;
    const edge = machine("edge-7");
    const read = allowing("edge-7", "journal");

    expect(
      waysSaid("edge-7", linkWayOf(old, edge), asideWayOf(old, edge))?.why
    ).toBe(
      "edge-7 runs an older devbox that cannot link skills for the accounts that miss them, and can take off only those it put there."
    );
    expect(
      waysSaid("edge-7", linkWayOf(old, read), asideWayOf(old, read))?.why
    ).toBe("edge-7 does not let the hub link skills or take them off.");
    expect(
      waysSaid("edge-7", { can: "now", said: null }, asideWayOf(old, edge))?.why
    ).toBe(
      "edge-7 runs an older devbox that can take off only the skills it put there."
    );
    expect(waysSaid("edge-7", { can: "no", said: null }, way())).toBeNull();
  });
});
