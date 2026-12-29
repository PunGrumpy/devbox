import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import {
  flightMs,
  marksOf,
  MOST_FLIGHTS,
  movedOn,
  wayBetween,
  wayFrom,
} from "@/lib/flight";
import type { Mark, Way } from "@/lib/flight";
import { SHEET } from "@/lib/floor";
import type { Floor, Spot } from "@/lib/floor";

const EASING = "cubic-bezier(0.45, 0, 0.1, 1)";
const SAME_SITTING_MS = 60_000;

interface Drawn {
  readonly floor: Floor;
  readonly k: number;
  /** When the report it draws was made. */
  readonly readAt: string;
}

interface Flying {
  readonly animations: readonly Animation[];
  readonly piece: HTMLElement;
  readonly to: Spot;
  readonly way: Way;
}

const wantsStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const isLater = (was: Drawn, now: Drawn) =>
  Date.parse(now.readAt) - Date.parse(was.readAt) > SAME_SITTING_MS;

const isElsewhere = (one: Spot, other: Spot) =>
  one.place !== other.place || one.x !== other.x || one.y !== other.y;

type Same = (one: Mark, other: Mark) => boolean;

const turningPoints = (marks: readonly Mark[], isSame: Same) =>
  marks.filter((mark, index) => {
    const before = marks[index - 1];
    const after = marks[index + 1];

    return (
      before === undefined ||
      after === undefined ||
      !isSame(before, mark) ||
      !isSame(mark, after)
    );
  });

const seenAlong = (marks: readonly Mark[], isSeen: (mark: Mark) => boolean) =>
  marks.flatMap((mark, index) => {
    const before = marks[index - 1];
    const opacity = Number(isSeen(mark));
    const frame = { opacity, offset: mark.at };

    return before === undefined || isSeen(before) === isSeen(mark)
      ? [frame]
      : [{ ...frame, opacity: 1 - opacity }, frame];
  });

const isAlike: Same = (one, other) => one.isInside === other.isInside;

const fly = (piece: HTMLElement, way: Way, { k }: Drawn) => {
  const marks = marksOf(way);
  const timing = { duration: flightMs(way), easing: EASING };
  const swaps = turningPoints(marks, isAlike);

  const who = [...piece.querySelectorAll("[data-stays]")].map((part) =>
    part.animate([{ opacity: 0 }, { opacity: 0 }], timing)
  );

  const sheet = [...piece.querySelectorAll("[data-sheet]")].map((part) =>
    part.animate(
      seenAlong(swaps, ({ isInside }) => !isInside),
      timing
    )
  );

  const capsule = [...piece.querySelectorAll("[data-capsule]")].flatMap(
    (part) => [
      part.animate(
        seenAlong(swaps, ({ isInside }) => isInside),
        timing
      ),
      part.animate(
        turningPoints(marks, (one, other) => one.turn === other.turn).map(
          ({ at, turn }) => ({ offset: at, rotate: `${turn}deg` })
        ),
        timing
      ),
    ]
  );

  return [
    piece.animate(
      marks.map(({ at, x, y }) => ({
        offset: at,
        transform: `translate(${(x - SHEET.w / 2) * k}px, ${(y - SHEET.h / 2) * k}px)`,
      })),
      timing
    ),
    ...capsule,
    ...sheet,
    ...who,
  ];
};

const wayOn = ({ animations, way }: Flying, to: Spot, floor: Floor) =>
  wayFrom(
    floor,
    way,
    animations[0]?.effect?.getComputedTiming().progress ?? 0,
    to
  );

type InAir = RefObject<ReadonlyMap<string, Flying>>;

const land = (inAir: InAir) => {
  for (const { animations } of inAir.current.values()) {
    for (const animation of animations) {
      animation.cancel();
    }
  }

  inAir.current = new Map();
};

/**
 * Flies a piece of work to its new station when a report says it stands elsewhere, on the floor in
 * `holder`. The floor is drawn as it is now before anything flies, so nobody waits for a flight. A
 * piece called elsewhere on its way turns to there from where it is.
 *
 * Nothing flies on the first floor, on one drawn to another size, on a report that comes long after
 * the one before it, in a tab that was in the back, or for a person who wants less motion. Nor does
 * anything when more change at once than an eye follows.
 */
export const useFlights = (
  holder: RefObject<HTMLElement | null>,
  { floor, k, readAt }: Drawn
) => {
  const last = useRef<Drawn | null>(null);
  const inAir = useRef<ReadonlyMap<string, Flying>>(new Map());

  useLayoutEffect(() => {
    const was = last.current;
    const now = { floor, k, readAt } satisfies Drawn;

    last.current = now;

    if (was === null) {
      return;
    }

    if (
      was.k !== k ||
      was.floor.w !== floor.w ||
      isLater(was, now) ||
      wantsStill()
    ) {
      land(inAir);

      return;
    }

    const flying = new Map(
      [...inAir.current].filter(([, { animations }]) =>
        animations.some(({ playState }) => playState === "running")
      )
    );

    const started = movedOn(was.floor.spots, floor.spots).filter(
      ({ to }) => !flying.has(to.key)
    );

    const isTooMany = flying.size + started.length > MOST_FLIGHTS;
    const spots = new Map(floor.spots.map((spot) => [spot.key, spot]));

    const ways = [
      ...[...flying].flatMap(([key, each]) => {
        const to = spots.get(key);

        return to !== undefined &&
          (isElsewhere(each.to, to) || !each.piece.isConnected)
          ? [{ to, way: wayOn(each, to, floor) }]
          : [];
      }),
      ...(isTooMany ? [] : started).map(({ from, to }) => ({
        to,
        way: wayBetween(floor, from, to),
      })),
    ];

    for (const { to, way } of ways) {
      const piece = holder.current?.querySelector<HTMLElement>(
        `[data-piece="${CSS.escape(to.key)}"]`
      );

      for (const animation of flying.get(to.key)?.animations ?? []) {
        animation.cancel();
      }

      if (piece) {
        flying.set(to.key, {
          animations: fly(piece, way, now),
          piece,
          to,
          way,
        });
      }
    }

    inAir.current = flying;
  }, [floor, holder, k, readAt]);

  useEffect(() => {
    const forget = () => {
      last.current = null;
      land(inAir);
    };

    document.addEventListener("visibilitychange", forget);

    return () => {
      document.removeEventListener("visibilitychange", forget);
    };
  }, []);
};
