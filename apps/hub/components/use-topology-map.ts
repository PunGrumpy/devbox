import {
  startTransition,
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

import { inSlices } from "@/lib/slices";
import type { Graph } from "@/lib/topology";
import type { Link } from "@/lib/topology-links";
import { keyOf, planning } from "@/lib/topology-plan";
import type { Ask, Plan, Room } from "@/lib/topology-plan";
import { placeFor, pxOf, roomFor } from "@/lib/topology-room";
import type { Place } from "@/lib/topology-room";
import { heardIn } from "@/lib/topology-scene";
import { fontsOf, guessed, measuredBy } from "@/lib/topology-text";
import type { Families, Measure } from "@/lib/topology-text";
import { keptWhole, troubledIn } from "@/lib/topology-wanted";

const ROOM = ".topology-room";
const SETTLED_MS = 120;

const sizeOf = (stage: Element) => {
  const { fontSize } = getComputedStyle(document.documentElement);
  const letters = 16 / (pxOf(fontSize) || 16);

  return {
    height: pxOf(getComputedStyle(stage).minHeight) * letters,
    width: stage.clientWidth * letters,
  };
};

/** The room the map has, and where the panel stands. */
export interface Seen {
  readonly place: Place;
  readonly room: Room;
}

const seenIn = (stage: Element | null) => {
  const size = stage === null ? undefined : sizeOf(stage);

  return {
    place: placeFor(size?.width ?? 0),
    room: roomFor(size),
  } satisfies Seen;
};

const isSame = (one: Seen | null, other: Seen) =>
  one?.place === other.place &&
  one.room.form === other.room.form &&
  one.room.height === other.room.height &&
  one.room.width === other.room.width;

/**
 * The room the map has now, or null before the page has one. `onWait` takes the page while it
 * waits, as its skeleton has the room that the map will have.
 */
export const useRoom = () => {
  const [seen, setSeen] = useState<Seen | null>(null);

  const onSeen = useCallback((next: Seen) => {
    setSeen((before) => (isSame(before, next) ? before : next));
  }, []);

  const onWait = useCallback(
    (page: HTMLElement | null) => {
      if (page !== null) {
        onSeen(seenIn(page.querySelector(ROOM)));
      }
    },
    [onSeen]
  );

  return { onSeen, onWait, seen };
};

/**
 * Tells of the room of `stage` whenever it changes. A stage that a person makes larger or smaller
 * scales its map at once, and the map is laid out again when it has settled.
 */
export const useStageRoom = (
  stage: RefObject<HTMLElement | null>,
  onSeen: (seen: Seen) => void
) => {
  useLayoutEffect(() => {
    const box = stage.current;

    if (box === null) {
      return () => null;
    }

    let wait = 0;

    const read = () => {
      onSeen(seenIn(box));
    };

    const watch = new ResizeObserver(() => {
      window.clearTimeout(wait);
      wait = window.setTimeout(read, SETTLED_MS);
    });

    watch.observe(box);
    read();

    return () => {
      window.clearTimeout(wait);
      watch.disconnect();
    };
  }, [onSeen, stage]);
};

const familiesNow = () => {
  const style = getComputedStyle(document.documentElement);

  return {
    mono: style.getPropertyValue("--font-geist-mono"),
    sans: style.getPropertyValue("--font-geist-sans"),
  } satisfies Families;
};

const penOf = () =>
  typeof document === "undefined" || document.fonts === undefined
    ? null
    : document.createElement("canvas").getContext("2d");

let measured: Measure | null = null;

const measureNow = () => {
  const pen = penOf();

  if (measured !== null || pen === null) {
    return measured ?? guessed;
  }

  const families = familiesNow();

  if (fontsOf(families).every((font) => document.fonts.check(font))) {
    measured = measuredBy(pen, families);
  }

  return measured;
};

const subscribeToFonts = (onChange: () => void) => {
  if (measureNow() !== null) {
    return () => null;
  }

  let isThere = true;
  const families = familiesNow();

  const settle = async () => {
    await Promise.allSettled(
      fontsOf(families).map(async (font) => {
        await document.fonts.load(font);
      })
    );

    const pen = penOf();

    measured = pen === null ? guessed : measuredBy(pen, families);

    if (isThere) {
      onChange();
    }
  };

  void settle();

  return () => {
    isThere = false;
  };
};

const notYet = () => null;

/** Measures the words of the map in the page's own fonts, or is null until those have come. */
export const useMeasure = () =>
  useSyncExternalStore(subscribeToFonts, measureNow, notYet);

interface Seated {
  readonly graph: Graph;
  readonly links: readonly Link[];
}

interface Settled<View> {
  readonly isOpening: boolean;
  readonly openings: number;
  readonly plan: Plan;
  readonly room: Room;
  readonly view: View;
}

/**
 * Where everything stands, and what stands there. It is worked out again only when what stands on
 * the map, what is open or the room changes, and never for a number or a state. Until that is
 * done the map keeps showing `view` as it was when all of it had a place. It is null while nothing
 * has one yet. `isOpening` says that a person opened something and nothing else changed, so that
 * what is on the map moves to make room, and `openings` counts how often that was so.
 */
export const usePlanned = <View extends Seated>(
  ask: Ask | null,
  view: View
) => {
  const [settled, setSettled] = useState<Settled<View> | null>(null);
  const key = useMemo(() => (ask === null ? null : keyOf(ask)), [ask]);
  const plan = settled?.plan ?? null;
  const isNow = plan !== null && plan.key === key;

  const settle = useEffectEvent((made: Plan, { room }: Ask) => {
    setSettled((before) => {
      const isOpening =
        before?.room === room &&
        before.view.graph === view.graph &&
        before.view.links === view.links;

      return {
        isOpening,
        room,
        view,
        openings: (before?.openings ?? 0) + (isOpening ? 1 : 0),
        plan: made,
      };
    });
  });

  useLayoutEffect(
    () =>
      ask === null || isNow
        ? () => null
        : inSlices(planning(ask, plan), (made, isAtOnce) => {
            if (isAtOnce) {
              settle(made, ask);
            } else {
              startTransition(() => {
                settle(made, ask);
              });
            }
          }),
    [ask, isNow, plan]
  );

  if (!isNow || settled === null || settled.view === view) {
    return settled;
  }

  const next = { ...settled, view } satisfies Settled<View>;

  setSettled(next);

  return next;
};

/** The icons that say how many more there are and that a person opened. */
export const useOpened = () => {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const onFold = useCallback((id: string) => {
    setOpened((before) =>
      before.has(id)
        ? new Set([...before].filter((each) => each !== id))
        : new Set([...before, id])
    );
  }, []);

  return { onFold, opened };
};

/** Opens what hides `id` when a person picks it. Whoever hides it again keeps it hidden. */
export const useOut = (
  id: string | null,
  hidden: Plan["hidden"] | undefined,
  onFold: (fold: string) => void
) => {
  const [last, setLast] = useState<string | null>(null);

  if (last === id) {
    return;
  }

  setLast(id);

  for (const [fold, ids] of hidden ?? []) {
    if (id !== null && ids.includes(id)) {
      onFold(fold);
    }
  }
};

/** Where each service listens, or did before it failed while this page was open. */
export const useHeard = (graph: Graph) => {
  const [seen, setSeen] = useState(() => ({
    graph,
    heard: heardIn(graph, new Map()),
  }));

  if (seen.graph === graph) {
    return seen.heard;
  }

  const heard = heardIn(graph, seen.heard);

  setSeen({ graph, heard });

  return heard;
};

interface Whole {
  readonly ids: readonly string[];
  readonly last: string | null;
  readonly troubled: readonly string[];
}

const wholeWith = (
  { troubled: before }: Pick<Whole, "troubled">,
  graph: Graph,
  last: string | null
) => {
  const troubled = keptWhole(before, troubledIn(graph));

  return {
    ids: last === null ? troubled : [...troubled, last],
    last,
    troubled,
  } satisfies Whole;
};

/**
 * The machines of a large fleet that are drawn whole: those with trouble, and the last one that a
 * person picked something on. `on` is that one now.
 */
export const useWhole = (graph: Graph, on: string | null) => {
  const [whole, setWhole] = useState<Whole>(() =>
    wholeWith({ troubled: [] }, graph, on)
  );

  const next = wholeWith(whole, graph, on ?? whole.last);

  if (next.ids.join("\n") === whole.ids.join("\n")) {
    return whole.ids;
  }

  setWhole(next);

  return next.ids;
};
