import { createSide, isOver, isShown, isStill, WAITS_MS } from "@/lib/side";
import type { Side, Spot } from "@/lib/side";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";

const MOST_STEPS = 24;
const LONG_MS = 2000;
const SLIP_MS = 120;

const RESTED_MS = { button: 60, edge: 300 } satisfies Record<Spot, number>;

const PASSES = [
  10, 40, 59, 60, 100, 119, 120, 299, 300, 359, 360, 700,
] as const;

type Place = Spot | "page" | "side";

type SideStep =
  | { readonly do: "hide" | "narrow" }
  | { readonly do: "key" | "press" }
  | { readonly do: "menu" }
  | { readonly do: "mouse"; readonly to: Place }
  | { readonly do: "pass"; readonly ms: number };

const passing = (random: Random) => () => ({
  do: "pass" as const,
  ms: random.pick(PASSES),
});

const moving = (random: Random) => () => ({
  do: "mouse" as const,
  to: random.pick<Place>(["edge", "button", "side", "side", "page"]),
});

const toggling = (random: Random) => () => ({
  do: random.pick(["key", "press"] as const),
});

const stepIn = (random: Random) =>
  random.pick<() => SideStep>([
    moving(random),
    moving(random),
    moving(random),
    passing(random),
    passing(random),
    passing(random),
    toggling(random),
    () => ({ do: "menu" }),
    () => ({ do: "hide" }),
    () => ({ do: "narrow" }),
  ])();

const clockOf = () => {
  let now = 0;
  let due: { readonly at: number; readonly run: () => void } | null = null;

  const pass: (ms: number) => void = (ms) => {
    const at = now + ms;

    if (due === null || due.at > at) {
      now = at;

      return;
    }

    const { at: then, run } = due;

    now = then;
    due = null;
    run();
    pass(at - now);
  };

  return {
    pass,
    isWaiting: () => due !== null,
    later: (ms: number, run: () => void) => {
      const mine = { at: now + ms, run };

      due = mine;

      return () => {
        due = due === mine ? null : due;
      };
    },
    now: () => now,
  };
};

const isAway = (side: Side) => side.startsWith("folded");

/**
 * The sidebar stands where a person put it, whatever the mouse, the keys and the window do in
 * whatever order. Over the page it comes only for a mouse that rests, it stays for as long as the
 * mouse or its menu is there, and it goes once both are gone.
 */
export const sidebar = {
  steps: (random) => [
    ...(random.chance(0.8) ? [toggling(random)()] : []),
    ...Array.from({ length: 1 + random.int(MOST_STEPS) }, () => stepIn(random)),
  ],

  broken: async (steps) => {
    const clock = clockOf();
    let kept: "folded" | "shown" = "shown";
    let mouse: Place = "page";
    let cameAt = 0;
    let leftAt = 0;
    let isMenuOpen = false;

    const side = createSide(
      {
        choose: (value) => {
          kept = value;
        },
        get: () => kept,
      },
      clock.later
    );

    const stands = () => side.get();

    side.subscribe(() => {
      isMenuOpen &&= isOver(stands()) || isShown(stands());
    });

    const wrong = () => {
      const now = stands();

      if (clock.isWaiting() !== now in WAITS_MS) {
        return "it waits for nothing, or stands still where time should pass";
      }

      return isShown(now) === (kept === "shown")
        ? null
        : "how it stands is not what the browser remembers";
    };

    const toggle = (by: "key" | "press") => {
      const before = stands();

      side.send(by);

      const now = stands();

      if (isShown(now) === isShown(before) || !(isShown(now) || isAway(now))) {
        return "folding it or bringing it back does neither";
      }

      return isStill(now) === (by === "key")
        ? null
        : "a key slides it, or a press does not";
    };

    const moveTo = (to: Place) => {
      const before = stands();

      if (
        to === mouse ||
        (to === "side" && (isShown(before) || isAway(before)))
      ) {
        return null;
      }

      if (mouse !== "page") {
        side.send("off");
        leftAt = clock.now();
      }

      mouse = to;
      cameAt = clock.now();

      if (to === "page") {
        return null;
      }

      side.send(to);

      if (!isOver(before) && isOver(stands()) && to !== "side") {
        return "it comes as the mouse moves, and not as it rests";
      }

      return isOver(before) && !isOver(stands())
        ? "it goes as the mouse comes back"
        : null;
    };

    const pass = (ms: number) => {
      const before = stands();
      const isHeld = mouse !== "page" || isMenuOpen;

      clock.pass(ms);

      if (isOver(before)) {
        const isSlip = clock.now() - leftAt < SLIP_MS;

        return (isHeld || isSlip) && !isOver(stands())
          ? "it goes with the mouse or its menu there, or gone for a moment"
          : null;
      }

      const isRested =
        (mouse === "button" || mouse === "edge") &&
        clock.now() - cameAt >= RESTED_MS[mouse];

      return isOver(stands()) && !isRested
        ? "it comes for a mouse that has not rested"
        : null;
    };

    const leave = (does: "hide" | "narrow") => {
      side.send(does);
      mouse = "page";
      isMenuOpen &&= does === "hide";

      return isOver(stands()) && !isMenuOpen
        ? "it stays over a page nobody looks at"
        : null;
    };

    const turnMenu = () => {
      const before = stands();

      if (!isMenuOpen && !isOver(before) && !isShown(before)) {
        return null;
      }

      isMenuOpen = !isMenuOpen;
      side.send(isMenuOpen ? "menu opens" : "menu shuts");

      return isOver(stands()) === isOver(before)
        ? null
        : "its own menu shuts it or brings it";
    };

    const play = (step: SideStep) => {
      switch (step.do) {
        case "key":
        case "press": {
          return toggle(step.do);
        }

        case "mouse": {
          return moveTo(step.to);
        }

        case "pass": {
          return pass(step.ms);
        }

        case "menu": {
          return turnMenu();
        }

        case "hide":
        case "narrow": {
          return leave(step.do);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    const why = await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(step) ?? wrong())
    );

    if (why !== null) {
      return why;
    }

    if (isMenuOpen) {
      turnMenu();
    }

    moveTo("page");
    clock.pass(LONG_MS);

    return isShown(stands()) || isAway(stands())
      ? wrong()
      : "it stays over the page with nothing there to hold it";
  },
} satisfies Search<SideStep>;
