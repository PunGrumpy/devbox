import { describe, expect, test } from "bun:test";

import { OWN_CHOICES } from "@/lib/factory-look";
import { labelsIn } from "@/world/engine/labels";
import type { Ground, Point, Tag } from "@/world/engine/labels";
import { createRun } from "@/world/engine/run";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { SKINS } from "./support/worlds";

graphicsCard();

const ROOM = { h: 800, w: 1100, x: 0, y: 0 };

const FLOOR = [
  { x: 550, y: 150 },
  { x: 900, y: 400 },
  { x: 550, y: 650 },
  { x: 200, y: 400 },
];

const PLACES = {
  board: { x: 520, y: 330 },
  "edge-1": { x: 330, y: 380 },
  "edge-2": { x: 420, y: 480 },
  merged: { x: 780, y: 390 },
  "pull-request": { x: 640, y: 300 },
} satisfies Record<string, Point>;

const tagAt = (id: string, at: Point) =>
  ({
    id,
    across: [],
    clear: [],
    h: 28,
    had: null,
    isCalling: false,
    isSigned: false,
    isSpare: false,
    perches: [{ ...at, isFoot: false }],
    w: 130,
  }) satisfies Tag;

const areasOf = (outline: readonly Point[] | null) => {
  const stood = labelsIn(
    Object.entries(PLACES).map(([id, at]) => tagAt(id, at)),
    { outline, room: ROOM, weights: [] }
  );

  return Object.entries(PLACES).map(([id, at]) => {
    const { dx, dy } = stood.get(id) ?? { dx: Number.NaN, dy: Number.NaN };

    return { at, id, x: at.x + dx - 65, y: at.y + dy };
  });
};

const isIn = ({ x, y }: Point) =>
  Math.abs(x - 550) / 350 + Math.abs(y - 400) / 250 < 1;

const cornersOf = ({ x, y }: Point) => [
  { x, y },
  { x: x + 130, y },
  { x, y: y + 28 },
  { x: x + 130, y: y + 28 },
];

test("a label stands outside the outline of the world where there is room for it", () => {
  const within = (outline: typeof FLOOR | null) =>
    areasOf(outline).filter((area) => cornersOf(area).some(isIn)).length;

  expect(within(null)).toBe(5);
  expect(within(FLOOR)).toBe(0);
});

test("a label is at the end of its sign where one can read that, wherever the outline is", () => {
  const right = { x: 560, y: 400 };
  const left = { x: 480, y: 420 };

  const signed = {
    ...tagAt("sign", right),
    isSigned: true,
    perches: [right, left].map((at) => ({ ...at, isFoot: false })),
  };

  const endOf = (weights: Ground["weights"]) => {
    const stood = labelsIn([signed], {
      weights,
      outline: FLOOR,
      room: ROOM,
    }).get("sign");

    return stood?.at === 0
      ? right.x + stood.dx - 65
      : left.x + (stood?.dx ?? 0) + 65;
  };

  expect(endOf([])).toBe(right.x + 4);
  expect(
    endOf([{ h: 200, w: 400, weight: 80, x: right.x, y: right.y - 100 }])
  ).toBe(left.x - 4);
});

test("no label lies on the line of another", () => {
  const areas = areasOf(FLOOR);

  const crossed = areas.flatMap(({ at, id, x, y }) => {
    const from = {
      x: Math.min(x + 118, Math.max(x + 12, at.x)),
      y: y + 28,
    };

    return areas
      .filter(
        (other) =>
          other.id !== id &&
          Array.from({ length: 101 }, (_, step) => step / 100).some((part) => {
            const px = from.x + (at.x - from.x) * part;
            const py = from.y + (at.y - from.y) * part;

            return (
              px > other.x &&
              px < other.x + 130 &&
              py > other.y &&
              py < other.y + 28
            );
          })
      )
      .map((other) => `${id} under ${other.id}`);
  });

  expect(crossed).toEqual([]);
});

const NARROW = {
  outline: FLOOR.map(({ x, y }) => ({ x: x - 400, y: y - 100 })),
  room: { h: 384, w: 320, x: 8, y: 8 },
  weights: [],
} satisfies Ground;

const pairs = Array.from({ length: 400 }, (_, step) => [
  { x: 135, y: 140 },
  { x: 120 + (step % 20) * 7, y: 120 + Math.floor(step / 20) * 8 },
]);

