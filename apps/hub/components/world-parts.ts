import { useSyncExternalStore } from "react";

import { hub } from "@/components/factory-hub";
import type { WorldId } from "@/lib/factory-look";
import type { PartState } from "@/lib/part";

type World = Pick<typeof import("@/world/market"), "open">;

const partsOf = () => {
  const { createPart } = hub();

  return {
    boxes: createPart<World>(async () => await import("@/world/boxes")),
    market: createPart<World>(async () => await import("@/world/market")),
    plan: null,
  };
};

let parts: ReturnType<typeof partsOf> | null = null;

/** The code of a world with the engine under it, fetched once somebody has that world drawn. The plan has none. */
export const worldPart = (world: WorldId) => {
  parts ??= partsOf();

  return parts[world];
};

/** The code of a world on its way, here, or not fetched. */
export type WorldCode = PartState<World>;

const NONE: WorldCode = { kind: "coming" };
const none = () => NONE;

const nothing = () => 0;
const follow = () => nothing;

/** The code of `world` as it comes. */
export const useWorldCode = (world: WorldId) => {
  const part = worldPart(world);

  return useSyncExternalStore(
    part?.subscribe ?? follow,
    part?.getState ?? none,
    part?.getServerState ?? none
  );
};
