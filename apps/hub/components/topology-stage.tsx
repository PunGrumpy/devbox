import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { PropsWithChildren, ReactNode, RefObject } from "react";

import { MinusIcon, PlusIcon } from "@/components/icons";
import { APART, createStage } from "@/lib/stage";
import type { StageControl } from "@/lib/stage";
import type { Layout } from "@/lib/topology-layout";
import { remOf } from "@/lib/topology-room";
import { LEAST_ZOOM, MOST_ZOOM } from "@/lib/topology-view";

const ZOOM =
  "text-muted hover:text-fg hover:bg-fg/4 rounded-row grid h-full min-w-8 cursor-pointer place-items-center px-2 tabular-nums off:cursor-default off:opacity-50 off:hover:bg-transparent";

const PERCENT = 100;

const Zoom = ({
  control,
  percent,
}: {
  control: RefObject<StageControl | null>;
  percent: number;
}) => (
  <fieldset
    aria-label="Size of the map"
    className="topology-tool topology-zoom text-xs"
    {...{ [APART]: "" }}
  >
    <button
      aria-disabled={percent <= LEAST_ZOOM * PERCENT}
      aria-label="Smaller"
      className={ZOOM}
      onClick={() => {
        control.current?.zoomBy(-1);
      }}
      type="button"
    >
      <MinusIcon className="size-3.5" />
    </button>
    <button
      aria-label={`${percent}%, back to 100%`}
      className={`${ZOOM} w-12`}
      onClick={() => {
        control.current?.zoomWhole();
      }}
      type="button"
    >
      {`${percent}%`}
    </button>
    <button
      aria-disabled={percent >= MOST_ZOOM * PERCENT}
      aria-label="Larger"
      className={ZOOM}
      onClick={() => {
        control.current?.zoomBy(1);
      }}
      type="button"
    >
      <PlusIcon className="size-3.5" />
    </button>
    <button
      className={ZOOM}
      onClick={() => {
        control.current?.fit();
      }}
      type="button"
    >
      Fit
    </button>
  </fieldset>
);

interface StageProps extends PropsWithChildren {
  /** Whether something stands out, so that the rest is dim. */
  isDim: boolean;
  /** Whether what is on the map moves to make room for what a person opened. */
  isOpening: boolean;
  layout: Pick<Layout, "form" | "height" | "width">;
  legend: ReactNode;
  onLetGo: () => void;
  /** Takes what moves the map, or null once nothing does. A phone's map does not move. */
  onStage: (stage: StageControl | null) => void;
  /** What lies over the map and does not move with it. */
  over: ReactNode;
  /** What stands beside the map, or at the foot of the window. */
  panel: ReactNode;
  room: RefObject<HTMLDivElement | null>;
  /** How tall the stage is for a map that is taller than the window, in px, or null. */
  tall: number | null;
}

/**
 * The stage: the map on a ground that a person drags and zooms, with what the lines mean at its
 * foot. On a phone the map stands in the page, as wide as that is.
 */
export const TopologyStage = ({
  children,
  isDim,
  isOpening,
  layout: { form, height, width },
  legend,
  onLetGo,
  onStage,
  over,
  panel,
  room,
  tall,
}: StageProps) => {
  const map = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(PERCENT);
  const control = useRef<StageControl>(null);
  const letGo = useEffectEvent(onLetGo);
  const tell = useEffectEvent(onStage);

  useLayoutEffect(() => {
    if (form === "phone" || map.current === null || room.current === null) {
      return () => null;
    }

    const stage = createStage({
      map: map.current,
      onLetGo: () => {
        letGo();
      },
      onZoom: setPercent,
      room: room.current,
    });

    control.current = stage;
    tell(stage);

    return () => {
      control.current = null;
      tell(null);
      stage.stop();
    };
  }, [form, room]);

  return (
    <div className="topology-spread">
      <div
        className="topology-room"
        ref={room}
        style={{ height: tall === null ? undefined : remOf(tall) }}
      >
        <div
          className="topology-map"
          data-dim={isDim ? "" : undefined}
          data-opening={isOpening ? "" : undefined}
          ref={map}
          style={{ height: remOf(height), width: remOf(width) }}
        >
          {children}
        </div>
        <div className="topology-foot">
          {legend}
          {form === "phone" ? null : (
            <Zoom control={control} percent={percent} />
          )}
        </div>
        {over}
      </div>
      {panel}
    </div>
  );
};
