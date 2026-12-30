import { useEffect, useEffectEvent, useState } from "react";

const STAYS_MS = 5500;
const ENDS = ["pointerdown", "keydown", "wheel"] as const;
const ALONE = new Set(["Alt", "Control", "Meta", "Shift"]);

const isOnTool = ({ target, type }: Event) =>
  type === "pointerdown" &&
  target instanceof Element &&
  target.closest("[data-tour]") !== null;

const isKeyOfTour = (event: Event, key: string) =>
  event instanceof KeyboardEvent &&
  (ALONE.has(event.key) || event.key.toLowerCase() === key);

interface Tour<Stop> {
  /** Where it goes, in its order. It takes two to have a tour. */
  readonly stops: readonly Stop[];
  /** The stop it starts at, or none to start at the first. */
  readonly from: Stop | undefined;
  /** The key that starts it and ends it. */
  readonly key: string;
  /** What to do where it ends. */
  readonly onEnd: (stop: Stop) => void;
}

/**
 * A ride from stop to stop that goes on until a person presses anything, turns the wheel or uses a key.
 * It ends where it is. It waits while nobody sees the page. Gives where it is, or null while there is no
 * tour, and what starts and ends one, or null where there is nowhere to go.
 */
export const useTour = <Stop extends { readonly id: string }>({
  from,
  key,
  onEnd,
  stops,
}: Tour<Stop>) => {
  const [id, setId] = useState<string | null>(null);
  const canGo = stops.length > 1;
  const at = canGo ? stops.findIndex((stop) => stop.id === id) : -1;
  const stop = stops[at] ?? null;
  const isOn = stop !== null;

  const goOn = useEffectEvent(() => {
    if (!document.hidden) {
      setId(stops[(at + 1) % stops.length]?.id ?? null);
    }
  });

  const end = useEffectEvent(() => {
    setId(null);

    if (stop !== null) {
      onEnd(stop);
    }
  });

  useEffect(() => {
    if (!isOn) {
      return () => null;
    }

    const leaving = new AbortController();
    const turn = setInterval(goOn, STAYS_MS);

    for (const kind of ENDS) {
      window.addEventListener(
        kind,
        (event) => {
          if (isOnTool(event) || isKeyOfTour(event, key)) {
            return;
          }

          if (event instanceof KeyboardEvent && event.key === "Escape") {
            event.stopImmediatePropagation();
          }

          end();
        },
        { capture: true, passive: true, signal: leaving.signal }
      );
    }

    return () => {
      clearInterval(turn);
      leaving.abort();
    };
  }, [isOn, key]);

  const toggle = () => {
    if (stop === null) {
      setId((from ?? stops[0])?.id ?? null);
    } else {
      setId(null);
      onEnd(stop);
    }
  };

  return { stop, toggle: canGo ? toggle : null };
};
