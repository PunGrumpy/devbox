import { describe, expect, test } from "bun:test";

import { roomText, sizeText, usedText } from "@/lib/disk-size";
import {
  backOf,
  choicesAmong,
  choicesAnew,
  chooseKinds,
  chooseLine,
  groupBack,
  isAnyTicked,
  isLineOn,
  namedIn,
  NO_CHOICES,
  storageMachines,
  tickedOf,
} from "@/lib/storage";
import type { Line, WholeList } from "@/lib/storage";
import { groupsOf, unknownIn, withoutOf } from "@/lib/storage-brief";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import { allowing, machine } from "./support/machine";
import {
  line,
  LINES,
  LIST,
  NEWER,
  reportOf,
  storage,
  storing,
  truthOf,
} from "./support/storage";
import type { Linked } from "./support/storage";

const WHOLE = { lines: LINES, list: LIST } satisfies WholeList;

describe("a size", () => {
  test("of what comes back is never rounded up", () => {
    expect(roomText(19_390_000_000)).toBe("19.3 GB");
    expect(roomText(999_999)).toBe("under 1 MB");
    expect(roomText(0)).toBe("0 GB");
    expect(roomText(99_999_999)).toBe("99 MB");
    expect(roomText(197_900_000_000)).toBe("197 GB");
    expect(roomText(1_190_000_000_000)).toBe("1.1 TB");
  });

  test("of a disk is to the nearest", () => {
    expect(sizeText(83_680_000_000)).toBe("83.7 GB");
    expect(sizeText(0)).toBe("0 GB");
    expect(sizeText(299_600_000_000)).toBe("300 GB");
  });

  test("of what is used names its own unit only where the disk's is another", () => {
    expect(usedText({ total: 500e9, used: 314e9 })).toBe("314 of 500 GB");
    expect(usedText({ total: 500e9, used: 0 })).toBe("0 of 500 GB");
    expect(usedText({ total: 500e9, used: 40e6 })).toBe("40 MB of 500 GB");
    expect(usedText({ total: 2e12, used: 910e9 })).toBe("910 GB of 2 TB");
    expect(usedText({ total: 2e12, used: 1.2e12 })).toBe("1.2 of 2 TB");
  });
});

describe("what is ticked", () => {
  test("is everything at first, and named by its kinds", () => {
    const { back, goes } = storage();

    expect(backOf({ back, goes }, NO_CHOICES, null)).toBe(10e9);
    expect(namedIn(goes, NO_CHOICES, null)).toEqual([
      "worktrees",
      "bun",
      "npm",
    ]);
  });

  test("without a kind loses what that kind gives, and does not name it", () => {
    const { goes } = storage();
    const choices = chooseKinds(NO_CHOICES, ["bun"], false);

    expect(backOf(storage(), choices, null)).toBe(7e9);
    expect(tickedOf(choices, ["bun", "npm"])).toBe("mixed");
    expect(namedIn(goes, choices, null)).toEqual(["worktrees", "npm"]);
  });

  test("names the lines of a part, and only once all of the list is read", () => {
    const { goes } = storage();
    const choices = chooseLine(NO_CHOICES, line(1), false, null);

    expect(backOf(storage(), choices, null)).toBe(8e9);
    expect(isLineOn(choices, line(1))).toBe(false);
    expect(namedIn(goes, choices, null)).toBeNull();
    expect(namedIn(goes, choices, WHOLE)).toEqual([0, 2, "bun", "npm"]);
  });

  test("is a whole kind again once its last line is ticked, and none once its last is not", () => {
    const some = chooseLine(NO_CHOICES, line(0), false, WHOLE);
    const fewer = chooseLine(some, line(1), false, WHOLE);
    const none = chooseLine(fewer, line(2), false, WHOLE);

    expect(tickedOf(fewer, ["worktrees"])).toBe("mixed");
    expect(tickedOf(none, ["worktrees"])).toBe(false);

    const one = chooseLine(none, line(2), true, WHOLE);
    const two = chooseLine(one, line(0), true, WHOLE);

    expect(chooseLine(two, line(1), true, WHOLE).size).toBe(0);
  });

  test("never sends or counts a kind the page does not know", () => {
    const known = storage();

    const held = storage({
      back: 15e9,
      goes: [...known.goes, { back: 5e9, count: 2, kind: "moon-dust" }],
    });

    expect(backOf(held, NO_CHOICES, null)).toBe(10e9);
    expect(namedIn(held.goes, NO_CHOICES, null)).toEqual([
      "worktrees",
      "bun",
      "npm",
    ]);
    expect(unknownIn(held).map(({ kind }) => kind)).toEqual(["moon-dust"]);
    expect(groupsOf(held.goes).map(({ id }) => id)).toEqual([
      "worktrees",
      "caches",
    ]);
  });

  test("of a group nobody can size has no size, and can still go", () => {
    const held = storage({
      back: 0,
      goes: [{ back: null, count: 1, kind: "uv" }],
    });

    const [group] = groupsOf(held.goes);

    expect(group).toBeDefined();
    expect(group && groupBack(held, group, NO_CHOICES, null)).toBeNull();
    expect(isAnyTicked(held.goes, NO_CHOICES)).toBe(true);
  });
});

