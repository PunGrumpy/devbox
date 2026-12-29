import { afterEach, describe, expect, test } from "bun:test";

import { OWN_CHOICES } from "@/lib/factory-look";
import { mixed } from "@/world/engine/motion";
import { createRun } from "@/world/engine/run";
import type { Scene } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT = { isNight: true, isStill: true, pace: "lively" } as const;
const LETTER = 6;
const WIDE = 190;
const ALONG = Array.from({ length: 24 }, (_, at) => (at + 1) / 25);

const VIEWS = [342, 762].flatMap((wide) =>
  [1, 2, 3, 4, 6, 9, 12].map((machines) => [machines, wide] as const)
);

afterEach(() => {
  document.body.replaceChildren();
});

const nobody = () => {
  throw new Error("nobody points at the world");
};

const isMachine = (id: string) => id.startsWith("machine:");

const holderFor = (
  ids: readonly string[],
  {
    calls = new Set<string>(),
    least = 0,
  }: { calls?: ReadonlySet<string>; least?: number } = {}
) => {
  const holder = document.createElement("div");

  for (const id of ids) {
    const label = document.createElement("a");
    const line = document.createElement("line");

    label.dataset.place = id;
    label.toggleAttribute("data-calls", calls.has(id));
    label.toggleAttribute("data-spare", isMachine(id) && !calls.has(id));
    Object.defineProperties(label, {
      offsetHeight: { value: 28 },
      offsetWidth: {
        value: Math.max(least, id.replace("machine:", "").length * LETTER + 28),
      },
    });
    line.dataset.line = id;
    holder.append(label, line);
  }

  document.body.append(holder);

  return holder;
};

const linesOver = (
  skin: (typeof SKINS)[number][1],
  { rooms, ...scene }: Scene,
  [wide, high]: readonly [number, number]
) => {
  const stations = [
    ...(scene.hasBoard ? ["board"] : []),
    "pull-request",
    "merged",
  ];

  const holder = holderFor([
    ...rooms.map(({ name }) => `machine:${name}`),
    ...stations,
  ]);

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(wide, high);
  run.open({ ...scene, rooms }, OWN_CHOICES);
  run.draw(0);

  const over = stations.flatMap((id) => {
    const line = holder.querySelector(`[data-line="${id}"]`);
    const at = (name: string) => Number(line?.getAttribute(name));

    const crossed = ALONG.map((part) =>
      run.under(
        mixed(at("x1"), at("x2"), part),
        mixed(at("y1"), at("y2"), part)
      )
    ).filter((target) => target?.kind === "place" && isMachine(target.id));

    return crossed.length === 0 ? [] : [`${id} ${crossed.length}`];
  });

  run.close();

  return over;
};

const crossedIn = (
  skin: (typeof SKINS)[number][1],
  machines: number,
  wide: number
) =>
  [1, 3, 8].flatMap((each) =>
    [[], [taskOn("edge-1", "1")]].flatMap((tasks) =>
      linesOver(
        skin,
        sceneOf(factsOf(crowdOn(machines, machines * each), tasks)),
        [wide, wide < 500 ? 530 : 764]
      ).map((line) => `${each} each, ${tasks.length} tasks: ${line}`)
    )
  );

const labelledIn = (
  skin: (typeof SKINS)[number][1],
  machines: number,
  wide: number
) => {
  const scene = sceneOf(factsOf(crowdOn(machines, machines * 5)));

  const calls = new Set(
    scene.folks
      .filter(({ status }) => status === "blocked" || status === "failed")
      .map(({ machine }) => `machine:${machine}`)
  );

  const ids = [
    ...scene.rooms.map(({ name }) => `machine:${name}`),
    "pull-request",
    "merged",
  ];

  const holder = holderFor(ids, {
    calls,
    least: WIDE,
  });

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(wide, wide < 500 ? 530 : 764);
  run.open(scene, OWN_CHOICES);
  run.draw(0);
  run.close();

  const off = [...holder.querySelectorAll<HTMLElement>("a[data-off]")].map(
    ({ dataset }) => dataset.place ?? ""
  );

  return { calls, off };
};

describe.each(SKINS)("a machine where somebody waits in %s", (_, skin) => {
  test.each([342, 540, 762])(
    "has its label among 12 machines, %d pixels wide",
    (wide) => {
      const { calls, off } = labelledIn(skin, 12, wide);

      expect(calls.size).toBe(4);
      expect(off).not.toEqual([]);
      expect(off.filter((id) => calls.has(id))).toEqual([]);
    }
  );
});

describe.each(SKINS)("the line of a station in %s", (_, skin) => {
  test.each(VIEWS)(
    "crosses none of %d machines, %d pixels wide",
    (machines, wide) => {
      expect(crossedIn(skin, machines, wide)).toEqual([]);
    }
  );
});
