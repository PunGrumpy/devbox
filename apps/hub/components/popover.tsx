"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  CSSProperties,
  Dispatch,
  MouseEvent,
  ReactNode,
  RefObject,
  SetStateAction,
} from "react";
import { createPortal } from "react-dom";

import { keepEnd, keepNewEnd } from "@/lib/keep-end";
import {
  centerOf,
  isCut,
  nextPeek,
  placeOf,
  sampleAt,
  SHUT,
  TIP_HOLD_MS,
  tipDelay,
} from "@/lib/popover";
import type { Layout, Peek, PeekEvent } from "@/lib/popover";
import { readoutText } from "@/lib/readout";
import type { Readout } from "@/lib/readout";

const isWithin = (box: DOMRect, x: number, y: number) =>
  x >= box.left && x < box.right && y >= box.top && y < box.bottom;

const isOver = (trigger: HTMLElement, x: number, y: number) => {
  if (!isWithin(trigger.getBoundingClientRect(), x, y)) {
    return false;
  }

  const top = document
    .elementsFromPoint(x, y)
    .find((each) => !(each instanceof HTMLAnchorElement));

  return top !== undefined && trigger.contains(top);
};

const isPressOn = (trigger: HTMLElement, target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("a") === null &&
  trigger.contains(target);

const sendTo =
  (set: Dispatch<SetStateAction<Peek>>) =>
  (event: PeekEvent, sample: number | null = null) => {
    set((now) => nextPeek(now, event, sample));
  };

type Send = ReturnType<typeof sendTo>;

const doNothing = () => null;

const followPointer = (
  trigger: HTMLElement,
  count: number,
  layout: Layout,
  send: Send
) => {
  const surface: HTMLElement = trigger.closest("tr") ?? trigger;

  const sampleOf = (x: number) => {
    const box = trigger.getBoundingClientRect();

    return sampleAt(
      box.width > 0 ? (x - box.left) / box.width : 1,
      count,
      layout
    );
  };

  const onDown = (event: PointerEvent) => {
    if (event.pointerType === "touch" && isPressOn(trigger, event.target)) {
      send("tap", sampleOf(event.clientX));
    }
  };

  const onMove = (event: PointerEvent) => {
    const { clientX, clientY, pointerType } = event;

    if (pointerType === "touch") {
      send("slide", sampleOf(clientX));
    } else {
      send(
        "point",
        isOver(trigger, clientX, clientY) ? sampleOf(clientX) : null
      );
    }
  };

  const onLeave = (event: PointerEvent) => {
    if (event.pointerType !== "touch") {
      send("leave");
    }
  };

  surface.addEventListener("pointerdown", onDown);
  surface.addEventListener("pointermove", onMove);
  surface.addEventListener("pointerleave", onLeave);

  return () => {
    surface.removeEventListener("pointerdown", onDown);
    surface.removeEventListener("pointermove", onMove);
    surface.removeEventListener("pointerleave", onLeave);
  };
};

const pageSpotOf = (element: HTMLElement) => {
  const box = element.getBoundingClientRect();

  return { x: box.left + window.scrollX, y: box.top + window.scrollY };
};

const STILL_PX = 1;

const shutWhenAway = (trigger: HTMLElement, send: Send) => {
  const away = (event: PointerEvent) => {
    if (!(event.target instanceof Node && trigger.contains(event.target))) {
      send("shut");
    }
  };

  const onEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      send("escape");
    }
  };

  const start = pageSpotOf(trigger);
  let frame = 0;

  const watch = () => {
    const now = pageSpotOf(trigger);

    if (
      Math.abs(now.x - start.x) > STILL_PX ||
      Math.abs(now.y - start.y) > STILL_PX
    ) {
      send("shut");
    } else {
      frame = requestAnimationFrame(watch);
    }
  };

  document.addEventListener("pointerdown", away);
  document.addEventListener("keydown", onEscape);
  frame = requestAnimationFrame(watch);

  return () => {
    document.removeEventListener("pointerdown", away);
    document.removeEventListener("keydown", onEscape);
    cancelAnimationFrame(frame);
  };
};

