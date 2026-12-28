import {
  fittedOn,
  keptOn,
  LEAST_ZOOM,
  middleOf,
  READABLE_ZOOM,
  showing,
  wheeled,
  ZOOM_STEP,
  zoomedAt,
} from "@/lib/topology-view";
import type { Cover, Stage, View } from "@/lib/topology-view";

const DRAG_PX = 4;
const GRID = 20;
const LINE_PX = 16;
const PINCH = 200;
const STILL_MS = 200;
const PERCENT = 100;

/** Marks what lies on the stage and is not of the map: a press or a wheel on it is its own. */
export const APART = "data-apart";

/** Is on the stage while the map moves, when what passes under a mouse that rests is not hovered. */
export const MOVING = "data-moving";

interface Parts {
  /** The dots behind the map, which move with it. */
  readonly grid: HTMLElement;
  readonly map: HTMLElement;
  /** Told when a person presses the stage where nothing is. */
  readonly onLetGo: () => void;
  /** Told how large the map is, in whole percent, whenever that changes. */
  readonly onZoom: (percent: number) => void;
  readonly room: HTMLElement;
}

const isApart = ({ target }: Event) =>
  target instanceof Element && target.closest(`[${APART}]`) !== null;

const isOnNothing = ({ target }: Event) =>
  target instanceof Element && target.closest("a, button") === null;

const lengthOf = ({ deltaMode }: WheelEvent, delta: number) =>
  deltaMode === WheelEvent.DOM_DELTA_LINE ? delta * LINE_PX : delta;

const stay = (event: Event) => {
  event.preventDefault();
};

/**
 * Lays the map on its stage and moves it: a drag, a wheel, a pinch, and what the buttons ask for.
 * It measures once for each layout and then writes only the one transform, so a drag costs no
 * layout however much is on the map. React draws nothing for it.
 */
