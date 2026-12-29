/** What a pointer does over the canvas, in pixels from its corner. */
export interface PointerTold {
  /** Moves while it is held down. The first call has moved far enough to be no click. */
  readonly onDrag: (dx: number, dy: number) => void;
  readonly onLetGo: () => void;
  /** Null once it left. A finger that only passes over is not told. */
  readonly onOver: (
    at: { readonly x: number; readonly y: number } | null
  ) => void;
  readonly onPick: (x: number, y: number) => void;
}

const FAR = 5;

interface Held {
  hasMoved: boolean;
  readonly id: number;
  x: number;
  y: number;
}

/** Tells what a pointer does over `canvas` until `signal` ends it. */
export const listen = (
  canvas: HTMLCanvasElement,
  { onDrag, onLetGo, onOver, onPick }: PointerTold,
  signal: AbortSignal
) => {
  let held: Held | null = null;

  const at = ({ clientX, clientY }: PointerEvent) => {
    const { left, top } = canvas.getBoundingClientRect();

    return { x: clientX - left, y: clientY - top };
  };

  const end = (event: PointerEvent, isPick: boolean) => {
    if (held === null || held.id !== event.pointerId) {
      return;
    }

    const { hasMoved, x, y } = held;

    held = null;

    if (hasMoved) {
      onLetGo();
    } else if (isPick) {
      onPick(x, y);
    }
  };

  canvas.addEventListener(
    "pointermove",
    (event) => {
      const here = at(event);

      if (event.pointerType !== "touch") {
        onOver(here);
      }

      if (held === null || held.id !== event.pointerId) {
        return;
      }

      const dx = here.x - held.x;
      const dy = here.y - held.y;

      if (!held.hasMoved && Math.hypot(dx, dy) < FAR) {
        return;
      }

      if (!held.hasMoved) {
        held.hasMoved = true;
        canvas.setPointerCapture(event.pointerId);
      }

      held.x = here.x;
      held.y = here.y;
      onDrag(dx, dy);
    },
    { signal }
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      onOver(null);
    },
    { signal }
  );
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button === 0) {
        held = { hasMoved: false, id: event.pointerId, ...at(event) };
      }
    },
    { signal }
  );
  canvas.addEventListener(
    "pointerup",
    (event) => {
      end(event, true);
    },
    { signal }
  );
  canvas.addEventListener(
    "pointercancel",
    (event) => {
      end(event, false);
    },
    {
      signal,
    }
  );
};