describe("a newer list", () => {
  test("keeps what a person unticked, under its new number", () => {
    const chosen = chooseLine(NO_CHOICES, line(1), false, WHOLE);
    const anew = choicesAnew(chosen);

    expect(tickedOf(anew, ["worktrees"])).toBe("mixed");
    expect(backOf(storage(), anew, null)).toBe(4e9);
    expect(namedIn(storage().goes, anew, null)).toBeNull();

    const moved = [
      line(0, { name: "Thread 9" }),
      line(1, { name: "Thread 2" }),
      line(2, { name: "Thread 1" }),
    ];

    const settled = choicesAmong(anew, moved, { lines: moved, list: NEWER });

    expect(moved.map((each) => isLineOn(settled, each))).toEqual([
      true,
      true,
      false,
    ]);
  });

  test("lets go of what is on it no more", () => {
    const chosen = chooseLine(NO_CHOICES, line(1), false, WHOLE);
    const lines = [line(0), line(1, { name: "Else" })];

    const settled = choicesAmong(choicesAnew(chosen), lines, {
      lines,
      list: NEWER,
    });

    expect(settled.size).toBe(0);
  });

  test("of only what a person unticked has nothing ticked", () => {
    const kept = [line(0), line(1)];
    let choices = NO_CHOICES;

    for (const each of kept) {
      choices = chooseLine(choices, each, false, WHOLE);
    }

    const settled = choicesAmong(
      choicesAmong(choicesAnew(choices), kept.slice(0, 1), null),
      kept.slice(1),
      { lines: kept, list: NEWER }
    );

    const goes = [{ back: 4e9, count: 2, kind: "worktrees" }];

    expect(tickedOf(settled, ["worktrees"])).toBe(false);
    expect(isAnyTicked(goes, settled)).toBe(false);
  });

  test("ticks neither of two that cannot be told apart", () => {
    const twins = [line(0, { name: "main" }), line(1, { name: "main" })];

    const only = chooseLine(
      chooseKinds(NO_CHOICES, ["worktrees"], false),
      line(0, { name: "main" }),
      true,
      null
    );

    const settled = choicesAmong(choicesAnew(only), twins, {
      lines: twins,
      list: NEWER,
    });

    expect(twins.filter((each) => isLineOn(settled, each))).toEqual([]);
  });
});

const KINDS = ["worktrees", "bun", "npm"] as const;

const linkedFrom = (random: Random, from: string) => {
  const things = Array.from({ length: 2 + random.int(9) }, (_, number) => ({
    kind: random.pick(KINDS),
    name: `${from} ${number}`,
  }));

  return {
    things,
    files: Array.from({ length: 3 + random.int(30) }, () => ({
      owners: new Set(
        Array.from({ length: 1 + random.int(3) }, () =>
          random.int(things.length)
        )
      ),
      size: 1 + random.int(1000),
    })),
  } satisfies Linked;
};

const goneOf = (named: readonly (number | string)[], lines: readonly Line[]) =>
  new Set(
    lines.flatMap(({ kind, line: number }) =>
      named.includes(kind) || named.includes(number) ? [number] : []
    )
  );

const chosenAtRandom = (random: Random, whole: WholeList) => {
  let choices = NO_CHOICES;
  const kept = new Set<string>();

  for (let step = random.int(12); step > 0; step -= 1) {
    const isOn = random.chance(0.4);
    const one = whole.lines[random.int(whole.lines.length)];
    const kind = random.pick(KINDS);

    if (one === undefined || random.chance(0.25)) {
      choices = chooseKinds(choices, [kind], isOn);

      for (const each of whole.lines.filter((other) => other.kind === kind)) {
        kept[isOn ? "delete" : "add"](each.name);
      }
    } else {
      choices = chooseLine(
        choices,
        one,
        isOn,
        random.chance(0.5) ? whole : null
      );
      kept[isOn ? "delete" : "add"](one.name);
    }
  }

  return { choices, kept };
};

