import { afterEach, describe, expect, test } from "bun:test";

import { Vector3 } from "three";
import type { PerspectiveCamera } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { cornersOf } from "@/world/engine/eye";
import { createRun } from "@/world/engine/run";
import type { Place, Scene } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT = { isNight: true, isStill: true, pace: "lively" } as const;
const TOOLS = 80;
const FADE = 160;
const ROUNDED = 1;

const VIEWS = [
  { fade: FADE, high: 794, wide: 780 },
  { fade: 0, high: 612, wide: 834 },
  { fade: 0, high: 468, wide: 390 },
  { fade: 0, high: 384, wide: 320 },
] as const;

const FLEETS = [1, 2, 4, 12];

const PHONES = [320, 390];

const QUIET = [
  [1, 8],
  [2, 16],
  [2, 36],
  [3, 18],
] as const;

const FULL = [
  [4, 40],
  [6, 36],
] as const;

const MOST = 2;
const LABEL = { high: 28, wide: 116 };
const APART = 4;

type View = (typeof VIEWS)[number];

type Skin = (typeof SKINS)[number][1];

afterEach(() => {
  document.body.replaceChildren();
});

const nobody = () => {
  throw new Error("nobody points at the world");
};

const openIn = (own: Skin, { fade, high, wide }: View) => {
  let places: readonly Place[] = [];

  const skin = {
    ...own,
    plan: (...asked) => {
      const layout = own.plan(...asked);

      ({ places } = layout);

      return layout;
    },
  } satisfies Skin;

  const holder = document.createElement("div");

  holder.style.scrollPaddingBottom = `${TOOLS}px`;
  holder.style.scrollPaddingRight = `${fade}px`;
  document.body.append(holder);

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(wide, high);

  return { holder, run, places: () => places };
};

const isUnder = (
  { box }: Place,
  camera: PerspectiveCamera,
  { fade, high, wide }: View
) =>
  cornersOf(box).some((corner) => {
    const { x, y } = new Vector3(...corner).project(camera);

    return (
      ((x + 1) / 2) * wide > wide - fade + ROUNDED ||
      ((1 - y) / 2) * high > high - TOOLS + ROUNDED
    );
  });

const coveredIn = (skin: Skin, scene: Scene, view: View) => {
  const { places, run } = openIn(skin, view);

  run.open(scene, OWN_CHOICES);

  const covered = places().filter((place) => {
    run.look({ id: place.id, kind: "place" });
    run.step(10);

    return isUnder(place, run.camera, view);
  });

  run.close();

  return covered.map(({ id }) => `${id} at ${view.wide}`);
};

const labelsFor = ({ folks, rooms }: Scene) => {
  const calls = new Set(
    folks
      .filter(({ status }) => status === "blocked" || status === "failed")
      .map(({ machine }) => `machine:${machine}`)
  );

  return [
    ...rooms.map(({ name }) => `machine:${name}`),
    "pull-request",
    "merged",
  ].map((id) => {
    const label = document.createElement("a");

    label.dataset.place = id;
    label.toggleAttribute("data-calls", calls.has(id));
    Object.defineProperties(label, {
      offsetHeight: { value: LABEL.high },
      offsetWidth: { value: LABEL.wide },
    });

    return label;
  });
};

const stepsOver = (size: number) =>
  Array.from({ length: size / APART }, (_, at) => (at + 0.5) * APART);

const hiddenIn = (skin: Skin, scene: Scene, wide: number) => {
  const holder = document.createElement("div");

  holder.append(...labelsFor(scene));
  document.body.append(holder);

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(wide, wide * 1.2);
  run.open(scene, OWN_CHOICES);
  run.draw(0);

  const hidden = [
    ...holder.querySelectorAll<HTMLElement>("a:not([data-off])"),
  ].flatMap(({ dataset, style }) => {
    const [x = 0, y = 0] = style.translate.split(" ").map(Number.parseFloat);

    const under = stepsOver(LABEL.wide).flatMap((across) =>
      stepsOver(LABEL.high).flatMap((down) => {
        const target = run.under(x + across, y + down);

        return target?.kind === "folk" ? [target.key] : [];
      })
    );

    return [...new Set(under)].map((key) => `${key} by ${dataset.place}`);
  });

  run.close();

  return hidden;
};

describe.each(SKINS)("on a phone in %s", (_, skin) => {
  test.each(QUIET)(
    "no name lies over anybody of %i machines with %i agents",
    (machines, agents) => {
      const scene = sceneOf(factsOf(crowdOn(machines, agents)));

      expect(PHONES.flatMap((wide) => hiddenIn(skin, scene, wide))).toEqual([]);
    }
  );

  test.each(FULL)(
    "the names lie over two at most of %i machines with %i agents",
    (machines, agents) => {
      const scene = sceneOf(factsOf(crowdOn(machines, agents)));

      for (const wide of PHONES) {
        expect(hiddenIn(skin, scene, wide).length).toBeLessThanOrEqual(MOST);
      }
    }
  );
});

describe.each(SKINS)("from near in %s", (_, skin) => {
  test.each(FLEETS)(
    "no fade and no tool lies over a place of a floor with %i machines",
    (count) => {
      const scene = sceneOf(factsOf(crowdOn(count, count * 12)));

      expect(VIEWS.flatMap((view) => coveredIn(skin, scene, view))).toEqual([]);
    }
  );
});

describe.each(SKINS)("the whole of a floor in %s", (_, skin) => {
  const openWith = () => {
    const { holder, places, run } = openIn(skin, VIEWS[0]);

    run.light({ ...LIT, isStill: false });
    run.open(sceneOf(factsOf(crowdOn(2, 16))), OWN_CHOICES);
    run.draw(0);

    const [place] = places();

    return {
      run,
      isCut: () => holder.dataset.cut !== undefined,
      isWhole: () => holder.dataset.whole !== undefined,
      target: { id: place?.id ?? "", kind: "place" } as const,
    };
  };

  const goOn = ({ run }: ReturnType<typeof openWith>, steps: number) => {
    for (const _step of Array.from({ length: steps })) {
      run.step(1 / 30);
      run.draw(1 / 30);
    }
  };

  test("is said as long as it is seen, and not on the way there", () => {
    const opened = openWith();
    const { isWhole, run, target } = opened;

    expect(isWhole()).toBe(true);

    run.look(target);
    goOn(opened, 1);
    expect(isWhole()).toBe(false);

    goOn(opened, 120);
    run.look(null);
    goOn(opened, 1);
    expect(isWhole()).toBe(false);

    goOn(opened, 120);
    expect(isWhole()).toBe(true);

    run.close();
  });

  test("is there at once where the camera is", () => {
    const opened = openWith();
    const { isCut, isWhole, run, target } = opened;

    run.look(target);
    goOn(opened, 120);
    expect(isCut()).toBe(false);

    run.look(null);
    run.cut();
    run.draw(0);
    expect([isCut(), isWhole()]).toEqual([true, true]);

    run.close();
  });
});