const usePeek = <Trigger extends HTMLElement>(
  count: number,
  layout: Layout
) => {
  const ref = useRef<Trigger>(null);
  const [peek, setPeek] = useState(SHUT);
  const open = peek.shown !== null;

  useEffect(() => {
    const trigger = ref.current;

    return trigger === null
      ? doNothing
      : followPointer(trigger, count, layout, sendTo(setPeek));
  }, [count, layout]);

  useEffect(() => {
    const trigger = ref.current;

    return !open || trigger === null
      ? doNothing
      : shutWhenAway(trigger, sendTo(setPeek));
  }, [open]);

  return { ref, send: sendTo(setPeek), shown: peek.shown };
};

const subscribeToNothing = () => () => null;
const getBody = () => document.body;
const getServerBody = () => null;

interface PopoverProps {
  readout: Readout;
  target: RefObject<HTMLElement | null>;
  x: number;
}

const Popover = ({ readout, target, x }: PopoverProps) => {
  const node = useRef<HTMLDivElement>(null);

  const body = useSyncExternalStore(subscribeToNothing, getBody, getServerBody);

  useLayoutEffect(() => {
    if (body !== null) {
      node.current?.showPopover();
    }
  }, [body]);

  useLayoutEffect(() => {
    const place = () => {
      const box = target.current?.getBoundingClientRect();
      const self = node.current;

      if (box === undefined || self === null) {
        return;
      }

      const { left, top } = placeOf(
        { bottom: box.bottom, top: box.top, x: box.left + x * box.width },
        { height: self.offsetHeight, width: self.offsetWidth },
        {
          height: window.innerHeight,
          width: document.documentElement.clientWidth,
        }
      );

      self.style.transform = `translate(${left + window.scrollX}px, ${top + window.scrollY}px)`;
    };

    const observer = new ResizeObserver(place);

    for (const each of [target.current, node.current]) {
      if (each !== null) {
        observer.observe(each);
      }
    }

    place();

    return () => {
      observer.disconnect();
    };
  }, [target, x]);

  return body === null
    ? null
    : createPortal(
        <div
          aria-hidden="true"
          className="bg-surface border-line rounded-chip pointer-events-none absolute inset-auto top-0 left-0 m-0 w-max max-w-[min(18rem,calc(100vw-1rem))] animate-[fade_120ms_var(--ease-out)] border px-3 py-2 text-sm leading-normal wrap-anywhere motion-reduce:animate-none"
          popover="manual"
          ref={node}
        >
          <p className="text-fg tabular-nums">{readout.head}</p>
          {readout.lines.map((line) => (
            <p className="text-muted tabular-nums" key={line}>
              {line}
            </p>
          ))}
        </div>,
        body
      );
};

interface ChartPeekProps {
  children: (shown: number | null) => ReactNode;
  className?: string;
  /**
   * False where the chart takes no keyboard stop: in a table row, which keeps one stop, and on a
   * card. In a table row the row's link takes every press, and the chart reads the pointer
   * through it.
   */
  focusable?: boolean;
  label: string;
  layout?: Layout;
  readouts: readonly Readout[];
  style?: CSSProperties;
}

/**
 * A chart over time that reads out the sample under the pointer or finger. With the keyboard it is
 * one stop, a range input that a screen reader hears each sample from: Left and Right move through
 * the samples, and Home and End jump to either end.
 */
export const ChartPeek = ({
  children,
  className = "",
  focusable = true,
  label,
  layout = "bars",
  readouts,
  style,
}: ChartPeekProps) => {
  const count = readouts.length;
  const { ref, send, shown } = usePeek<HTMLDivElement>(count, layout);
  const readout = shown === null ? undefined : readouts[shown];
  const at = shown ?? count - 1;
  const atReadout = readouts[at];

  const popover =
    shown === null || readout === undefined ? null : (
      <Popover
        readout={readout}
        target={ref}
        x={centerOf(shown, count, layout)}
      />
    );

  if (!focusable) {
    return (
      <div
        aria-hidden="true"
        className={`touch-pan-y ${className}`}
        ref={ref}
        style={style}
      >
        {children(shown)}
        {popover}
      </div>
    );
  }

  return (
    <div
      className={`touch-pan-y has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--focus) ${className}`}
      onBlur={() => {
        send("shut");
      }}
      onFocus={() => {
        send("focus", count - 1);
      }}
      ref={ref}
      style={style}
    >
      <input
        aria-label={label}
        aria-valuetext={
          atReadout === undefined ? undefined : readoutText(atReadout)
        }
        className="sr-only"
        max={count - 1}
        min={0}
        onChange={(event) => {
          send("pick", Number(event.currentTarget.value));
        }}
        type="range"
        value={at}
      />
      {children(shown)}
      {popover}
    </div>
  );
};

