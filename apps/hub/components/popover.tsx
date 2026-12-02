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
  MouseEvent,
  PointerEvent,
  ReactNode,
  RefObject,
} from "react";
import { createPortal } from "react-dom";

import { centerOf, placeOf, sampleAt } from "@/lib/popover";
import type { Layout } from "@/lib/popover";
import { readoutText } from "@/lib/readout";
import type { Readout } from "@/lib/readout";

interface PeekOptions {
  count: number;
  layout: Layout;
  onPress?: () => void;
}

const usePeek = <Trigger extends HTMLElement>({
  count,
  layout,
  onPress,
}: PeekOptions) => {
  const ref = useRef<Trigger>(null);
  const quiet = useRef(false);
  const [shown, setShown] = useState<number | null>(null);
  const open = shown !== null;

  useEffect(() => {
    const away = (event: globalThis.PointerEvent) => {
      const inside =
        event.target instanceof Node &&
        ref.current?.contains(event.target) === true;

      if (!inside) {
        setShown(null);
      }
    };

    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        quiet.current = true;
        setShown(null);
      }
    };

    if (open) {
      document.addEventListener("pointerdown", away);
      document.addEventListener("keydown", onEscape);
    }

    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  const sampleUnder = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();

    return sampleAt(
      box.width > 0 ? (event.clientX - box.left) / box.width : 1,
      count,
      layout
    );
  };

  const show = (sample: number) => {
    quiet.current = false;
    setShown(sample);
  };

  const handlers = {
    onBlur: () => {
      setShown(null);
    },
    onFocus: () => {
      setShown((now) => now ?? count - 1);
    },
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        const sample = sampleUnder(event);
        quiet.current = false;
        setShown((now) => (now === sample ? null : sample));
      }
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== "touch") {
        quiet.current = false;
        setShown(null);
      }
    },
    onPointerMove: (event: PointerEvent) => {
      if (!quiet.current && (event.pointerType !== "touch" || open)) {
        setShown(sampleUnder(event));
      }
    },
    onPointerUp: (event: PointerEvent) => {
      if (event.pointerType !== "touch") {
        onPress?.();
      }
    },
  };

  return { handlers, ref, show, shown };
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
  /** False in a table that keeps one stop for each row, where the chart takes no keyboard stop. */
  focusable?: boolean;
  label: string;
  layout?: Layout;
  onPress?: () => void;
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
  onPress,
  readouts,
  style,
}: ChartPeekProps) => {
  const count = readouts.length;

  const { handlers, ref, show, shown } = usePeek<HTMLDivElement>({
    count,
    layout,
    onPress,
  });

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
      <span
        aria-hidden="true"
        className={`touch-pan-y ${className}`}
        ref={ref}
        style={style}
        {...handlers}
      >
        {children(shown)}
        {popover}
      </span>
    );
  }

  return (
    <div
      className={`touch-pan-y has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--focus) ${className}`}
      ref={ref}
      style={style}
      {...handlers}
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
          show(Number(event.currentTarget.value));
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
  /** False in a table that keeps one stop for each row, where the reading takes no keyboard stop. */
  focusable?: boolean;
  onPress?: () => void;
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
  onPress,
  readout,
}: MetricPeekProps) => {
  const described = useId();

  const { handlers, ref, show, shown } = usePeek<HTMLButtonElement>({
    count: 1,
    layout: "bars",
    onPress,
  });

  const popover =
    shown === null ? null : (
      <Popover readout={readout} target={ref} x={1 / 2} />
    );

  if (!focusable) {
    return (
      <span className={className} ref={ref} {...handlers}>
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
        onClick={(event: MouseEvent) => {
          if (event.detail === 0) {
            show(0);
          }
        }}
        ref={ref}
        type="button"
        {...handlers}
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
