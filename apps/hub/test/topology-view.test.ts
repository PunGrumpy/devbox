import { describe, expect, test } from "bun:test";

import {
  around,
  boxOn,
  clearing,
  EDGE,
  fittedOn,
  FOOT,
  keptOn,
  LEAST_ZOOM,
  middleOf,
  MOST_ZOOM,
  READABLE_ZOOM,
  showing,
  tallFor,
  wheeled,
  zoomedAt,
} from "@/lib/topology-view";
import type { Box, Stage } from "@/lib/topology-view";

const stage = (over: Partial<Stage> = {}) =>
  ({
    beside: 0,
    map: { height: 420, width: 780 },
    room: { height: 620, width: 1160 },
    ...over,
  }) satisfies Stage;

const opened = (on: Stage) => fittedOn(on, READABLE_ZOOM);

const TALL = stage({ map: { height: 4000, width: 780 } });

describe("a map that is fitted", () => {
  test("stands in the middle, and grows little where there is room", () => {
    const { x, y, zoom } = opened(stage());

    expect(zoom).toBeCloseTo(1.15, 5);
    expect(x).toBeCloseTo((1160 - 780 * zoom) / 2);
    expect(y).toBeCloseTo((620 - FOOT - 420 * zoom) / 2);
  });

  test("stays large enough to read and shows its top where it is tall", () => {
    expect(opened(TALL)).toMatchObject({ y: 24, zoom: READABLE_ZOOM });
  });

  test("shows all of a tall one to somebody who asks for it", () => {
    const tall = stage({ map: { height: 1200, width: 780 } });
    const { y, zoom } = fittedOn(tall, LEAST_ZOOM);

    expect(y).toBe(24);
    expect(y + 1200 * zoom).toBeLessThanOrEqual(620);
  });

  test("is as wide as a narrow stage at most", () => {
    const { x, zoom } = opened(
      stage({
        map: { height: 420, width: 700 },
        room: { height: 680, width: 640 },
      })
    );

    expect(x).toBeCloseTo(24);
    expect(700 * zoom).toBeCloseTo(592);
  });
});

describe("zoom", () => {
  test("leaves what is under the pointer where it is", () => {
    const view = { x: 40, y: 60, zoom: 1 };
    const at = { x: 300, y: 200 };
    const next = zoomedAt(view, 1.2, at);

    expect((at.x - next.x) / next.zoom).toBeCloseTo(at.x - view.x);
    expect((at.y - next.y) / next.zoom).toBeCloseTo(at.y - view.y);
  });

  test("ends at the least and at the most, and moves nothing there", () => {
    const view = { x: 40, y: 60, zoom: MOST_ZOOM };

    expect(zoomedAt(view, 2, { x: 9, y: 9 })).toEqual(view);
    expect(zoomedAt(view, 0.01, { x: 0, y: 0 }).zoom).toBe(LEAST_ZOOM);
  });
});

describe("a map that is moved", () => {
  test("never leaves the stage, however far it is dragged", () => {
    const { map, room } = stage();

    for (const far of [-9000, 9000]) {
      const { x, y } = keptOn({ x: far, y: far, zoom: 1 }, stage());

      expect(x + map.width).toBeGreaterThan(0);
      expect(x).toBeLessThan(room.width);
      expect(y + map.height).toBeGreaterThan(0);
      expect(y).toBeLessThan(room.height);
    }
  });

  test("lets the page scroll on where the wheel can move it no further", () => {
    const top = opened(TALL);
    const down = wheeled(top, { x: 0, y: 120 }, TALL);

    expect(wheeled(top, { x: 0, y: -120 }, TALL)).toBeNull();
    expect(down).toMatchObject({ x: top.x, y: top.y - 120 });
    expect(wheeled(opened(stage()), { x: 0, y: 120 }, stage())).toBeNull();
  });

  test("reaches its foot with the wheel", () => {
    const end = wheeled(opened(TALL), { x: 0, y: 90_000 }, TALL);

    expect(end?.y).toBeCloseTo(620 - FOOT - 4000 * READABLE_ZOOM);
  });

  test("moves by the least that shows a thing, and not at all where it shows", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const box = { height: 36, width: 200, x: 100, y: 900 };

    expect(showing(view, { ...box, y: 100 }, stage())).toEqual(view);
    expect(showing(view, box, stage())).toEqual({
      x: 0,
      y: 620 - FOOT - 36 - 900,
      zoom: 1,
    });
  });
});

describe("a pick beside the panel", () => {
  const beside = stage({ beside: 332, map: { height: 520, width: 1060 } });
  const free = 1160 - 332;
  const home = opened(beside);

  const isClear = (box: Box) =>
    box.x >= EDGE - 1 && box.x + box.width <= free - EDGE + 1;

  test("moves nothing where all of it is clear", () => {
    const box = { height: 200, width: 300, x: 20, y: 40 };

    expect(isClear(boxOn(home, box))).toBe(true);
    expect(clearing(home, box, beside)).toEqual(home);
  });

  test("slides clear at its size where the left of the map can leave", () => {
    const box = { height: 200, width: 260, x: 800, y: 40 };
    const next = clearing(home, box, beside);

    expect(isClear(boxOn(home, box))).toBe(false);
    expect(isClear(boxOn(next, box))).toBe(true);
    expect(next.zoom).toBe(home.zoom);
  });

  test("keeps the left of the map too where that costs little of its size", () => {
    const box = { height: 200, width: 700, x: 120, y: 40 };
    const next = clearing(home, box, beside);

    expect(isClear(boxOn(next, { ...box, width: 820, x: 0 }))).toBe(true);
    expect(next.zoom).toBeGreaterThan(home.zoom * 0.85);
  });

  test("shrinks no further than a name can be read", () => {
    const wide = { height: 200, width: 4000, x: 0, y: 0 };

    expect(clearing(home, wide, beside).zoom).toBeCloseTo(0.65, 5);
  });

  test("goes around all that belongs to it", () => {
    expect(around([])).toBeNull();
    expect(
      around([
        { height: 10, width: 10, x: 5, y: 40 },
        { height: 30, width: 5, x: 60, y: 0 },
      ])
    ).toEqual({ height: 50, width: 60, x: 5, y: 0 });
  });
});

describe("a stage for a tall map", () => {
  const room = { height: 700, width: 950 };

  test("stays as it is for a map that has room at a size people can read", () => {
    expect(tallFor({ height: 820, width: 950 }, room)).toBeNull();
  });

  test("grows to show all of one that has none, so that nothing is cut", () => {
    const map = { height: 1500, width: 950 };
    const height = tallFor(map, room) ?? 0;

    const { y, zoom } = opened(
      stage({ map, room: { height, width: 950 + 2 * EDGE } })
    );

    expect(zoom).toBeCloseTo(1);
    expect(y).toBe(EDGE);
    expect(y + map.height * zoom).toBeLessThanOrEqual(height - FOOT);
  });
});

test("the middle is of what the panel leaves", () => {
  expect(middleOf(stage({ beside: 332 }))).toEqual({ x: 414, y: 310 });
});
