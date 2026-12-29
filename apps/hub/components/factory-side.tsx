import { memo, useId } from "react";

import { hub } from "@/components/factory-hub";
import { PieceDetail } from "@/components/factory-list";
import { WorldPlace } from "@/components/factory-world";
import type { Trouble, WorldCode } from "@/components/world-parts";
import type { FleetAccount } from "@/lib/accounts";
import type { Piece, WorkFilter, WorkLine } from "@/lib/factory";
import type { Machine } from "@/lib/machines";
import type { Target } from "@/world/engine/sight";

const HEADER = 40;
const STICKY_TOP = 16;
const TOP_BAR = 80;
const PHONE_BAR = 56;

interface FloorPartProps {
  accounts: readonly FleetAccount[];
  code: WorldCode;
  current: string | null;
  filter: WorkFilter;
  hasBoard: boolean;
  /** Whether it stands beside the list, as high as the window. */
  isBeside: boolean;
  isLooking: boolean;
  isPhone: boolean;
  isShown: boolean;
  /** How many machines have no room, since nothing runs on them and there are too many. */
  left: number;
  /** The work that was picked, where the list is not in view beside the floor. */
  line: WorkLine | null;
  /** The id of the panel where the look is chosen. */
  lookId: string;
  now: number;
  onAgain: () => void;
  onAll: () => void;
  /** Takes what is pressed in the world while its look is chosen, in the place of `onPick`. */
  onAsk: ((target: Target | null) => void) | null;
  onFail: () => void;
  onLook: () => void;
  onPick: (key: string) => void;
  onToggle: () => void;
  picked: string | null;
  pieces: readonly Piece[];
  readAt: string;
  rooms: readonly Machine[];
  tall: number;
  /** Why there is no floor though a person wants one, or null while there is. */
  trouble: Trouble | null;
  /** Where the camera goes while a person changes something there. */
  visit: Target | null;
  width: number;
}

const TROUBLE = {
  undrawn: "This browser cannot draw it now.",
  unloaded: "It did not load.",
} satisfies Record<Trouble, string>;

interface FloorHeadProps {
  drawing: string;
  heading: string;
  isLooking: boolean;
  isShown: boolean;
  lookId: string;
  onAgain: () => void;
  onLook: () => void;
  onToggle: () => void;
  trouble: Trouble | null;
}

const FloorHead = memo(
  ({
    drawing,
    heading,
    isLooking,
    isShown,
    lookId,
    onAgain,
    onLook,
    onToggle,
    trouble,
  }: FloorHeadProps) => {
    const { FACTORY_KEYS, SMALL_ACTION, Tip } = hub();
    const keyName = FACTORY_KEYS.floor.toUpperCase();
    const label = isShown ? "Hide floor" : "Show floor";
    const canLook = isShown && (isLooking || trouble !== "undrawn");

    return (
      <header className="factory-head flex-wrap">
        <h2 className="font-heading text-sm" id={heading}>
          Floor
        </h2>
        {trouble === null ? null : (
          <output className="text-muted text-xs">{TROUBLE[trouble]}</output>
        )}
        <span className="ml-auto flex gap-2">
          {trouble === null ? null : (
            <button
              className={SMALL_ACTION}
              data-again=""
              onClick={onAgain}
              type="button"
            >
              Try again
            </button>
          )}
          {canLook ? (
            <button
              aria-controls={isLooking ? lookId : undefined}
              aria-expanded={isLooking}
              className={SMALL_ACTION}
              data-look=""
              onClick={onLook}
              type="button"
            >
              Look
            </button>
          ) : null}
          <Tip keys={[keyName]} label={label}>
            <button
              aria-controls={isShown && trouble === null ? drawing : undefined}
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

const TALLEST = 620;
const SHORTEST = 360;

interface Room {
  readonly isBeside: boolean;
  readonly isLooking: boolean;
  readonly isPhone: boolean;
  readonly tall: number;
  readonly width: number;
}

const heightFor = ({ isBeside, isLooking, isPhone, tall, width }: Room) => {
  const room = tall - TOP_BAR - HEADER - STICKY_TOP;

  if (isLooking && !isBeside) {
    return Math.round(tall / 2) - PHONE_BAR;
  }

  if (isPhone) {
    return Math.min(TALLEST, room, Math.round(width * 1.55));
  }

  return Math.max(
    SHORTEST,
    isBeside ? room : Math.min(room, TALLEST, Math.round(width * 0.68))
  );
};

const leftSaid = (left: number) =>
  left === 1
    ? "1 more machine shows no agent."
    : `${left} more machines show no agent.`;

const Under = ({
  left,
  line,
  now,
}: Pick<FloorPartProps, "left" | "line" | "now">) => (
  <>
    {left === 0 ? null : (
      <p className="text-muted mt-2 text-xs">{leftSaid(left)}</p>
    )}
    {line === null ? null : (
      <div className="factory-picked">
        <PieceDetail helpers={line.helpers} now={now} piece={line.piece} />
      </div>
    )}
  </>
);

/**
 * The floor under its name, as the world of the person's look, with the buttons that change and hide it.
 * Where that cannot be drawn there is none, and a line in its place says why.
 */
export const FloorPart = memo(
  ({
    isBeside,
    isLooking,
    isPhone,
    isShown,
    left,
    line,
    lookId,
    onAgain,
    onLook,
    onToggle,
    rooms,
    tall,
    trouble,
    width,
    ...world
  }: FloorPartProps) => {
    const heading = useId();
    const drawing = useId();
    const height = heightFor({ isBeside, isLooking, isPhone, tall, width });
    const whole = height + HEADER + STICKY_TOP;

    return (
      <section aria-labelledby={heading} className="factory-side">
        <div
          style={{
            top: `min(var(--bar) + ${STICKY_TOP}px, 100dvh - ${whole}px)`,
          }}
        >
          <FloorHead
            drawing={drawing}
            heading={heading}
            isLooking={isLooking}
            isShown={isShown}
            lookId={lookId}
            onAgain={onAgain}
            onLook={onLook}
            onToggle={onToggle}
            trouble={trouble}
          />
          {isShown && trouble === null ? (
            <div id={drawing}>
              <WorldPlace {...world} height={height} machines={rooms} />
              {isLooking && !isBeside ? null : (
                <Under left={left} line={line} now={world.now} />
              )}
            </div>
          ) : null}
        </div>
      </section>
    );
  }
);

FloorPart.displayName = "FloorPart";
