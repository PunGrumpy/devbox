import { describe, expect, test } from "bun:test";

import { dayOf } from "@/lib/readout";
import type { SetupMachine } from "@/lib/setups-lists";
import { tell } from "@/lib/setups-takers";

import {
  item,
  setupOf,
  thing,
  waitOf,
} from "../../../packages/cli/test/support/setups";
import { SETUP_WAIT_MS } from "../../../packages/machine/src/setup";
import type { SetupWait, WaitState } from "../../../packages/machine/src/setup";
import { setUp } from "./support/copying";
import { offline } from "./support/setups-pair";

const NOW = Date.parse("2027-01-01T08:00:00.000Z");
const UNTIL = dayOf(NOW + SETUP_WAIT_MS);

const GO = item("tool", "go");
const REX = item("app", "rex");
const CODEX = item("agent", "codex");

const bare = (name: string) => setUp(name, { apps: ["t3"] });
const off = (name: string) => offline(bare(name));

const busy = (name: string) =>
  ({
    ...bare(name),
    runs: [
      {
        endedAt: null,
        id: "1",
        startedAt: "2027-01-01T07:59:00.000Z",
        status: "running",
        tail: [],
        what: "update",
      },
    ],
  }) satisfies SetupMachine;

const told = (
  machines: readonly SetupMachine[],
  things = [GO],
  waits: readonly SetupWait[] = []
) =>
  tell(
    setupOf(
      machines.map(({ name }) => name),
      things,
      { waits }
    ),
    machines,
    { now: NOW },
    new Map()
  );

const split = ({ now, waits }: ReturnType<typeof told>) => ({
  now: now.map(({ machine }) => machine),
  waits: waits.map(({ machine, why }) => [machine, why]),
});

describe("what a press says before it", () => {
  test("is which machines get it now, which when they are back, and until which day", () => {
    const it = told([bare("desk"), off("mini"), busy("laptop")]);

    expect(split(it)).toEqual({
      now: ["desk"],
      waits: [
        ["mini", "off"],
        ["laptop", "busy"],
      ],
    });
    expect(it.words).toBe(
      `desk gets it now. mini is offline, and gets what it lacks when it is back, until ${UNTIL}. laptop is busy, and gets what it lacks once it is done.`
    );
  });

  test("speaks of more than one machine that is off as more", () => {
    expect(told([off("mini"), off("nas")]).words).toBe(
      `mini and nas are offline, and get what they lack when they are back, until ${UNTIL}.`
    );
  });

  test("has an end only where T3 Code restarts now, and says what waits for another press", () => {
    const it = told([off("mini"), busy("laptop")], [CODEX, GO]);

    expect(it.ends).toBeNull();
    expect(it.again).toBe(
      "If T3 Code on mini and laptop has to restart for Codex, that waits for one more press."
    );
    expect(it.words).toEndWith(it.again ?? "nothing");
  });

  test.each<readonly [WaitState, readonly string[], readonly string[]]>([
    ["waits", ["app/rex"], ["app/rex"]],
    ["going", ["app/rex"], ["app/rex"]],
    ["stopped", ["tool/go", "app/rex"], ["tool/go", "app/rex"]],
    ["no-owner", ["tool/go", "app/rex"], ["tool/go", "app/rex"]],
    ["needs-restart", ["tool/go", "app/rex"], ["app/rex"]],
  ])(
    "names nothing twice, and again only what stands still, where a row %s",
    (state, on, away) => {
      const named = (machine: SetupMachine) => {
        const { now, waits } = told(
          [machine],
          [GO, REX],
          [waitOf("mini", [GO], { state })]
        );

        return [...now, ...waits].flatMap(({ things }) =>
          things.map(({ id, kind }) => `${kind}/${id}`)
        );
      };

      expect(named(bare("mini"))).toEqual([...on]);
      expect(named(off("mini"))).toEqual([...away]);
    }
  );

  test("keeps nothing for a machine that does not trust this hub", () => {
    const it = told([{ ...bare("mini"), spoke: "untrusted" }]);

    expect(split(it)).toEqual({ now: [], waits: [] });
    expect(it.later.map(({ machine }) => machine)).toEqual(["mini"]);
  });

  test("gives to one machine first, and keeps nothing for the others", () => {
    const machines = [bare("desk"), off("mini")];
    const setup = setupOf(["desk", "mini"], [GO]);

    const it = tell(
      setup,
      machines,
      { first: "desk", now: NOW, things: [thing("tool", "go")] },
      new Map()
    );

    expect(split(it)).toEqual({ now: ["desk"], waits: [] });
  });
});
