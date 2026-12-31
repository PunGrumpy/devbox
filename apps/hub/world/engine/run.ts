import { Scene as Root } from "three";

import type { Choices, FactoryLook } from "@/lib/factory-look";
import { createCast } from "@/world/engine/cast";
import type { Change } from "@/world/engine/cast";
import { createEye } from "@/world/engine/eye";
import type { Room } from "@/world/engine/eye";
import { smooth } from "@/world/engine/motion";
import { createNames } from "@/world/engine/names";
import { createSight, isSameTarget } from "@/world/engine/sight";
import type { Target } from "@/world/engine/sight";
import type {
  Box,
  Layout,
  Now,
  Pose,
  Scene,
  Skin,
  Stage,
} from "@/world/engine/types";

/**
 * How a world is lit and how much it moves. A person who wants less motion has it `isStill`, and so has
 * one who paused it, but for them the camera still `glides` to what they press.
 */
export interface Lit {
  readonly glides?: boolean;
  readonly isNight: boolean;
  readonly isStill: boolean;
  readonly pace: FactoryLook["pace"];
}

const PACES = { calm: 0.5, lively: 1 } satisfies Record<
  FactoryLook["pace"],
  number
>;

const FADES = 0.7;
const OTHER = 0.35;
const ARRIVED = 0.03;
const MARGIN = { bottom: 18, left: 12, right: 22, top: 20 };
const ROOMY = 700;
const AROUND = { back: 1.5, front: 1.8, side: 2.3, tall: 3 };

type Changing = { -readonly [Part in keyof Now]: Now[Part] };

const boxRound = ({ x, z }: Pick<Pose, "x" | "z">) =>
  ({
    max: [x + AROUND.side, AROUND.tall, z + AROUND.front],
    min: [x - AROUND.side, 0, z - AROUND.back],
  }) satisfies Box;

const coveredIn = (holder: HTMLElement) => {
  const { scrollPaddingBottom, scrollPaddingRight } = getComputedStyle(holder);

  return {
    bottom: Number(scrollPaddingBottom.replace("px", "")) || 0,
    right: Number(scrollPaddingRight.replace("px", "")) || 0,
  };
};

/**
 * A world as it runs, but for the graphics card: it lays the scene out, has people walk, moves the
 * camera and the names, and says what is under a pointer.
 *
 * What the page lays over the foot and the right edge of `holder` it says as the `scroll-padding` of it,
 * and a place seen from near keeps clear of that.
 *
 * `holder` has `data-whole` while the whole of the world is seen, which is not before the camera is back
 * from what it went to, and `data-cut` where the camera was there at once.
 *
 * `step` goes on by so many seconds and says whether anything moves that an eye follows. `draw` puts
 * the shapes and the names where they are by then. `rename` is for names that may be another size.
 */
