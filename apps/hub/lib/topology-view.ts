/** How the map lies on the stage: how far it is moved, and how large it is. */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface Size {
  readonly height: number;
  readonly width: number;
}

/** What covers the stage at its right or at its foot, in px: the panel of what is picked. */
export interface Cover {
  readonly bottom: number;
  readonly right: number;
}

/** The stage with the map on it, as they were measured last. */
export interface Stage {
  readonly cover: Cover;
  readonly map: Size;
  readonly room: Size;
}

export const LEAST_ZOOM = 0.2;
export const MOST_ZOOM = 1.6;

/** The least that the map opens at. Smaller letters are hard to read. */
export const READABLE_ZOOM = 0.85;

/** How much one press makes the map larger. */
export const ZOOM_STEP = 1.2;

/** What the map keeps free around it on the stage. */
export const EDGE = 24;

/** The room at the foot of the stage for what lies on it. */
export const FOOT = 44;

const BESIDE = 12;
const UNDER_BAR = 16;
const KEPT = 64;

const clamp = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value));

/**
 * The whole map on the stage, no larger than it is. A tall one gets no smaller than `least`, so its
 * top shows. It leaves the room that the panel covers.
 */
export const fittedOn = ({ cover, map, room }: Stage, least: number) => {
  const free = room.width - cover.right;
  const tall = room.height - FOOT;

  const whole = Math.min(
    1,
    (room.width - EDGE * 2) / map.width,
    Math.max(least, (tall - EDGE) / map.height)
  );

  const zoom = clamp(
    cover.right === 0 ? whole : Math.min(whole, (free - EDGE) / map.width),
    LEAST_ZOOM,
    1
  );

  const down = (tall - map.height * zoom) / 2;

  return {
    x: Math.max(BESIDE, (free - map.width * zoom) / 2),
    y: cover.bottom === 0 ? Math.max(EDGE, down) : UNDER_BAR,
    zoom,
  } satisfies View;
};

/** `view` with some of the map always on the stage, so that nobody drags it out of sight. */
export const keptOn = ({ x, y, zoom }: View, { map, room }: Stage) =>
  ({
    x: clamp(x, KEPT - map.width * zoom, room.width - KEPT),
    y: clamp(y, KEPT - map.height * zoom, room.height - KEPT),
    zoom,
  }) satisfies View;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** `view` made larger by `by`, with what is at `at` on the stage left where it is. */
export const zoomedAt = (view: View, by: number, at: Point) => {
  const zoom = clamp(view.zoom * by, LEAST_ZOOM, MOST_ZOOM);
  const grown = zoom / view.zoom;

  return {
    x: at.x - (at.x - view.x) * grown,
    y: at.y - (at.y - view.y) * grown,
    zoom,
  } satisfies View;
};

/** The middle of the stage that nothing covers. */
export const middleOf = ({ cover, room }: Stage) =>
  ({
    x: (room.width - cover.right) / 2,
    y: (room.height - cover.bottom) / 2,
  }) satisfies Point;

const rolled = (
  at: number,
  by: number,
  { covered, map, room }: { covered: number; map: number; room: number }
) => {
  const first = Math.max(at, EDGE);
  const last = Math.min(at, room - covered - FOOT - map);

  return clamp(at - by, last, first);
};

/**
 * `view` moved by a turn of the wheel, up to the ends of the map, or null where it is at the end
 * already, so that the page scrolls on.
 */
export const wheeled = (view: View, by: Point, { cover, map, room }: Stage) => {
  const x = rolled(view.x, by.x, {
    covered: cover.right,
    map: map.width * view.zoom,
    room: room.width,
  });

  const y = rolled(view.y, by.y, {
    covered: cover.bottom,
    map: map.height * view.zoom,
    room: room.height,
  });

  return x === view.x && y === view.y
    ? null
    : ({ zoom: view.zoom, x, y } satisfies View);
};

/** A part of the stage, or of the map before it is made larger or smaller. */
export interface Box extends Point, Size {}

const into = (at: number, size: number, room: number) => {
  if (at < EDGE) {
    return EDGE - at;
  }

  return at + size > room - EDGE ? Math.max(room - EDGE - size, EDGE) - at : 0;
};

/** `view` moved by the least that shows `box`, which is where a thing stands on the stage now. */
export const showing = (view: View, box: Box, { cover, room }: Stage) =>
  ({
    x: view.x + into(box.x, box.width, room.width - cover.right),
    y: view.y + into(box.y, box.height, room.height - cover.bottom - FOOT),
    zoom: view.zoom,
  }) satisfies View;