test("the number is never above what comes back, and exact with at most one thing unticked", () => {
  for (let seed = 0; seed < 3000; seed += 1) {
    const random = seeded(seed);
    const linked = linkedFrom(random, "Thread");
    const { lines, storage: held } = reportOf(linked, LIST);
    const whole = { lines, list: LIST };
    const { choices, kept } = chosenAtRandom(random, whole);
    const named = namedIn(held.goes, choices, whole);

    expect(named).not.toBeNull();

    const gone = goneOf(named ?? [], lines);
    const truth = truthOf(linked, gone);
    const said = backOf(held, choices, whole);
    const lacks = truth - said;

    const isRight = lines.every(
      ({ line: at, name }) => gone.has(at) !== kept.has(name)
    );

    expect({ seed, isRight }).toEqual({ seed, isRight: true });
    expect({ seed, isAbove: lacks < 0 }).toEqual({ seed, isAbove: false });
    expect({ seed, isExact: kept.size > 1 || lacks === 0 }).toEqual({
      seed,
      isExact: true,
    });
    expect(backOf(held, choices, null)).toBeLessThanOrEqual(truth);
  }
});

test("what a person kept stays on a newer list, whatever moved on it", () => {
  for (let seed = 0; seed < 2000; seed += 1) {
    const random = seeded(seed + 5000);
    const before = linkedFrom(random, "Thread");
    const first = reportOf(before, LIST);

    const { choices, kept } = chosenAtRandom(random, {
      lines: first.lines,
      list: LIST,
    });

    const things = [
      ...before.things.filter(() => random.chance(0.7)),
      { kind: random.pick(KINDS), name: "New" },
    ].toSorted((a, b) =>
      random.chance(0.5) ? a.name.localeCompare(b.name) : 1
    );

    const after = {
      things,
      files: things.map((_, number) => ({
        owners: new Set([number, random.int(things.length)]),
        size: 1 + random.int(1000),
      })),
    } satisfies Linked;

    const second = reportOf(after, NEWER);
    const anew = choicesAnew(choices);
    const half = random.int(second.lines.length);

    const whole = { lines: second.lines, list: NEWER };

    const settled = choicesAmong(
      choicesAmong(anew, second.lines.slice(0, half), null),
      second.lines.slice(half),
      whole
    );

    const named = namedIn(second.storage.goes, settled, whole) ?? [];
    const gone = goneOf(named, second.lines);

    const wrong = second.lines.filter(
      ({ line: at, name }) => kept.has(name) && gone.has(at)
    );

    expect({ seed, wrong }).toEqual({ seed, wrong: [] });
    expect(backOf(second.storage, anew, null)).toBeLessThanOrEqual(
      truthOf(after, gone)
    );
    expect(backOf(second.storage, settled, whole)).toBeLessThanOrEqual(
      truthOf(after, gone)
    );
    expect({
      seed,
      is: isAnyTicked(second.storage.goes, settled),
    }).toEqual({ seed, is: named.length > 0 });
  }
});

describe("a machine with no list", () => {
  test("says which of the reasons it has", () => {
    expect(withoutOf(storing("edge-7"))).toBeNull();
    expect(withoutOf(storing("edge-7", {}, { state: "offline" }))).toBe("away");
    expect(withoutOf(machine("edge-7"))).toBe("old");
    expect(withoutOf(machine("studio", { kind: "mac" }))).toBe("mac");
    expect(withoutOf(machine("edge-7", { spoke: "untrusted" }))).toBe(
      "untrusted"
    );
    expect(withoutOf(allowing("edge-7", "reboot"))).toBe("not-allowed");
    expect(withoutOf(allowing("edge-7", "workspace"))).toBe("old");
  });

  test("is left out when it never had a devbox", () => {
    expect(
      storageMachines([
        storing("edge-7"),
        machine("edge-8", { spoke: null }),
        machine("edge-9"),
      ]).map(({ name }) => name)
    ).toEqual(["edge-7", "edge-9"]);
  });
});