export const createRun = <Own extends Layout>(
  skin: Skin<Own>,
  holder: HTMLElement,
  first: { readonly choices: Choices; readonly lit: Lit },
  onOver: (target: Target | null) => void
) => {
  const root = new Root();
  const cast = createCast(skin.ride);
  const eye = createEye(skin.lens);
  const sight = createSight();
  const names = createNames(holder, sight);

  const now: Changing = {
    actors: [],
    gone: [],
    idle: 0,
    lying: [],
    out: eye.out,
    rideFrom: Number.NEGATIVE_INFINITY,
    settled: 1,
    time: 0,
    yaw: 0,
  };

  let { lit } = first;
  let isCut = false;
  let isDragged = false;
  let isNamed = false;
  let laid: { layout: Own; ratio: number; scene: Scene } | null = null;
  let marked: ReadonlySet<string> = new Set();
  let night = Number(lit.isNight);
  let outlined: string | null = null;
  let over: Target | null = null;
  let pointer: { readonly x: number; readonly y: number } | null = null;
  let stage: Stage<Own> | null = null;
  let target: Target | null = null;

  const marginOf = () => {
    const { bottom, left, right, top } = MARGIN;
    const { high, wide } = sight.size();
    const more = Math.min(wide, high) < ROOMY ? 1 : 2;

    return {
      bottom: bottom * more,
      left: left * more,
      right: right * more,
      top: top * more,
    };
  };

  const nearMarginOf = () => {
    const margin = marginOf();
    const { bottom, right } = coveredIn(holder);

    return {
      ...margin,
      bottom: Math.max(margin.bottom, bottom),
      right: Math.max(margin.right, right),
    } satisfies Room;
  };

  const ratioOf = () => {
    const { high, wide } = sight.size();
    const { bottom, left, right, top } = marginOf();

    return Math.max(1, wide - left - right) / Math.max(1, high - top - bottom);
  };

  const boxOf = (own: Target) => {
    if (own.kind === "place") {
      const { places = [], sights = [] } = laid?.layout ?? {};

      return (
        [...places, ...sights].find(({ id }) => id === own.id)?.box ?? null
      );
    }

    const actor = cast.actors().find((each) => each.key === own.key);

    return actor === undefined ? null : boxRound(actor);
  };

  const want = () => {
    cast.want(
      target?.kind === "folk" ? new Set([...marked, target.key]) : marked,
      lit.isStill
    );
  };

  const unname = () => {
    isNamed = false;
    names.show(false);
  };

  const cutsAll = () => lit.isStill && lit.glides !== true;

  const cut = () => {
    eye.cut();
    isCut = true;
  };

  const aim = () => {
    eye.look(target === null ? null : boxOf(target));

    if (cutsAll()) {
      eye.cut();
    }
  };

  const show = (scene: Scene, change: Change) => {
    if (stage === null) {
      return;
    }

    const ratio = ratioOf();
    const had = laid;

    const isOther =
      had !== null && Math.abs(Math.log(ratio / had.ratio)) > OTHER;

    const before = isOther ? null : (had?.layout ?? null);
    const layout = skin.plan(scene, ratio, before);

    const kept = before === layout ? had?.ratio : ratio;

    laid = { layout, scene, ratio: kept ?? ratio };
    stage.set(scene, layout);
    cast.show(scene, layout, had === null || lit.isStill ? "cut" : change);
    names.read();
    isNamed = false;

    if (layout !== had?.layout) {
      unname();
      eye.frame(layout.hull);
      aim();
    }

    if (had === null) {
      eye.cut();
    }
  };

  const point = () => {
    const next =
      pointer === null || isDragged || laid === null
        ? null
        : sight.under(pointer, eye.camera, {
            actors: cast.actors(),
            body: skin.body,
            places: laid.layout.places,
          });

    if (!isSameTarget(next, over)) {
      over = next;
      onOver(next);
    }

    for (const actor of cast.actors()) {
      actor.isPointed =
        marked.has(actor.key) ||
        (over?.kind === "folk" && over.key === actor.key);
    }
  };

  const name = ({
    layout: { hull, places, signs },
  }: {
    readonly layout: Own;
  }) => {
    names.solve(
      {
        actors: cast.actors(),
        body: skin.body,
        homeOf: cast.homeOf,
        hull,
        places,
        signs,
        target,
      },
      eye.ahead()
    );
    names.show(true);
    isNamed = true;
  };

  return {
    cut,
    root,
    show,
    camera: eye.camera,
    drag: (dx: number, dy: number) => {
      isDragged = true;
      eye.hold(true);
      eye.turn(dx, dy);
    },
    draw: (dt: number) => {
      if (stage === null || laid === null) {
        return;
      }

      now.actors = cast.actors();
      now.gone = cast.gone();
      now.lying = cast.lying();
      now.rideFrom = cast.rideFrom();
      now.settled = cast.settled();
      now.time = cast.time();
      now.yaw = eye.yaw();
      stage.light(smooth(0, 1, night));
      point();
      stage.draw(now);
      holder.toggleAttribute("data-cut", isCut || cutsAll());
      holder.toggleAttribute(
        "data-whole",
        target === null && eye.left() < ARRIVED
      );

      if (!isNamed && now.settled === 1 && eye.left() < ARRIVED) {
        name(laid);
      }

      names.move(
        {
          outlined,
          actors: now.actors,
          body: skin.body,
          places: laid.layout.places,
        },
        eye.camera,
        lit.isStill || isCut ? 1 : dt
      );
      isCut = false;
    },
    dress: (choices: Choices) => {
      stage?.dress(choices);
    },
    close: () => {
      stage?.dispose();
      root.clear();
    },
    letGo: () => {
      isDragged = false;
      eye.hold(false);
    },
    light: (next: Lit) => {
      const isStopped = next.isStill && !lit.isStill;

      lit = next;

      if (next.isStill) {
        night = Number(next.isNight);

        if (isStopped && laid !== null) {
          show(laid.scene, "cut");
        }

        if (cutsAll()) {
          eye.cut();
        }
      }
    },
    look: (next: Target | null) => {
      if (!isSameTarget(next, target)) {
        target = next;
        want();
        unname();
        aim();
      }
    },
    mark: (keys: ReadonlySet<string>) => {
      marked = keys;
      want();
    },
    open: (scene: Scene, choices: Choices) => {
      stage = skin.open(choices, scene.folks.length);
      root.add(stage.root);
      show(scene, "cut");
    },
    outline: (id: string | null) => {
      outlined = id;
    },
    over: (at: { readonly x: number; readonly y: number } | null) => {
      pointer = at;
    },
    rename: () => {
      names.read();
      isNamed = false;
    },
    resize: (wide: number, high: number) => {
      sight.resize(wide, high);
      eye.resize(wide, high, marginOf(), nearMarginOf());
      isNamed = false;

      if (laid !== null) {
        show(laid.scene, { walks: new Set() });
        eye.cut();
      }
    },
    simplify: () => stage?.simplify(),
    step: (dt: number) => {
      const isMoving = eye.step(dt);
      const goal = Number(lit.isNight);
      const isFading = night !== goal;

      if (lit.isStill) {
        return isMoving || isDragged;
      }

      cast.step(dt);
      now.idle += dt * PACES[lit.pace];

      if (isFading) {
        const by = Math.sign(goal - night) * (dt / FADES);

        night = Math.abs(goal - night) <= Math.abs(by) ? goal : night + by;
      }

      if (target?.kind === "folk" && cast.isBusy()) {
        eye.look(boxOf(target));
      }

      return isMoving || isDragged || isFading || cast.isBusy();
    },
    under: (x: number, y: number) =>
      laid === null
        ? null
        : sight.under({ x, y }, eye.camera, {
            actors: cast.actors(),
            body: skin.body,
            places: laid.layout.places,
          }),
  };
};

export type Run = ReturnType<typeof createRun>;
