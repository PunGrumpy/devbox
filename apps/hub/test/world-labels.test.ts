import { describe, expect, test } from "bun:test";

import { OWN_CHOICES } from "@/lib/factory-look";
import { labelsIn } from "@/world/engine/labels";
import type { Point, Tag } from "@/world/engine/labels";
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

test("no label covers the dot of another, however close the two places are", () => {
  const covered = Array.from({ length: 400 }, (_, at) => {
    const near = { x: 400 + (at % 20) * 7, y: 300 + Math.floor(at / 20) * 8 };
    const far = { x: 470, y: 380 };
    const tags = [tagAt("merged", far), tagAt("edge-1", near)];
    const stood = labelsIn(tags, { outline: FLOOR, room: ROOM, weights: [] });
    const { dx, dy } = stood.get("edge-1") ?? { dx: 0, dy: 0 };
    const x = near.x + dx - 65;
    const y = near.y + dy;

    return far.x > x && far.x < x + 130 && far.y > y && far.y < y + 28;
  }).filter(Boolean);

  expect(covered).toEqual([]);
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