export const createStage = ({ grid, map, onLetGo, onZoom, room }: Parts) => {
  let cover: Cover = { bottom: 0, right: 0 };
  let view: View = { x: 0, y: 0, zoom: 1 };
  let isFitted = true;
  let least: number = READABLE_ZOOM;
  let still = 0;

  const measured = () =>
    ({
      map: { height: map.offsetHeight, width: map.offsetWidth },
      room: { height: room.clientHeight, width: room.clientWidth },
      cover,
    }) satisfies Stage;

  let stage: Stage = measured();

  const place = (next: View, isGlide = false) => {
    const { x, y, zoom } = next;

    if (Math.round(zoom * PERCENT) !== Math.round(view.zoom * PERCENT)) {
      onZoom(Math.round(zoom * PERCENT));
    }

    view = next;
    map.toggleAttribute("data-glide", isGlide);
    grid.toggleAttribute("data-glide", isGlide);
    room.toggleAttribute(
      "data-tall",
      stage.map.height * zoom > stage.room.height
    );
    map.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    grid.style.transform = `translate(${x % GRID}px, ${y % GRID}px)`;
  };

  const move = (next: View, isGlide = false) => {
    isFitted = false;
    place(keptOn(next, stage), isGlide);
  };

  const fit = (isGlide = false) => {
    isFitted = true;
    place(fittedOn(stage, least), isGlide);
  };

  const moving = () => {
    room.toggleAttribute(MOVING, true);
    window.clearTimeout(still);
    still = window.setTimeout(() => {
      room.toggleAttribute(MOVING, false);
    }, STILL_MS);
  };

  const pointOf = ({ clientX, clientY }: MouseEvent) => {
    const { left, top } = room.getBoundingClientRect();

    return { x: clientX - left, y: clientY - top };
  };

  const onWheel = (event: WheelEvent) => {
    if (isApart(event)) {
      return;
    }

    const by = {
      x: lengthOf(event, event.deltaX),
      y: lengthOf(event, event.deltaY),
    };

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      moving();
      move(zoomedAt(view, Math.exp(-by.y / PINCH), pointOf(event)));

      return;
    }

    const next = wheeled(view, by, stage);

    if (next !== null) {
      event.preventDefault();
      moving();
      isFitted = false;
      place(next);
    }
  };

  let held: { from: View; id: number; x: number; y: number } | null = null;
  let isDragged = false;

  const shownNow = () => {
    const { a, e, f } = new DOMMatrixReadOnly(getComputedStyle(map).transform);

    return { x: e, y: f, zoom: a } satisfies View;
  };

  const onDown = (event: PointerEvent) => {
    isDragged = false;

    if (event.button === 0 && event.isPrimary && !isApart(event)) {
      held = {
        from: view,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
    }
  };

  const onMove = (event: PointerEvent) => {
    if (held === null || held.id !== event.pointerId) {
      return;
    }

    const [x, y] = [event.clientX - held.x, event.clientY - held.y];

    if (!isDragged) {
      if (Math.hypot(x, y) < DRAG_PX) {
        return;
      }

      isDragged = true;
      held.from = Object.hasOwn(map.dataset, "glide") ? shownNow() : view;
      room.setPointerCapture(event.pointerId);
      room.toggleAttribute("data-dragged", true);
    }

    moving();
    move({ x: held.from.x + x, y: held.from.y + y, zoom: held.from.zoom });
  };

  const onUp = () => {
    held = null;
    room.toggleAttribute("data-dragged", false);
  };

  const onClick = (event: MouseEvent) => {
    if (isDragged) {
      isDragged = false;
      event.preventDefault();
      event.stopPropagation();
    } else if (!isApart(event) && isOnNothing(event)) {
      onLetGo();
    }
  };

  const boxOf = (element: HTMLElement) => {
    const [own, whole] = [element, map].map((each) =>
      each.getBoundingClientRect()
    );

    const size = (whole?.width ?? 0) / (stage.map.width || 1) || 1;
    const scale = view.zoom / size;

    return {
      height: (own?.height ?? 0) * scale,
      width: (own?.width ?? 0) * scale,
      x: view.x + ((own?.left ?? 0) - (whole?.left ?? 0)) * scale,
      y: view.y + ((own?.top ?? 0) - (whole?.top ?? 0)) * scale,
    };
  };

  const show = (element: HTMLElement, isGlide = false) => {
    const next = showing(view, boxOf(element), stage);

    if (next.x !== view.x || next.y !== view.y) {
      place(next, isGlide);
    }
  };

  const onFocus = ({ target }: FocusEvent) => {
    if (
      target instanceof HTMLElement &&
      map.contains(target) &&
      target.matches(":focus-visible")
    ) {
      show(target);
    }
  };

  const watch = new ResizeObserver(() => {
    const next = measured();

    const isSame =
      next.room.height === stage.room.height &&
      next.room.width === stage.room.width;

    stage = next;

    if (!isSame) {
      place(isFitted ? fittedOn(stage, least) : keptOn(view, stage));
    }
  });

  const heard = new AbortController();

  const listen = <Name extends keyof HTMLElementEventMap>(
    name: Name,
    listener: (event: HTMLElementEventMap[Name]) => void,
    options: AddEventListenerOptions = {}
  ) => {
    room.addEventListener(name, listener, {
      ...options,
      signal: heard.signal,
    });
  };

  // WARNING: a passive listener could not keep the page from scrolling or zooming with the map.
  listen("wheel", onWheel, { passive: false });
  listen("pointerdown", onDown);
  listen("pointermove", onMove);
  listen("pointerup", onUp);
  listen("pointercancel", onUp);
  listen("click", onClick, { capture: true });
  listen("dragstart", stay);
  listen("focusin", onFocus);
  watch.observe(room);
  watch.observe(map);
  fit();

  const coverWith = (next: Cover, isGlide: boolean) => {
    if (next.bottom === cover.bottom && next.right === cover.right) {
      return;
    }

    cover = next;
    stage = measured();

    if (isFitted) {
      fit(isGlide);
    }
  };

  const zoomTo = (by: number) => {
    move(zoomedAt(view, by, middleOf(stage)), true);
  };

  return {
    fit: () => {
      least = LEAST_ZOOM;
      fit(true);
    },
    stop: () => {
      heard.abort();
      watch.disconnect();
      window.clearTimeout(still);
      map.style.transform = "";
      grid.style.transform = "";
    },
    zoomBy: (steps: -1 | 1) => {
      zoomTo(steps === 1 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    zoomWhole: () => {
      zoomTo(1 / view.zoom);
    },
    coverWith,
    show,
  };
};

/** The map on its stage, as the page that holds it asks it to move. */
export type StageControl = ReturnType<typeof createStage>;