interface MetricPeekProps {
  children: ReactNode;
  className?: string;
  /**
   * False where the reading takes no keyboard stop: in a table row, which keeps one stop, and on
   * a card, which says the same to a screen reader with a meter. In a table row the row's link
   * takes every press, and the reading reads the pointer through it.
   */
  focusable?: boolean;
  readout: Readout;
}

/**
 * A reading that says more on hover, focus or tap. On its own it is a button whose description
 * holds the readout, so a screen reader hears it without the popover.
 */
export const MetricPeek = ({
  children,
  className = "",
  focusable = true,
  readout,
}: MetricPeekProps) => {
  const described = useId();
  const { ref, send, shown } = usePeek<HTMLButtonElement>(1, "bars");

  const popover =
    shown === null ? null : (
      <Popover readout={readout} target={ref} x={1 / 2} />
    );

  if (!focusable) {
    return (
      <span className={className} ref={ref}>
        {children}
        {popover}
      </span>
    );
  }

  return (
    <>
      <button
        aria-describedby={described}
        className={`cursor-default text-left ${className}`}
        onBlur={() => {
          send("shut");
        }}
        onClick={(event: MouseEvent) => {
          if (event.detail === 0) {
            send("pick", 0);
          }
        }}
        onFocus={() => {
          send("focus", 0);
        }}
        ref={ref}
        type="button"
      >
        {children}
        {popover}
      </button>
      <span hidden id={described}>
        {readout.lines.join(", ")}
      </span>
    </>
  );
};

const isLineCut = ({ clientHeight, scrollHeight }: Element) =>
  isCut(scrollHeight, clientHeight + 1);

const cutIn = (element: HTMLElement) =>
  [element, ...element.querySelectorAll("[data-part]")].some(
    (part) =>
      isCut(part.scrollWidth, part.clientWidth) ||
      (part.matches(".two-lines") && isLineCut(part))
  );

const firstCutIn = (control: HTMLElement) =>
  [...control.querySelectorAll<HTMLElement>("[data-clipped]")].find(cutIn);

const SLIP_PX = 8;

let lastShut: number | null = null;

interface Tip {
  hide: () => void;
  show: (at: "now" | "rest") => void;
}

const followFinger = (
  self: HTMLElement,
  control: HTMLElement | null,
  tip: Tip,
  isOpen: () => boolean
) => {
  const surface = control ?? self;

  let hold = 0;
  let held = false;
  let from: { x: number; y: number } | null = null;

  const onDown = (event: PointerEvent) => {
    if (
      event.pointerType !== "touch" ||
      !isWithin(self.getBoundingClientRect(), event.clientX, event.clientY)
    ) {
      return;
    }

    from = { x: event.clientX, y: event.clientY };
    held = false;

    if (control !== null) {
      hold = window.setTimeout(() => {
        if (cutIn(self)) {
          held = true;
          tip.show("now");
        }
      }, TIP_HOLD_MS);
    }
  };

  const onMove = (event: PointerEvent) => {
    if (
      from !== null &&
      Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLIP_PX
    ) {
      window.clearTimeout(hold);
      from = null;
    }
  };

  const onUp = (event: PointerEvent) => {
    window.clearTimeout(hold);

    if (event.pointerType === "touch" && control === null && from !== null) {
      if (isOpen()) {
        tip.hide();
      } else {
        tip.show("now");
      }
    }

    from = null;
  };

  const onCancel = () => {
    window.clearTimeout(hold);
    from = null;
  };

  const onMenu = (event: Event) => {
    if (held || (from !== null && cutIn(self))) {
      event.preventDefault();
    }
  };

  const onClick = (event: Event) => {
    if (held) {
      held = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };

  surface.addEventListener("pointerdown", onDown);
  surface.addEventListener("pointermove", onMove);
  surface.addEventListener("pointerup", onUp);
  surface.addEventListener("pointercancel", onCancel);
  surface.addEventListener("contextmenu", onMenu);
  control?.addEventListener("click", onClick, { capture: true });

  return () => {
    window.clearTimeout(hold);
    surface.removeEventListener("pointerdown", onDown);
    surface.removeEventListener("pointermove", onMove);
    surface.removeEventListener("pointerup", onUp);
    surface.removeEventListener("pointercancel", onCancel);
    surface.removeEventListener("contextmenu", onMenu);
    control?.removeEventListener("click", onClick, { capture: true });
  };
};

const followMouseAndFocus = (
  self: HTMLElement,
  control: HTMLElement | null,
  area: HTMLElement | null,
  tip: Tip
) => {
  const surface = control ?? area ?? self;
  let over = false;

  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      return;
    }

    const now = isWithin(
      self.getBoundingClientRect(),
      event.clientX,
      event.clientY
    );

    if (now !== over) {
      over = now;

      if (now) {
        tip.show("rest");
      } else {
        tip.hide();
      }
    }
  };

  const onLeave = (event: PointerEvent) => {
    if (event.pointerType !== "touch") {
      over = false;
      tip.hide();
    }
  };

  const onFocus = () => {
    if (
      control !== null &&
      control.matches(":focus-visible") &&
      firstCutIn(control) === self
    ) {
      tip.show("now");
    }
  };

  surface.addEventListener("pointermove", onMove);
  surface.addEventListener("pointerleave", onLeave);
  control?.addEventListener("focus", onFocus);
  control?.addEventListener("blur", tip.hide);

  return () => {
    surface.removeEventListener("pointermove", onMove);
    surface.removeEventListener("pointerleave", onLeave);
    control?.removeEventListener("focus", onFocus);
    control?.removeEventListener("blur", tip.hide);
  };
};

