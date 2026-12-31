import type { PerspectiveCamera } from "three";

import { cornersOf } from "@/world/engine/eye";
import { createLabels, labelsIn } from "@/world/engine/labels";
import type { Area, Tag, Weight } from "@/world/engine/labels";
import type { Sight, Target } from "@/world/engine/sight";
import type { Actor, Body, Box, Place, Pose, Vec3 } from "@/world/engine/types";

const HEAD = { h: 36, w: 260 };
const MANY = 9;
const NARROW = 500;
const EDGE = 8;
const LEAST = 6;
const READ = 12;
const WEIGHS = { asks: 80, elsewhere: 0.12, head: 6, sign: 1.1, somebody: 0.5 };

const turnOf = ({ isCalling, isSpare }: Tag) =>
  Number(isSpare) - Number(isCalling);

const groundOf = ({ max: [right, , front], min }: Box) =>
  ({ max: [right, min[1], front], min }) satisfies Box;

/** All that a label may have to keep clear of. */
export interface Around {
  readonly actors: readonly Actor[];
  readonly body: (actor: Actor) => Body;
  readonly homeOf: (key: string) => Pose | null;
  /** The corners of the world. */
  readonly hull: readonly Vec3[];
  readonly places: readonly Place[];
  readonly signs: readonly Box[];
  readonly target: Target | null;
}

/** The names over a world: which are there, and where each stands. */
export const createNames = (holder: HTMLElement, sight: Sight) => {
  const labels = createLabels(holder);
  let heads: readonly HTMLElement[] = [];
  let ring: Element | null = null;
  let tools: readonly Area[] = [];

  const perchesOf = (
    { anchors, id, sign }: Place,
    camera: PerspectiveCamera
  ) => {
    if (sign !== undefined && labels.isSigned(id)) {
      const { at, wide } = sign;
      const [x, y, z] = at;

      return [wide / 2, -wide / 2].map((side) => ({
        ...sight.project([x + side, y, z], camera),
        isFoot: false,
      }));
    }

    return anchors.map(({ at, isFoot = false }) => ({
      ...sight.project(at, camera),
      isFoot,
    }));
  };

  const isRead = ({ sign }: Place, camera: PerspectiveCamera) => {
    if (sign === undefined) {
      return false;
    }

    const { at, high } = sign;
    const [x, y, z] = at;
    const top = sight.project([x, y + high, z], camera);

    return sight.project(at, camera).y - top.y >= READ;
  };

  const weightOf = (
    actor: Actor,
    { body, homeOf, target }: Around,
    camera: PerspectiveCamera
  ) => {
    const { middle, radius, top } = body(actor);
    const { x, y, z } = homeOf(actor.key) ?? actor;
    const at = sight.project([x, y + middle, z], camera);
    const edge = sight.project([x, y + middle + radius, z], camera);
    const size = Math.max(LEAST, at.y - edge.y);
    const { status } = actor.folk;
    const isAsking = status === "blocked" || status === "failed";

    const own = {
      h: size * (isAsking ? 2.7 : 1.8),
      w: size * (isAsking ? 2.1 : 1.6),
      weight: isAsking ? WEIGHS.asks : WEIGHS.somebody,
      x: at.x - size * (isAsking ? 1.05 : 0.8),
      y: at.y - size * (isAsking ? 1.7 : 0.9),
    } satisfies Weight;

    if (target?.kind !== "folk" || target.key !== actor.key) {
      return [own];
    }

    const head = sight.project([x, y + top, z], camera);

    return [
      own,
      {
        ...HEAD,
        weight: WEIGHS.head,
        x: head.x - HEAD.w / 2,
        y: head.y - HEAD.h,
      } satisfies Weight,
    ];
  };

  const ringOf = (
    places: readonly Place[],
    id: string | null,
    camera: PerspectiveCamera
  ) => {
    const box = places.find((place) => place.id === id)?.box;

    return box === undefined
      ? ""
      : sight
          .outlineOf(cornersOf(groundOf(box)), camera)
          .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join(" ");
  };

  return {
    move: (
      {
        actors,
        body,
        outlined,
        places,
      }: Pick<Around, "actors" | "body" | "places"> & {
        readonly outlined: string | null;
      },
      camera: PerspectiveCamera,
      dt: number
    ) => {
      for (const place of places) {
        labels.move(place.id, perchesOf(place, camera), dt);
      }

      ring?.setAttribute("points", ringOf(places, outlined, camera));

      for (const head of heads) {
        const actor = actors.find(({ key }) => key === head.dataset.head);

        head.toggleAttribute("data-off", actor === undefined);

        if (actor !== undefined) {
          const { x, y, z } = actor;
          const at = sight.project([x, y + body(actor).top, z], camera);

          head.style.translate = `${Math.round(at.x)}px ${Math.round(at.y)}px`;
        }
      }
    },
    read: () => {
      labels.read();
      ring = holder.querySelector("polygon");
      heads = [...holder.querySelectorAll<HTMLElement>("[data-head]")];
      tools = [...holder.querySelectorAll<HTMLElement>("[data-tools]")].map(
        (each) => ({
          h: each.offsetHeight,
          w: each.offsetWidth,
          x: each.offsetLeft,
          y: each.offsetTop,
        })
      );
    },
    show: labels.show,
    solve: (around: Around, camera: PerspectiveCamera) => {
      const { actors, hull, places, signs, target } = around;
      const { high, wide } = sight.size();
      const isBusy = target !== null || places.length > MANY || wide < NARROW;

      const areas = places.map(({ box, id }) => ({
        ...sight.areaOf(box, camera),
        place: id,
        weight: WEIGHS.elsewhere,
      }));

      const outlines = places.map(({ box, id }) => ({
        outline: sight.outlineOf(cornersOf(box), camera),
        place: id,
      }));

      for (const place of places) {
        labels.sign(place.id, isRead(place, camera));
      }

      const tags = places.flatMap((place) => {
        const own = labels.sizeOf(place.id);
        const isOff = target?.kind === "place" && own?.isCalling !== true;
        const isSpare = isBusy && (isOff || own?.isSpare === true);

        return own === null
          ? []
          : [
              {
                isSpare,
                across: outlines.flatMap(({ outline, place: other }) =>
                  other === place.id ? [] : [outline]
                ),
                clear: isSpare
                  ? areas.filter((area) => area.place !== place.id)
                  : [],
                h: own.h,
                had: own.had,
                id: place.id,
                isCalling: own.isCalling && target?.kind !== "place",
                isSigned: own.isSigned,
                perches: perchesOf(place, camera),
                w: own.w,
              } satisfies Tag,
            ];
      });

      const weights = [
        ...actors.flatMap((actor) => weightOf(actor, around, camera)),
        ...signs.map((sign) => ({
          ...sight.areaOf(sign, camera),
          weight: WEIGHS.sign,
        })),
        ...tools.map((area) => ({ ...area, weight: WEIGHS.asks })),
      ] satisfies readonly Weight[];

      const side = tools[0]?.x ?? EDGE;

      const near = outlines.find(
        ({ place }) => target?.kind === "place" && target.id === place
      );

      labels.place(
        labelsIn(
          tags.toSorted((one, other) => turnOf(one) - turnOf(other)),
          {
            weights,
            outline:
              wide < NARROW && places.length > MANY
                ? null
                : (near?.outline ?? sight.outlineOf(hull, camera)),
            room: {
              h: high - EDGE * 2,
              w: wide - side * 2,
              x: side,
              y: EDGE,
            },
          }
        )
      );
    },
  };
};

export type Names = ReturnType<typeof createNames>;
