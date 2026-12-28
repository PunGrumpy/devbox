import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { PropsWithChildren, ReactNode, RefObject } from "react";

import { MinusIcon, PlusIcon } from "@/components/icons";
import { Legend, TOOL } from "@/components/topology-frame";
import { Wires } from "@/components/topology-wires";
import { APART, createStage } from "@/lib/stage";
import type { StageControl } from "@/lib/stage";
import { remOf } from "@/lib/topology-map";
import type { Drawing } from "@/lib/topology-map";
import { LEAST_ZOOM, MOST_ZOOM } from "@/lib/topology-view";

const ZOOM =
  "text-muted hover:text-fg hover:bg-fg/4 rounded-chip grid h-full min-w-8 cursor-pointer place-items-center px-2 tabular-nums off:cursor-default off:opacity-50 off:hover:bg-transparent";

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
    className={`${TOOL} right-3`}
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
  drawing: Drawing;
  isDim: boolean;
  /** The lines that stay bright, or null for all. */
  lit: ReadonlySet<string> | null;
  onLetGo: () => void;
  /** Takes what moves the map, or null once nothing does. A phone's map does not move. */
  onStage: (stage: StageControl | null) => void;
  /** What lies over the map and does not move with it. */
  over: ReactNode;
}

/**
 * The stage: the lines and the cards on a ground that a person drags and zooms, with what the lines
 * mean at its foot. On a phone it is a column of cards in the page.
 */
export const TopologyStage = ({
  children,
  drawing,
  isDim,
  lit,
  onLetGo,
  onStage,
  over,
}: StageProps) => {
  const { form, height, width, wires } = drawing;
  const room = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(PERCENT);
  const control = useRef<StageControl>(null);
  const letGo = useEffectEvent(onLetGo);
  const tell = useEffectEvent(onStage);
  const isPhone = form === "phone";

  useLayoutEffect(() => {
    if (
      form === "phone" ||
      grid.current === null ||
      map.current === null ||
      room.current === null
    ) {
      return () => null;
    }

    const stage = createStage({
      grid: grid.current,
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
  }, [form]);

  return (
    <div className="topology-room" data-form={form} ref={room}>
      {isPhone ? null : <div className="topology-grid" ref={grid} />}
      <div
        className="topology-map"
        data-dim={isDim ? "" : undefined}
        ref={map}
        style={
          isPhone ? undefined : { height: remOf(height), width: remOf(width) }
        }
      >
        {isPhone ? null : <Wires {...drawing} lit={lit} />}
        {children}
      </div>
      {isPhone ? null : (
        <>
          <Legend hasBroken={wires.some(({ look }) => look === "broken")} />
          <Zoom control={control} percent={percent} />
        </>
      )}
      {over}
    </div>
  );
};
