import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { linkedOf } from "@/lib/setups-form";
import {
  byAccount,
  leftWords,
  nextStop,
  walkOf,
  walkWords,
} from "@/lib/setups-walk";
import type { WalkStop } from "@/lib/setups-walk";

import { seeded } from "../../../packages/cli/test/search/search";
import { item, setupOf } from "../../../packages/cli/test/support/setups";
import { account, setUp } from "./support/copying";
import { fleetFor, taken } from "./support/setups-fleet";

const listed = (id: string, name: string) => ({
  ...item("account", `claudeAgent:${id}`),
  name,
});

const SETUP = setupOf(
  ["desk-1", "laptop", "mini"],
  [listed("claude_work", "Work"), listed("claude_home", "Home")]
);

const NOBODY: ReadonlySet<string> = new Set();
const nobody = () => false;

const fleet = (mini: Partial<Machine> = {}) => [
  setUp(
    "desk-1",
    {},
    {
      accounts: [
        account("claude_work", "Work", { sameAs: 1 }),
        account("claude_home", "Home"),
      ],
    }
  ),
  setUp(
    "laptop",
    {},
    {
      accounts: [
        account("claude_work", "Work", { signedIn: false }),
        account("claude_home", "Home", { signedIn: false }),
      ],
    }
  ),
  setUp(
    "mini",
    {},
    {
      accounts: [account("claude_work", "Work", { signedIn: false })],
      ...mini,
    }
  ),
];

const walk = (
  machines: readonly Machine[],
  over: Partial<Parameters<typeof walkOf>[2]> = {}
) =>
  walkOf(SETUP, machines, {
    first: null,
    isSeen: nobody,
    seen: NOBODY,
    ...over,
  });

const keysOf = (stops: readonly WalkStop[]) => stops.map(({ key }) => key);

const WORK_LAPTOP = "laptop/claudeAgent:claude_work";
const WORK_MINI = "mini/claudeAgent:claude_work";
const HOME_LAPTOP = "laptop/claudeAgent:claude_home";

describe("the sign-ins of a setup", () => {
  test("go by account and then by machine", () => {
    const walked = walk(fleet());

    expect(keysOf(walked.stops)).toEqual([WORK_LAPTOP, WORK_MINI, HOME_LAPTOP]);
    expect(leftWords(walked)).toBe("3 of 3 left");
  });

  test("start with the machine a person came from", () => {
    expect(keysOf(walk(fleet(), { first: "Mini" }).stops)).toEqual([
      WORK_MINI,
      WORK_LAPTOP,
      HOME_LAPTOP,
    ]);
  });

  test("keep their place once they are done, so nothing moves", () => {
    const seen = new Set([WORK_LAPTOP, WORK_MINI, HOME_LAPTOP]);

    const walked = walk(fleet(), {
      isSeen: (machine, id) => machine === "laptop" && id === "claude_work",
      seen,
    });

    expect(keysOf(walked.stops)).toEqual([...seen]);
    expect(walked.stops.map(({ isDone }) => isDone)).toEqual([
      true,
      false,
      false,
    ]);
    expect(leftWords(walked)).toBe("2 of 3 left");
    expect(
      byAccount(walked.stops).map((each) => walkWords(each, NOBODY))
    ).toEqual(["1 of 2 machines", "laptop"]);
    expect(
      byAccount(walked.stops).map((each) =>
        walkWords(each, new Set([HOME_LAPTOP]))
      )
    ).toEqual(["1 of 2 machines", "Skipped"]);
  });

  test("leave out a machine that is off, and say what waits for it", () => {
    const walked = walk(fleet({ state: "offline" }), {
      isSeen: (machine) => machine === "laptop",
    });

    expect(walked.stops).toEqual([]);
    expect(leftWords(walked)).toBe("The rest waits until mini is back.");
  });

  test("tell of an account that is another one, and how to sign out of it", () => {
    const walked = walk(
      fleet({ accounts: [account("claude_work", "Work", { sameAs: 2 })] }),
      { isSeen: (machine) => machine === "laptop" }
    );

    expect(
      walked.mistaken.map(({ as, command, machine }) => ({
        as,
        command,
        machine,
      }))
    ).toEqual([
      {
        as: "desk-1",
        command:
          "CLAUDE_CONFIG_DIR=~/.agent-accounts/claude_work claude auth logout",
        machine: "mini",
      },
    ]);
    expect(leftWords(walked)).toBe("1 account to sign out of first");
  });

  test("are over where nobody has to sign in", () => {
    const over = setupOf(["desk-1"], SETUP.things);

    expect(
      leftWords(
        walkOf(over, fleet(), { first: null, isSeen: nobody, seen: NOBODY })
      )
    ).toBe("No account waits for a sign-in.");
  });
});

describe("the next sign-in", () => {
  const SEEDS = Array.from({ length: 100 }, (_, seed) => seed);

  test.each(SEEDS)(
    "comes for every one, a skipped one last, until none is left, with seed %d",
    (seed) => {
      const random = seeded(seed);
      const machines = fleetFor(random);
      const { draft, told } = linkedOf(machines, [], null);
      const lacking = [...told.now, ...told.later];

      const after = machines.map((machine) => {
        const lacks = lacking.find((each) => each.machine === machine.name);

        return lacks === undefined ? machine : taken(machine, lacks.things);
      });

      const done = new Set<string>();
      const skipped = new Set<string>();
      let seen = NOBODY;
      let at: string | null = null;

      const stopsNow = () => {
        const { stops } = walkOf(draft, after, {
          first: null,
          isSeen: (machine, id) =>
            [...done].some(
              (key) => key.startsWith(`${machine}/`) && key.endsWith(`:${id}`)
            ),
          seen,
        });

        seen = new Set([...seen, ...keysOf(stops)]);

        return stops;
      };

      const all = keysOf(stopsNow());

      for (let turn = 0; turn < all.length * 3; turn += 1) {
        const from = at;
        const stop = nextStop(stopsNow(), from, skipped);

        if (stop === null) {
          break;
        }

        const left = all.filter((key) => !done.has(key));

        const hasOther = left.some((key) => !skipped.has(key) && key !== from);

        expect(left).toContain(stop.key);
        expect(hasOther && skipped.has(stop.key)).toBe(false);

        at = stop.key;

        if (random.int(3) === 0 && !skipped.has(stop.key)) {
          skipped.add(stop.key);
        } else {
          done.add(stop.key);
        }
      }

      expect([...done].toSorted()).toEqual(all.toSorted());
      expect(nextStop(stopsNow(), at, skipped)).toBeNull();
    }
  );
});
