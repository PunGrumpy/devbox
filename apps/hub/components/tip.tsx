"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Fragment } from "react";
import type { ComponentProps, ReactElement } from "react";

const REST_MS = 470;

const NO_KEYS: readonly string[] = [];

const TIP =
  "bg-surface border-line text-fg rounded-row text-tiny flex h-7 items-center gap-1 border px-2 whitespace-nowrap transition-[opacity,scale] duration-(--speed-quick) data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:scale-100";

const KEY =
  "border-line text-muted grid h-4 min-w-4 place-items-center rounded border px-1 font-sans";

interface TipProps {
  /** The control the tip is about. It takes the tip's props, so it must pass them to its element. */
  children: ReactElement;
  /** What the tip shows after its words: one key, or the keys of a chord in the order they are pressed. */
  keys?: readonly string[];
  label: string;
  /** Which side of the control the tip stands on. */
  side?: ComponentProps<typeof TooltipContent>["side"];
}

/** One key, or the keys of a chord with "then" between them. */
export const Keys = ({ keys }: { keys: readonly string[] }) =>
  keys.map((key, at) => (
    <Fragment key={key}>
      {at === 0 ? " " : <span className="text-muted"> then </span>}
      <kbd className={KEY}>{key}</kbd>
    </Fragment>
  ));

/**
 * Names what a control does and the keys that do it, as Linear's sidebar does: once the pointer
 * has rested on it for 470 ms, and at once on the next control while a tip still shows.
 */
export const Tip = ({
  children,
  keys = NO_KEYS,
  label,
  side = "bottom",
}: TipProps) => (
  <Tooltip delay={REST_MS}>
    <TooltipTrigger render={children} />
    <TooltipContent
      className={({ instant }) => (instant ? `${TIP} duration-0` : TIP)}
      side={side}
      sideOffset={8}
    >
      {label}
      <Keys keys={keys} />
    </TooltipContent>
  </Tooltip>
);
