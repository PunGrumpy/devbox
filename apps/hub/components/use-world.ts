import { useEffect, useEffectEvent, useRef } from "react";
import type { RefObject } from "react";

import { hub } from "@/components/factory-hub";
import type { Choices } from "@/lib/factory-look";
import type { Change } from "@/world/engine/cast";
import type { OpenWorld, Start, Told } from "@/world/engine/open";
import type { Lit } from "@/world/engine/run";
import type { Target } from "@/world/engine/sight";
import type { Scene } from "@/world/engine/types";
import { isLongAfter, walksOf } from "@/world/scene";
import type { Facts } from "@/world/scene";

/** What opens a world in an element of the page. */
export type OpenIn = (
  holder: HTMLElement,
  start: Start,
  told: Told
) => OpenWorld;

interface Shown {
  readonly choices: Choices;
  /** Whether the camera goes from place to place by itself, also where a key started that. */
  readonly isTouring: boolean;
  readonly lit: Lit;
  readonly marked: ReadonlySet<string>;
  /** The id of the place that has a line round it, or null. */
  readonly outlined: string | null;
  readonly pieces: Facts["pieces"];
  /** When the report it shows was made. */
  readonly readAt: string;
  readonly scene: Scene;
  readonly target: Target | null;
}

type Last = Pick<Shown, "pieces" | "readAt" | "scene">;

/**
 * Keeps a world open in `holder` as long as the page shows it, and tells it what changed.
 *
 * Somebody walks where their work moves on, and nobody does on the first picture, on a report that comes
 * long after the one before it, or in a tab that was in the back.
 */
export const useWorld = (
  holder: RefObject<HTMLElement | null>,
  open: OpenIn,
  shown: Shown,
  told: Told
) => {
  const {
    choices,
    isTouring,
    lit,
    marked,
    outlined,
    pieces,
    readAt,
    scene,
    target,
  } = shown;

  const world = useRef<OpenWorld | null>(null);
  const last = useRef<Last | null>(null);

  const begin = useEffectEvent((element: HTMLElement, openIn: OpenIn) => {
    try {
      const opened = openIn(element, { choices, lit, scene }, told);

      opened.look(target);
      opened.mark(marked);
      last.current = { pieces, readAt, scene };

      return opened;
    } catch {
      told.onFail();

      return null;
    }
  });

  useEffect(() => {
    world.current =
      holder.current === null ? null : begin(holder.current, open);

    return () => {
      world.current?.close();
      world.current = null;
    };
  }, [holder, open]);

  useEffect(() => {
    world.current?.light(lit);
  }, [lit]);

  useEffect(() => {
    void world.current?.dress(choices);
  }, [choices]);

  const look = useEffectEvent((next: Target | null) => {
    world.current?.look(next);

    if (hub().isByKey() && !isTouring) {
      world.current?.cut();
    }
  });

  useEffect(() => {
    look(target);
  }, [target]);

  useEffect(() => {
    world.current?.mark(marked);
  }, [marked]);

  useEffect(() => {
    world.current?.outline(outlined);
  }, [outlined]);

  useEffect(() => {
    const was = last.current;

    last.current = { pieces, readAt, scene };

    if (was?.scene === scene || world.current === null) {
      return;
    }

    const change =
      was === null || isLongAfter(was.readAt, readAt)
        ? ("cut" satisfies Change)
        : ({ walks: walksOf(was.pieces, pieces) } satisfies Change);

    void world.current.show(scene, change);
  }, [pieces, readAt, scene]);

  useEffect(() => {
    const forget = () => {
      last.current = null;
    };

    document.addEventListener("visibilitychange", forget);

    return () => {
      document.removeEventListener("visibilitychange", forget);
    };
  }, []);
};
