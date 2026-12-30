import type { PointerEvent } from "react";

import { isByKey } from "@/lib/by-key";
import { restWhile } from "@/lib/rest";
import { sidePreference } from "@/lib/view";

/** What a mouse rests on to have a folded sidebar slide back over the page. */
export type Spot = "button" | "edge";

/**
 * How the sidebar stands. `shown` is beside the page and `folded` is off the window, and either got
 * there `at once` when nothing may slide. The others are of a folded one: a mouse rests `on edge` or
 * `on button` to bring it back, it is over the page with the mouse on it (`peeking`), with the mouse
 * gone for a moment (`leaving`), or with its menu open and the mouse there (`held`) or gone (`held
 * alone`), and it is `shutting` while it slides away.
 */
export type Side =
  | "folded at once"
  | "folded"
  | "held alone"
  | "held"
  | "leaving"
  | "on button"
  | "on edge"
  | "peeking"
  | "shown at once"
  | "shown"
  | "shutting";

/**
 * What happens to the sidebar. A `key` or a `press` folds it or brings it back. A mouse comes to its
 * `button`, to the window's `edge` or to the `side`bar over the page, and goes `off` them. `wait` is
 * that the time its state waits for has passed, `hide` that the tab went to the back or the keyboard
 * went on in the page the sidebar is over, and `narrow` that the window has no room for a sidebar.
 */
export type SideEvent =
  | Spot
  | "hide"
  | "key"
  | "menu opens"
  | "menu shuts"
  | "narrow"
  | "off"
  | "press"
  | "side"
  | "wait";

type Moves = Readonly<Partial<Record<SideEvent, Side>>>;

const SHOWN: Moves = { key: "folded at once", press: "folded" };

const AWAY: Moves = {
  hide: "folded at once",
  key: "shown at once",
  narrow: "folded at once",
  press: "shown",
};

const FOLDED: Moves = { ...AWAY, button: "on button", edge: "on edge" };
const RESTED_ON: Moves = { ...FOLDED, off: "folded", wait: "peeking" };

const NEXT: Readonly<Record<Side, Moves>> = {
  "folded at once": FOLDED,
  "held alone": {
    ...AWAY,
    button: "held",
    edge: "held",
    hide: "held alone",
    "menu shuts": "leaving",
    side: "held",
  },
  "on button": RESTED_ON,
  "on edge": RESTED_ON,
  "shown at once": SHOWN,
  folded: FOLDED,
  held: {
    ...AWAY,
    hide: "held alone",
    "menu shuts": "peeking",
    off: "held alone",
  },
  leaving: {
    ...AWAY,
    button: "peeking",
    edge: "peeking",
    "menu opens": "held alone",
    side: "peeking",
    wait: "shutting",
  },
  peeking: { ...AWAY, "menu opens": "held", off: "leaving" },
  shown: SHOWN,
  shutting: {
    ...AWAY,
    "menu opens": "held alone",
    side: "peeking",
    wait: "folded",
  },
};

/** How long the sidebar stands as it does before it goes on by itself. One that is not here stays. */
export const WAITS_MS: Readonly<Partial<Record<Side, number>>> = {
  "on button": 60,
  "on edge": 300,
  leaving: 120,
  shutting: 360,
};

/** Whether the sidebar stands beside the page. */
export const isShown = (side: Side) => side.startsWith("shown");

/** Whether the sidebar got where it stands with nothing sliding. */
export const isStill = (side: Side) => side.endsWith("at once");

/** Whether a folded sidebar stands over the page. */
export const isOver = (side: Side) =>
  ["held", "held alone", "leaving", "peeking"].includes(side);

const after = (ms: number, run: () => void) => {
  const timer = setTimeout(run, ms);

  return () => {
    clearTimeout(timer);
  };
};

/**
 * Keeps how the sidebar stands and lets its time pass. `kept` remembers whether it is folded, and
 * `later` runs something once some ms have passed, unless what it returns is called before.
 */
export const createSide = (
  kept: Pick<typeof sidePreference, "choose" | "get">,
  later = after
) => {
  const listeners = new Set<() => void>();
  let side: Side | null = null;
  let stop: (() => void) | null = null;

  const get = () => {
    side ??= `${kept.get()} at once`;

    return side;
  };

  const send = (event: SideEvent) => {
    const next = NEXT[get()][event] ?? side;

    if (next === null || next === side) {
      return;
    }

    const ms = WAITS_MS[next];

    side = next;
    stop?.();

    stop =
      ms === undefined
        ? null
        : later(ms, () => {
            send("wait");
          });

    if (event === "key" || event === "press") {
      kept.choose(isShown(next) ? "shown" : "folded");
    }

    for (const listener of listeners) {
      listener();
    }
  };

  return {
    get,
    send,
    getServer: () => "shown at once" as const,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** The sidebar of this page, which every part that folds it, brings it back or draws it shares. */
export const sidebar = createSide(sidePreference);

/**
 * What tells the sidebar that a mouse is on something, and that it left. The sidebar itself also
 * counts a mouse that stands still as it slides under it, and what brings it back does not.
 */
export const mouseOn = (on: Spot | "side") => {
  const onMouse = ({ pointerType }: PointerEvent) => {
    if (pointerType === "mouse") {
      sidebar.send(on);
    }
  };

  return {
    onPointerLeave: () => {
      sidebar.send("off");
    },
    onPointerMove: onMouse,
    ...(on === "side" && { onPointerEnter: onMouse }),
  };
};

/** Whether a person folded the sidebar away, over the page or not. */
export const isFolded = () => !isShown(sidebar.get());

/** Folds the sidebar away when it shows, and shows it when it is folded. It slides unless a key asked. */
export const toggleSide = () => {
  if (isByKey()) {
    sidebar.send("key");
  } else {
    void restWhile(() => {
      sidebar.send("press");
    });
  }
};