interface ClippedProps {
  children: ReactNode;
  className?: string;
  /** How many lines the text has before it is cut. */
  lines?: 1 | 2;
  under?: string;
}

/**
 * Text cut to one line, or two, with an ellipsis, which shows in full in a tooltip when it is in fact cut:
 * when a mouse rests on it, when the link or button it sits in takes keyboard focus, and when a
 * finger taps it, or holds it inside a link or button. A screen reader already hears the whole
 * text, so the tooltip stays out of its way. `under` is a selector for the ancestor to watch the
 * mouse on, for text that another element's hit area covers, as a card's link covers its card. Text
 * that keeps one part longer than another marks each part it cuts with `data-part`. A name that is
 * cut keeps its last letters, as {@link keepEnd} says.
 */
export const Clipped = ({
  children,
  className = "",
  lines = 1,
  under,
}: ClippedProps) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState<string | null>(null);
  const shownRef = useRef(false);

  useLayoutEffect(
    () => (ref.current === null ? doNothing : keepEnd(ref.current)),
    []
  );

  useLayoutEffect(() => {
    if (ref.current !== null) {
      keepNewEnd(ref.current);
    }
  });

  useEffect(() => {
    const self = ref.current;

    if (self === null) {
      return doNothing;
    }

    const control =
      self.parentElement?.closest<HTMLElement>("a, button") ?? null;

    const area = under === undefined ? null : self.closest<HTMLElement>(under);

    let wait = 0;

    const tip: Tip = {
      hide: () => {
        window.clearTimeout(wait);

        if (shownRef.current) {
          shownRef.current = false;
          lastShut = performance.now();
          setText(null);
        }
      },
      show: (at) => {
        window.clearTimeout(wait);

        if (!cutIn(self)) {
          return;
        }

        const open = () => {
          shownRef.current = true;
          setText(self.textContent);
        };

        const delay = at === "now" ? 0 : tipDelay(performance.now(), lastShut);

        if (delay === 0) {
          open();
        } else {
          wait = window.setTimeout(open, delay);
        }
      },
    };

    const unfollowMouse = followMouseAndFocus(self, control, area, tip);

    const unfollowFinger = followFinger(
      self,
      control,
      tip,
      () => shownRef.current
    );

    return () => {
      window.clearTimeout(wait);
      unfollowMouse();
      unfollowFinger();
    };
  }, [under]);

  useEffect(() => {
    const self = ref.current;

    if (text === null || self === null) {
      return doNothing;
    }

    return shutWhenAway(self, () => {
      shownRef.current = false;
      lastShut = performance.now();
      setText(null);
    });
  }, [text]);

  return (
    <span
      className={`block min-w-0 [-webkit-touch-callout:none] ${lines === 1 ? "truncate" : ""} ${className}`}
      data-clipped
      ref={ref}
    >
      {lines === 1 ? (
        <span className="kept block truncate" data-part>
          {children}
        </span>
      ) : (
        <span className="two-lines" data-part>
          {children}
        </span>
      )}
      {text === null ? null : (
        <Popover readout={{ head: text, lines: [] }} target={ref} x={1 / 2} />
      )}
    </span>
  );
};
