import { letGo, moved, pressed, pushedTo, STAYS } from "@/lib/drag";
import type { Drag } from "@/lib/drag";

const STILL = "(prefers-reduced-motion: reduce)";

const touchOf = ({ clientX, clientY, pointerId, timeStamp }: PointerEvent) => ({
  at: timeStamp,
  finger: pointerId,
  x: clientX,
  y: clientY,
});

/**
 * Lets a finger push `panel` off the window's right edge until `signal` aborts. The panel follows the
 * finger from where it stands, even on its way in, and slides on by itself from where the finger lets
 * it go. What scrolls inside keeps its scroll. `shut` is called when the finger shuts it.
 */
export const followPush = (
  panel: HTMLElement,
  shut: () => void,
  signal: AbortSignal
) => {
  if (signal.aborted) {
    return;
  }

  const { dataset, style } = panel;
  let drag: Drag | null = null;

  const rest = () => {
    delete dataset.pushed;
    style.translate = "";
  };

  style.removeProperty("--speed-drawer");

  const onEnd = (event: PointerEvent) => {
    const now = drag;

    if (now?.finger !== event.pointerId) {
      return;
    }

    drag = null;

    if (now.is !== "pushing") {
      return;
    }

    const { ms, shuts } =
      event.type === "pointercancel"
        ? STAYS
        : letGo(now, event.timeStamp, panel.offsetWidth);

    style.setProperty("--speed-drawer", `${ms}ms`);
    rest();

    if (shuts) {
      shut();
    }
  };

  panel.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType !== "mouse" && !matchMedia(STILL).matches) {
        drag = pressed(drag, touchOf(event));
      }
    },
    { signal }
  );

  panel.addEventListener(
    "pointermove",
    (event) => {
      const before = drag;

      drag = moved(
        before,
        touchOf(event),
        () => panel.getBoundingClientRect().left
      );

      if (drag?.is !== "pushing" || drag.finger !== event.pointerId) {
        return;
      }

      if (before?.is === "down") {
        panel.setPointerCapture(event.pointerId);
        dataset.pushed = "";
      }

      style.translate = `${pushedTo(drag, event.clientX)}px`;
    },
    { signal }
  );

  panel.addEventListener("pointerup", onEnd, { signal });
  panel.addEventListener("pointercancel", onEnd, { signal });

  panel.addEventListener(
    "transitionend",
    ({ target }) => {
      if (target === panel) {
        style.removeProperty("--speed-drawer");
      }
    },
    { signal }
  );

  signal.addEventListener("abort", rest, { once: true });
};
