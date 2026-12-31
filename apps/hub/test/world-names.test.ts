import { afterEach, describe, expect, test } from "bun:test";

import { OWN_CHOICES } from "@/lib/factory-look";
import { mixed } from "@/world/engine/motion";
import { createRun } from "@/world/engine/run";
import type { Scene } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { placesOf } from "./support/runs";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT = { isNight: true, isStill: true, pace: "lively" } as const;
const LETTER = 6;
const WIDE = 190;
const ALONG = Array.from({ length: 24 }, (_, at) => (at + 1) / 25);

const OF_SIGN = [0, 0.79, 0.1] as const;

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

const callsOf = ({ folks }: Scene) =>
  new Set(
    folks
      .filter(({ status }) => status === "blocked" || status === "failed")
      .map(({ machine }) => `machine:${machine}`)
  );

const namesOver = (
  skin: (typeof SKINS)[number][1],
  machines: number,
  [wide, high]: readonly [number, number]
) => {
  const scene = sceneOf(factsOf(crowdOn(machines, machines * 6)));

  const holder = holderFor(
    [
      ...scene.rooms.map(({ name }) => `machine:${name}`),
      "pull-request",
      "merged",
    ],
    { calls: callsOf(scene), least: 92 }
  );

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(wide, high);
  run.open(scene, OWN_CHOICES);
  run.draw(0);

  const signs = placesOf(run, "asks", OF_SIGN).map((at) => {
    const { x, y } = at.project(run.camera);

    return { x: ((x + 1) / 2) * wide, y: ((1 - y) / 2) * high };
  });

  const labels = [
    ...holder.querySelectorAll<HTMLElement>("a:not([data-off])"),
  ].map(({ dataset, offsetHeight: h, offsetWidth: w, style }) => {
    const [x = 0, y = 0] = style.translate.split(" ").map(Number.parseFloat);

    return {
      id: dataset.place,
      isOut: x < 0 || y < 0 || x + w > wide || y + h > high,
      isOver: signs.some(
        (sign) => sign.x > x && sign.x < x + w && sign.y > y && sign.y < y + h
      ),
    };
  });

  run.close();

  return {
    out: labels.flatMap(({ id, isOut }) => (isOut ? [id] : [])),
    over: labels.flatMap(({ id, isOver }) => (isOver ? [id] : [])),
    signs: signs.length,
  };
};

const labelledIn = (
  skin: (typeof SKINS)[number][1],
  machines: number,
  wide: number
) => {
  const scene = sceneOf(factsOf(crowdOn(machines, machines * 5)));
  const calls = callsOf(scene);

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

describe.each(SKINS)("the names of 20 machines in %s", (_, skin) => {
  test.each([
    [342, 530],
    [358, 555],
    [540, 620],
  ])("find a place beside those who wait in %d by %d", (wide, high) => {
    const { out, over, signs } = namesOver(skin, 20, [wide, high]);

    expect(signs).toBe(13);
    expect(over.length).toBeLessThanOrEqual(1);
    expect(out).toEqual([]);
  });
});

describe.each(SKINS)("the line of a station in %s", (_, skin) => {
  test.each(VIEWS)(
    "crosses none of %d machines, %d pixels wide",
    (machines, wide) => {
      expect(crossedIn(skin, machines, wide)).toEqual([]);
    }
  );
});

describe.each(SKINS)("the name of a machine in %s", (_, skin) => {
  const signedAt = (wide: number) => {
    const scene = sceneOf(factsOf(crowdOn(2, 12)));
    const ids = [...scene.rooms.map(({ name }) => `machine:${name}`), "merged"];
    const holder = holderFor(ids);

    const run = createRun(
      skin,
      holder,
      { choices: OWN_CHOICES, lit: LIT },
      nobody
    );

    run.resize(wide, wide * 0.7);
    run.open(scene, OWN_CHOICES);
    run.draw(0);
    run.close();

    const marked = (mark: string, of: string) =>
      ids.filter(
        (id) =>
          holder.querySelector(
            `[data-${of}="${CSS.escape(id)}"][data-${mark}]`
          ) !== null
      );

    return { bare: marked("off", "line"), signed: marked("signed", "place") };
  };

  test("is left to its sign where that can be read, with no line to it", () => {
    const machines = ["machine:edge-1", "machine:edge-2"];

    expect(signedAt(1400)).toEqual({ bare: machines, signed: machines });
  });

  test("is on its label where its sign is too small, as on a phone", () => {
    expect(signedAt(342).signed).toEqual([]);
  });
});
