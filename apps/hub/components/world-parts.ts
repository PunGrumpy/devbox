import { useCallback, useState, useSyncExternalStore } from "react";

import { hub } from "@/components/factory-hub";
import { useLook } from "@/components/use-look";
import type { WorldId } from "@/lib/factory-look";
import type { PartState } from "@/lib/part";

type World = Pick<typeof import("@/world/market"), "open">;

const partsOf = () => {
  const { createPart } = hub();

  return {
    hq: createPart<World>(async () => await import("@/world/hq")),
    market: createPart<World>(async () => await import("@/world/market")),
    factory: createPart<World>(async () => await import("@/world/factory")),
    restaurant: createPart<World>(async () => await import("@/world/kitchen")),
    launch: createPart<World>(async () => await import("@/world/launch")),
  };
};

let parts: ReturnType<typeof partsOf> | null = null;

const worldPart = (world: WorldId) => {
  parts ??= partsOf();

  return parts[world];
};

/** The code of a world on its way, here, or not fetched. */
export type WorldCode = PartState<World>;

const NONE: WorldCode = { kind: "coming" };
const none = () => NONE;

const nothing = () => 0;
const follow = () => nothing;

const useWorldCode = (world: WorldId | null) => {
  const part = world === null ? null : worldPart(world);

  return useSyncExternalStore(
    part?.subscribe ?? follow,
    part?.getState ?? none,
    part?.getServerState ?? none
  );
};

/** Why there is no floor: the browser has nothing to draw a world with, or the code of it did not come. */
export type Trouble = "undrawn" | "unloaded";

/**
 * The world of the person's look, with its code and the engine under it. Those are fetched once
 * somebody has that world drawn, so a page with its floor hidden loads nothing of them.
 */
export const useWorldHere = (isShown: boolean) => {
  const { world } = useLook();
  const [undrawn, setUndrawn] = useState<WorldId | null>(null);
  const code = useWorldCode(isShown ? world : null);

  const onFail = useCallback(() => {
    setUndrawn(world);
  }, [world]);

  const onAgain = useCallback(() => {
    setUndrawn(null);
    void worldPart(world).again();
  }, [world]);

  const troubleNow = () => {
    if (isShown && undrawn === world) {
      return "undrawn" as const;
    }

    return code.kind === "failed" ? ("unloaded" as const) : null;
  };

  const trouble = troubleNow();

  return {
    code,
    onAgain,
    onFail,
    trouble,
    hasFloor: isShown && trouble === null,
  };
};
