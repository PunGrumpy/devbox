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

import { centerOf, nextPeek, placeOf, sampleAt, SHUT } from "@/lib/popover";
import type { Layout, Peek, PeekEvent, Side } from "@/lib/popover";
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
  side?: Side;
  target: RefObject<HTMLElement | null>;
  x: number;
}

const Popover = ({ readout, side = "above", target, x }: PopoverProps) => {
  const node = useRef<HTMLDivElement>(null);

  const body = useSyncExternalStore(subscribeToNothing, getBody, getServerBody);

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
        },
        side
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
  }, [side, target, x]);

  return body === null
    ? null
    : createPortal(
        <div
          aria-hidden="true"
          className="bg-surface text-nav pointer-events-none absolute top-0 left-0 z-50 w-max max-w-[min(18rem,calc(100vw-1rem))] animate-[fade_120ms_var(--ease-out)] rounded-lg px-3 py-2 leading-normal shadow-(--shadow-search) motion-reduce:animate-none"
          ref={node}
        >
          <p className="text-ink tabular-nums">{readout.head}</p>
          {readout.lines.map((line) => (
            <p className="text-soft tabular-nums" key={line}>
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
  /** The box the popover points at, when it is not the reading itself. */
  anchor?: RefObject<HTMLElement | null>;
  children: ReactNode;
  className?: string;
  /**
   * False where the reading takes no keyboard stop: in a table row, which keeps one stop, and on
   * a card, which says the same to a screen reader with a meter. In a table row the row's link
   * takes every press, and the reading reads the pointer through it.
   */
  focusable?: boolean;
  readout: Readout;
  /** Which side of the anchor the popover goes to when there is room on both. */
  side?: Side;
}

/**
 * A reading that says more on hover, focus or tap. On its own it is a button whose description
 * holds the readout, so a screen reader hears it without the popover.
 */
export const MetricPeek = ({
  anchor,
  children,
  className = "",
  focusable = true,
  readout,
  side,
}: MetricPeekProps) => {
  const described = useId();
  const { ref, send, shown } = usePeek<HTMLButtonElement>(1, "bars");

  const popover =
    shown === null ? null : (
      <Popover readout={readout} side={side} target={anchor ?? ref} x={1 / 2} />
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
