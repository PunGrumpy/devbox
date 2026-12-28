import { describe, expect, test } from "bun:test";

import {
  fittedOn,
  keptOn,
  LEAST_ZOOM,
  middleOf,
  MOST_ZOOM,
  showing,
  wheeled,
  zoomedAt,
} from "@/lib/topology-view";
import type { Stage } from "@/lib/topology-view";

const BARE = { bottom: 0, right: 0 };

const stage = (over: Partial<Stage> = {}) =>
  ({
    cover: BARE,
    map: { height: 420, width: 780 },
    room: { height: 620, width: 1160 },
    ...over,
  }) satisfies Stage;

const TALL = stage({ map: { height: 4000, width: 780 } });

describe("a map that is fitted", () => {
  test("stands in the middle at its own size where there is room", () => {
    expect(fittedOn(stage())).toEqual({ x: 190, y: 78, zoom: 1 });
  });

  test("leaves the panel its room, and shrinks for it", () => {
    const { x, zoom } = fittedOn(stage({ cover: { bottom: 0, right: 332 } }));

    expect(x).toBeGreaterThanOrEqual(12);
    expect(x + 780 * zoom).toBeLessThanOrEqual(1160 - 332);
  });

  test("stays large enough to read and shows its top where it is tall", () => {
    expect(fittedOn(TALL)).toMatchObject({ y: 24, zoom: 0.7 });
  });

  test("is as wide as a narrow stage at most", () => {
    const { x, zoom } = fittedOn(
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
    const top = fittedOn(TALL);
    const down = wheeled(top, { x: 0, y: 120 }, TALL);

    expect(wheeled(top, { x: 0, y: -120 }, TALL)).toBeNull();
    expect(down).toMatchObject({ x: top.x, y: top.y - 120 });
    expect(wheeled(fittedOn(stage()), { x: 0, y: 120 }, stage())).toBeNull();
  });

  test("reaches its foot with the wheel", () => {
    const end = wheeled(fittedOn(TALL), { x: 0, y: 90_000 }, TALL);

    expect(end?.y).toBeCloseTo(620 - 44 - 4000 * 0.7);
  });

  test("moves by the least that shows a thing, and not at all where it shows", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const box = { height: 36, width: 200, x: 100, y: 900 };

    expect(showing(view, { ...box, y: 100 }, stage())).toEqual(view);
    expect(showing(view, box, stage())).toEqual({
      x: 0,
      y: 620 - 44 - 24 - 36 - 900,
      zoom: 1,
    });
  });
});

test("the middle is of what the panel leaves", () => {
  expect(middleOf(stage({ cover: { bottom: 236, right: 0 } }))).toEqual({
    x: 580,
    y: 192,
  });
});
