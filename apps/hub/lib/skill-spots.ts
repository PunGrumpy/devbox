import { isFocusFree } from "@/lib/page-focus";

const nameOf = (stop: HTMLElement) => stop.dataset.stop ?? "";

const stopsOf = (box: HTMLElement | null) => [
  ...(box?.querySelectorAll<HTMLElement>("[data-stop]") ?? []),
];

/**
 * The stops in `box` that may take the focus once `own` is gone, the best first: itself, those after
 * it, and those before it. `kind` is the word they all begin with.
 */
export const stopsNear = (
  box: HTMLElement | null,
  kind: string,
  name: string
) => {
  const own = `${kind} ${name}`;

  const stops = stopsOf(box).flatMap((spot) => {
    const stop = nameOf(spot);

    return stop.startsWith(`${kind} `) ? [stop] : [];
  });

  const at = stops.indexOf(own);

  return at === -1
    ? [own]
    : [...stops.slice(at), ...stops.slice(0, at).toReversed()];
};

/** The first of the stops `near` that a person can reach in `box` now, else `box` itself. */
export const spotIn = (box: HTMLElement | null, near: readonly string[]) => {
  const spots = new Map(
    stopsOf(box).flatMap((spot) =>
      spot.closest("[inert], [hidden]") === null
        ? [[nameOf(spot), spot] as const]
        : []
    )
  );

  const kept = near.find((stop) => spots.has(stop));

  return kept === undefined ? box : (spots.get(kept) ?? box);
};

/**
 * Has the first of `near` take the focus and come into the window, unless the focus is somewhere a
 * person put it, or in a dialog.
 */
export const focusNear = (box: HTMLElement | null, near: readonly string[]) => {
  if (isFocusFree() && document.querySelector("dialog[open]") === null) {
    const spot = spotIn(box, near);

    spot?.focus({ preventScroll: true });

    if (spot !== box) {
      spot?.scrollIntoView({ behavior: "instant", block: "nearest" });
    }
  }
};
