const SLOP_PX = 8;
const FLICK = 0.4;
const RECENT_MS = 80;
const GIVE_PX = 48;

interface Point {
  readonly at: number;
  readonly x: number;
}

/**
 * A finger on something it can push off the window's right edge. It is `down` until it has gone far
 * enough to say which way, and then it is `pushing`, from a finger at `from` with the panel at 0.
 */
export type Drag =
  | {
      readonly finger: number;
      readonly is: "down";
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly finger: number;
      readonly from: number;
      readonly is: "pushing";
      readonly path: readonly Point[];
    };

/** Where a finger is, and when. */
export interface Touch extends Point {
  readonly finger: number;
  readonly y: number;
}

/** What a finger that comes down starts: nothing while another one is on it. */
export const pressed = (drag: Drag | null, { finger, x, y }: Touch) =>
  drag ?? ({ finger, x, y, is: "down" } satisfies Drag);

/**
 * What a finger that moves does. Down or up is a scroll, which the page leaves to the browser, and
 * across is a push from where the panel stands by then, which `left` says.
 */
export const moved = (
  drag: Drag | null,
  { at, finger, x, y }: Touch,
  left: () => number
) => {
  if (drag === null || drag.finger !== finger) {
    return drag;
  }

  if (drag.is === "pushing") {
    return {
      ...drag,
      path: [
        ...drag.path.filter((point) => at - point.at < RECENT_MS),
        { at, x },
      ],
    } satisfies Drag;
  }

  const across = Math.abs(x - drag.x);
  const down = Math.abs(y - drag.y);

  if (Math.max(across, down) < SLOP_PX) {
    return drag;
  }

  return down >= across
    ? null
    : ({
        finger,
        from: x - left(),
        is: "pushing",
        path: [{ at, x }],
      } satisfies Drag);
};

/** How far the panel stands from its place under a finger at `x`. It gives a little the wrong way, and ever less. */
export const pushedTo = ({ from }: { readonly from: number }, x: number) => {
  const by = x - from;

  return by >= 0 ? by : (GIVE_PX * by) / (GIVE_PX - by);
};

const speedOf = (path: readonly Point[], now: number) => {
  const first = path.find(({ at }) => now - at < RECENT_MS);
  const last = path.at(-1);

  return first === undefined || last === undefined || last.at === first.at
    ? 0
    : (last.x - first.x) / (last.at - first.at);
};

const LONGEST_MS = 320;
const SHORTEST_MS = 120;
const START_SLOPE = 0.72 / 0.32;

/** What becomes of the panel when the browser takes the finger for something else: it goes back. */
export const STAYS = { ms: LONGEST_MS, shuts: false };

/**
 * What becomes of the panel, `width` wide, when the finger lets go at `now`: whether it shuts, and
 * over how many ms. A flick decides by itself, and a slower finger by whether it is past a quarter.
 * The time is the one in which the drawer's curve starts as fast as the finger went.
 */
export const letGo = (
  { from, path }: Extract<Drag, { is: "pushing" }>,
  now: number,
  width: number
) => {
  const speed = speedOf(path, now);
  const by = pushedTo({ from }, path.at(-1)?.x ?? from);
  const shuts = Math.abs(speed) < FLICK ? by > width / 4 : speed > 0;
  const left = shuts ? width - by : Math.abs(by);
  const toward = shuts ? speed : -speed;

  const ms =
    toward <= 0
      ? LONGEST_MS
      : Math.min(
          LONGEST_MS,
          Math.max(SHORTEST_MS, (START_SLOPE * left) / toward)
        );

  return { ms: Math.round(ms), shuts };
};
