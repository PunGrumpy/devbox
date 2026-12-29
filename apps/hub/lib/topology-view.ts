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

/** The stage with the map on it, as they were measured last. */
export interface Stage {
  /** How much the panel of what is picked covers at the right of the stage, in px. */
  readonly beside: number;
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
export const FOOT = 52;

const MOST_FIT = 1.15;

const LEAST_BESIDE = 0.65;

const WORTH_LEFT = 0.85;
const KEPT = 64;

const clamp = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value));

/**
 * The whole map on the stage, little larger than it is. A tall one gets no smaller than `least`, so
 * that its top shows. What covers the stage does not count, as it is there for one thing only.
 */
export const fittedOn = (
  { map, room }: Pick<Stage, "map" | "room">,
  least: number
) => {
  const tall = room.height - FOOT;

  const zoom = clamp(
    Math.min(
      (room.width - EDGE * 2) / map.width,
      Math.max(least, (tall - EDGE) / map.height)
    ),
    LEAST_ZOOM,
    MOST_FIT
  );

  return {
    x: Math.max(EDGE, (room.width - map.width * zoom) / 2),
    y: Math.max(EDGE, (tall - map.height * zoom) / 2),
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
export const middleOf = ({ beside, room }: Stage) =>
  ({
    x: (room.width - beside) / 2,
    y: room.height / 2,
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
export const wheeled = (
  view: View,
  by: Point,
  { beside, map, room }: Stage
) => {
  const x = rolled(view.x, by.x, {
    covered: beside,
    map: map.width * view.zoom,
    room: room.width,
  });

  const y = rolled(view.y, by.y, {
    covered: 0,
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
export const showing = (view: View, box: Box, { beside, room }: Stage) =>
  ({
    x: view.x + into(box.x, box.width, room.width - beside),
    y: view.y + into(box.y, box.height, room.height - FOOT + EDGE),
    zoom: view.zoom,
  }) satisfies View;

/** Where `box` of the map stands on the stage in `view`. */
export const boxOn = ({ x, y, zoom }: View, box: Box) =>
  ({
    height: box.height * zoom,
    width: box.width * zoom,
    x: x + box.x * zoom,
    y: y + box.y * zoom,
  }) satisfies Box;

/** The box around all of `boxes`, or null around none. */
export const around = (boxes: readonly Box[]) => {
  if (boxes.length === 0) {
    return null;
  }

  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));

  return {
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    x,
    y,
  } satisfies Box;
};

/**
 * `view` with `box` of the map clear of what covers the stage. It is moved for that, and made
 * smaller only where the box has no room at the size it is. The left side of the map stays with it
 * where that costs little, so that no box is cut through its name.
 */
export const clearing = (view: View, box: Box, stage: Stage) => {
  const { beside, room } = stage;
  const free = room.width - beside - EDGE * 2;
  const end = box.x + box.width;

  const zoomFor = (width: number) =>
    Math.min(view.zoom, Math.max(LEAST_BESIDE, free / width));

  const isLeft = zoomFor(end) >= zoomFor(box.width) * WORTH_LEFT;
  const kept: Box = isLeft ? { ...box, width: end, x: 0 } : box;
  const zoom = zoomFor(kept.width);

  const at = boxOn(view, kept);

  const smaller = zoomedAt(view, zoom / view.zoom, {
    x: at.x + at.width / 2,
    y: at.y + at.height / 2,
  });

  return showing(smaller, boxOn(smaller, kept), stage);
};

/**
 * How tall the stage has to be for a map that is taller than the window at a size people can read,
 * or null for one that has room. The page scrolls past it then, and nothing of it is cut off.
 */
export const tallFor = (map: Size, room: Size) => {
  const wide = Math.min(1, room.width / map.width);
  const isRoom = map.height * Math.min(wide, READABLE_ZOOM) <= room.height;

  return isRoom ? null : Math.ceil(map.height * wide) + EDGE + FOOT;
};
