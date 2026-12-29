import { memo, useId, useMemo } from "react";

import { FactoryFloor } from "@/components/factory-floor";
import { hub } from "@/components/factory-hub";
import { PieceDetail } from "@/components/factory-list";
import { useDrawnFloor } from "@/components/use-drawn-floor";
import type { FleetAccount } from "@/lib/accounts";
import type { WorkFilter, WorkLine } from "@/lib/factory";
import type { Machine } from "@/lib/machines";

const BORDERS = 2;
const HEADER = 40;
const STICKY_TOP = 16;

interface DrawnPartProps {
  accounts: readonly FleetAccount[];
  current: string | null;
  filter: WorkFilter;
  hasBoard: boolean;
  now: number;
  onPick: (key: string) => void;
  picked: string | null;
  pieces: Parameters<typeof FactoryFloor>[0]["pieces"];
  readAt: string;
  rooms: readonly Machine[];
  tall: number;
  width: number;
}

interface FloorPartProps extends DrawnPartProps {
  isShown: boolean;
  /** How many machines have no room, since nothing runs on them and there are too many. */
  left: number;
  /** The work that was picked, where the list is not in view beside the floor. */
  line: WorkLine | null;
  onToggle: () => void;
}

interface FloorHeadProps {
  drawing: string;
  heading: string;
  isShown: boolean;
  onToggle: () => void;
}

const FloorHead = memo(
  ({ drawing, heading, isShown, onToggle }: FloorHeadProps) => {
    const { FACTORY_KEYS, SMALL_ACTION, Tip } = hub();
    const keyName = FACTORY_KEYS.floor.toUpperCase();
    const label = isShown ? "Hide floor" : "Show floor";

    return (
      <header className="factory-head">
        <h2 className="font-heading text-sm" id={heading}>
          Floor
        </h2>
        <span className="ml-auto flex">
          <Tip keys={[keyName]} label={label}>
            <button
              aria-controls={isShown ? drawing : undefined}
              aria-expanded={isShown}
              aria-keyshortcuts={keyName}
              className={SMALL_ACTION}
              onClick={onToggle}
              type="button"
            >
              {label}
            </button>
          </Tip>
        </span>
      </header>
    );
  }
);

FloorHead.displayName = "FloorHead";

/** The floor under its name, with the button that hides it. */
export const FloorPart = memo(
  ({
    accounts,
    current,
    filter,
    hasBoard,
    isShown,
    left,
    line,
    now,
    onPick,
    onToggle,
    picked,
    pieces,
    readAt,
    rooms,
    tall,
    width,
  }: FloorPartProps) => {
    const heading = useId();
    const drawing = useId();
    const machines = useMemo(() => rooms.map(({ name }) => name), [rooms]);

    const drawn = useDrawnFloor(
      isShown
        ? {
            current,
            hasBoard,
            machines,
            pieces,
            tall: tall - HEADER - STICKY_TOP * 2,
            width: width - BORDERS,
          }
        : null
    );

    const height =
      drawn === null ? 0 : Math.ceil(drawn.floor.h * drawn.k) + HEADER;

    return (
      <section aria-labelledby={heading} className="factory-side">
        <div
          style={{
            top: `min(${STICKY_TOP}px, calc(100dvh - ${height + STICKY_TOP}px))`,
          }}
        >
          <FloorHead
            drawing={drawing}
            heading={heading}
            isShown={isShown}
            onToggle={onToggle}
          />
          {drawn === null ? null : (
            <div id={drawing}>
              <FactoryFloor
                accounts={accounts}
                current={current}
                drawn={drawn}
                filter={filter}
                machines={rooms}
                now={now}
                onPick={onPick}
                picked={picked}
                pieces={pieces}
                readAt={readAt}
              />
              {left === 0 ? null : (
                <p className="text-muted mt-2 text-xs">
                  {left === 1
                    ? "1 more machine shows no agent."
                    : `${left} more machines show no agent.`}
                </p>
              )}
              {line === null ? null : (
                <div className="factory-picked">
                  <PieceDetail
                    helpers={line.helpers}
                    now={now}
                    piece={line.piece}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }
);

FloorPart.displayName = "FloorPart";
