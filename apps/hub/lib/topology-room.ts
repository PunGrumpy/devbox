import type { Room } from "@/lib/topology-plan";
import { EDGE, FOOT } from "@/lib/topology-view";
import type { Size } from "@/lib/topology-view";

/** Where the panel of what is picked stands: beside the map, at its foot, or over a phone's page. */
export type Place = "narrow" | "phone" | "wide";

const PHONE_BELOW = 640;
const NARROW_BELOW = 1000;
const ROOT_PX = 16;

const STEP = 8;

/** A length of the map in rem, so that it grows with the letters. */
export const remOf = (px: number) => `${px / ROOT_PX}rem`;

/** The number of px in a size that the browser worked out, or 0 where it is a word like "auto". */
export const pxOf = (size: string) => Number(size.replace("px", "")) || 0;

/** Where the panel stands on a map this wide at the usual letter size. One with no size yet is wide. */
export const placeFor = (width: number) => {
  if (width === 0 || width >= NARROW_BELOW) {
    return "wide" satisfies Place;
  }

  return width < PHONE_BELOW
    ? ("phone" satisfies Place)
    : ("narrow" satisfies Place);
};

const USUAL = { height: 772, width: 1144 } satisfies Size;

/**
 * The room that the map has in a stage of this size, in px at the usual letter size. A phone's map
 * is as tall as it wants to be, in the page.
 */
export const roomFor = (stage: Size = USUAL) => {
  const { height, width } = stage.width === 0 ? USUAL : stage;

  return (
    placeFor(width) === "phone"
      ? { form: "phone", height: 0, width: Math.floor(width) }
      : {
          form: "stage",
          height: Math.round(height) - EDGE - FOOT,
          width: Math.floor((width - 2 * EDGE) / STEP) * STEP,
        }
  ) satisfies Room;
};
