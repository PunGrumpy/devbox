import { pxOf } from "@/lib/topology-room";
import {
  boxOn,
  clearing,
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
import type { Box, Stage, View } from "@/lib/topology-view";

const DRAG_PX = 4;
const LINE_PX = 16;
const PINCH = 200;
const STILL_MS = 200;
const PERCENT = 100;

/** Marks what lies on the stage and is not of the map: a press or a wheel on it is its own. */
export const APART = "data-apart";

/** Is on the stage while the map moves, when what passes under a mouse that rests is not hovered. */
export const MOVING = "data-moving";

interface Parts {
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

/** What has to show beside the panel, in px of the map at the usual letter size. */
export interface Kept {
  /** All that belongs to what is picked. */
  readonly all: Box;
  /** How much the panel covers at the right of the stage, in px. */
  readonly beside: number;
  /** What is picked, which shows even where not all of it has room. */
  readonly own: Box;
}

const isSame = (one: Kept | null, other: Kept | null) =>
  JSON.stringify(one) === JSON.stringify(other);

const lettersNow = () =>
  (pxOf(getComputedStyle(document.documentElement).fontSize) || LINE_PX) /
  LINE_PX;

/**
 * Lays the map on its stage and moves it: a drag, a wheel, a pinch, and what the buttons ask for.
 * It measures once for each layout and then writes only the one transform, so a drag costs no
 * layout however much is on the map. React draws nothing for it.
 */
export const createStage = ({ map, onLetGo, onZoom, room }: Parts) => {
  let kept: Kept | null = null;
  let rest: View | null = null;
  let view: View = { x: 0, y: 0, zoom: 1 };
  let isFitted = true;
  let least: number = READABLE_ZOOM;
  let still = 0;

  const measured = () =>
    ({
      map: { height: map.offsetHeight, width: map.offsetWidth },
      room: { height: room.clientHeight, width: room.clientWidth },
      beside: kept?.beside ?? 0,
    }) satisfies Stage;

  let stage: Stage = measured();
  let letters = lettersNow();

  const place = (next: View, isGlide = false) => {
    const { x, y, zoom } = next;

    if (Math.round(zoom * PERCENT) !== Math.round(view.zoom * PERCENT)) {
      onZoom(Math.round(zoom * PERCENT));
    }

    view = next;
    map.toggleAttribute("data-glide", isGlide);
    room.toggleAttribute(
      "data-tall",
      stage.map.height * zoom > stage.room.height
    );
    map.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  };

  const move = (next: View, isGlide = false) => {
    isFitted = false;
    rest = null;
    place(keptOn(next, stage), isGlide);
  };

  const fit = (isGlide = false) => {
    isFitted = true;
    rest = null;
    place(fittedOn(stage, least), isGlide);
  };

  const sized = (box: Box) =>
    boxOn({ x: 0, y: 0, zoom: letters }, box) satisfies Box;

  const clear = (from: View, { all, own }: Kept) => {
    const next = clearing(from, sized(all), stage);

    return showing(next, boxOn(next, sized(own)), stage);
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
      rest = null;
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

  const onTaken = () => {
    if (held !== null && isDragged) {
      place(held.from);
    }

    onUp();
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

  const showOn = (box: Box, isGlide = false) => {
    const next = showing(view, box, stage);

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
      showOn(boxOf(target));
    }
  };

  const watch = new ResizeObserver(() => {
    const next = measured();

    const isStill =
      next.room.height === stage.room.height &&
      next.room.width === stage.room.width &&
      next.map.width === stage.map.width &&
      next.beside === stage.beside;

    stage = next;
    letters = lettersNow();

    if (isStill) {
      return;
    }

    const home = isFitted
      ? fittedOn(stage, least)
      : keptOn(rest ?? view, stage);

    if (kept === null) {
      place(home);
    } else {
      rest = home;
      place(clear(home, kept));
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
  listen("pointercancel", onTaken);
  listen("click", onClick, { capture: true });
  listen("dragstart", stay);
  listen("focusin", onFocus);
  watch.observe(room);
  watch.observe(map);
  fit();

  const keep = (next: Kept | null, isGlide: boolean) => {
    if (isSame(next, kept)) {
      return;
    }

    const isFirst = kept === null;

    kept = next;
    stage = measured();

    if (next !== null) {
      rest = isFirst ? view : rest;
      place(clear(view, next), isGlide);
    } else if (isFitted) {
      fit(isGlide);
    } else if (rest !== null) {
      place(keptOn(rest, stage), isGlide);
      rest = null;
    }
  };

  const zoomTo = (by: number) => {
    move(zoomedAt(view, by, middleOf(stage)), true);
  };

  return {
    keep,
    fit: () => {
      least = LEAST_ZOOM;
      fit(true);

      if (kept !== null) {
        rest = view;
        place(clearing(view, { ...stage.map, x: 0, y: 0 }, stage), true);
      }
    },
    stop: () => {
      heard.abort();
      watch.disconnect();
      window.clearTimeout(still);
      map.toggleAttribute("data-glide", false);
      map.style.transform = "";
    },
    zoomBy: (steps: -1 | 1) => {
      zoomTo(steps === 1 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    zoomWhole: () => {
      zoomTo(1 / view.zoom);
    },
    spotOf: (box: Box) => {
      const { left, top } = room.getBoundingClientRect();
      const { x, y, ...size } = boxOn(view, sized(box));

      return { ...size, x: x + left, y: y + top } satisfies Box;
    },
    show: (box: Box, isGlide: boolean) => {
      showOn(boxOn(view, sized(box)), isGlide);
    },
  };
};

/** The map on its stage, as the page that holds it asks it to move. */
export type StageControl = ReturnType<typeof createStage>;