const standOf = (places: readonly Point[]) => {
  const stood = labelsIn(
    places.map((at, id) => tagAt(`${id}`, at)),
    NARROW
  );

  return places.map((at, id) => {
    const { dx, dy } = stood.get(`${id}`) ?? { dx: 0, dy: -28 };
    const x = at.x + dx - 65;
    const y = at.y + dy;

    return {
      x,
      y,
      at,
      from: { x: Math.min(x + 118, Math.max(x + 12, at.x)), y: y + 28 },
    };
  });
};

test("no label comes near the dot of another, however close the two places are", () => {
  const covered = pairs.filter((places) =>
    standOf(places).some(({ x, y }, id, all) =>
      all.some(
        ({ at }, other) =>
          other !== id &&
          Math.abs(at.x - x - 65) < 70 &&
          Math.abs(at.y - y - 14) < 19
      )
    )
  );

  expect(covered).toEqual([]);
});

const sideOf = (one: Point, two: Point, at: Point) =>
  Math.sign(
    (two.x - one.x) * (at.y - one.y) - (two.y - one.y) * (at.x - one.x)
  );

test("the lines of two labels do not meet", () => {
  const met = pairs.filter((places) => {
    const [one, two] = standOf(places);

    return (
      one !== undefined &&
      two !== undefined &&
      sideOf(one.from, one.at, two.from) * sideOf(one.from, one.at, two.at) <
        0 &&
      sideOf(two.from, two.at, one.from) * sideOf(two.from, two.at, one.at) < 0
    );
  });

  expect(met).toEqual([]);
});

test("a name that could only stand poorly has none, unless somebody waits there", () => {
  const crowd = Array.from({ length: 24 }, (_, step) => ({
    h: 60,
    w: 60,
    weight: 0.4,
    x: (step % 6) * 60,
    y: Math.floor(step / 6) * 100,
  }));

  const isNamed = (isCalling: boolean) =>
    labelsIn([{ ...tagAt("board", { x: 160, y: 200 }), isCalling }], {
      ...NARROW,
      weights: crowd,
    }).get("board") !== null;

  expect(isNamed(false)).toBe(false);
  expect(isNamed(true)).toBe(true);
});

test("a name has its line to a point of its place that is in view, and none when none is", () => {
  const away = { isFoot: false, x: 700, y: 150 };
  const seen = { isFoot: false, x: 160, y: 300 };

  const nameOf = (perches: Tag["perches"]) =>
    labelsIn(
      [{ ...tagAt("board", seen), perches, isCalling: true }],
      NARROW
    ).get("board");

  expect(nameOf([away, seen])?.at).toBe(1);
  expect(nameOf([away])).toBeNull();
});

const svg = (name: string) =>
  document.createElementNS("http://www.w3.org/2000/svg", name);

const openWith = (skin: (typeof SKINS)[number][1]) => {
  const holder = document.createElement("div");
  const ring = svg("polygon");
  const scene = sceneOf(factsOf(crowdOn(2, 8)));
  const name = scene.rooms[0]?.name ?? "";

  const labels = [`machine:${name}`, "merged"].map((id) => {
    const label = document.createElement("a");

    label.dataset.place = id;
    Object.defineProperties(label, {
      offsetHeight: { value: 28 },
      offsetWidth: { value: 90 },
    });

    return label;
  });

  holder.append(ring, ...labels);

  const run = createRun(
    skin,
    holder,
    {
      choices: OWN_CHOICES,
      lit: { isNight: true, isStill: true, pace: "lively" },
    },
    () => {
      expect.unreachable();
    }
  );

  run.resize(1100, 800);
  run.open(scene, OWN_CHOICES);
  run.draw(0);

  return { labels, name, ring, run };
};

describe.each(SKINS)("in %s", (_, skin) => {
  test("the place that a name is pointed at has a line round it, and none is left when it is not", () => {
    const { ring, run } = openWith(skin);
    const points = () => (ring.getAttribute("points") ?? "").split(" ");

    expect(points()).toEqual([""]);
    run.outline("merged");
    run.draw(0);
    expect(points().length).toBeGreaterThan(3);
    run.outline(null);
    run.draw(0);
    expect(points()).toEqual([""]);
    run.close();
  });

  test("the place seen from near has no label", () => {
    const { labels, name, run } = openWith(skin);
    const off = () => labels.map(({ dataset }) => dataset.off !== undefined);

    expect(off()).toEqual([false, false]);

    for (const label of labels.slice(0, 1)) {
      label.dataset.here = "";
    }

    run.look({ id: `machine:${name}`, kind: "place" });
    run.step(10);
    run.draw(0);
    expect(off()[0]).toBe(true);
    run.close();
  });
});
