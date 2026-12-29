import { memo, useCallback, useId, useMemo, useState } from "react";

import { FactoryFloor } from "@/components/factory-floor";
import { hub } from "@/components/factory-hub";
import { PieceDetail } from "@/components/factory-list";
import { WorldPlace } from "@/components/factory-world";
import { useDrawnFloor } from "@/components/use-drawn-floor";
import { useLook } from "@/components/use-look";
import { useWorldCode, worldPart } from "@/components/world-parts";
import type { FleetAccount } from "@/lib/accounts";
import type { WorkFilter, WorkLine } from "@/lib/factory";
import type { WorldId } from "@/lib/factory-look";
import type { Machine } from "@/lib/machines";
import type { Target } from "@/world/engine/sight";

const BORDERS = 2;
const HEADER = 40;
const STICKY_TOP = 16;
const TOP_BAR = 80;
const PHONE_BAR = 56;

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
  onAll: () => void;
  /** Takes what is pressed in the world while its look is chosen, in the place of `onPick`. */
  onAsk: ((target: Target | null) => void) | null;
  onLook: () => void;
  onToggle: () => void;
  /** Where the camera goes while a person changes something there. */
  visit: Target | null;
}

interface FloorHeadProps {
  drawing: string;
  heading: string;
  isLooking: boolean;
  isShown: boolean;
  lookId: string;
  onLook: () => void;
  onToggle: () => void;
}

const FloorHead = memo(
  ({
    drawing,
    heading,
    isLooking,
    isShown,
    lookId,
    onLook,
    onToggle,
  }: FloorHeadProps) => {
    const { FACTORY_KEYS, SMALL_ACTION, Tip } = hub();
    const keyName = FACTORY_KEYS.floor.toUpperCase();
    const label = isShown ? "Hide floor" : "Show floor";

    return (
      <header className="factory-head">
        <h2 className="font-heading text-sm" id={heading}>
          Floor
        </h2>
        <span className="ml-auto flex gap-2">
          {isShown ? (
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

const useWorldHere = (isShown: boolean) => {
  const { world } = useLook();
  const [undrawn, setUndrawn] = useState<WorldId | null>(null);
  const code = useWorldCode(isShown ? world : "plan");
  const isUndrawn = undrawn === world;

  const onFail = useCallback(() => {
    setUndrawn(world);
  }, [world]);

  const onAgain = useCallback(() => {
    setUndrawn(null);
    void worldPart(world)?.again();
  }, [world]);

  return {
    code,
    isUndrawn,
    onAgain,
    onFail,
    isPlan: world === "plan" || isUndrawn || code.kind === "failed",
  };
};

type Here = ReturnType<typeof useWorldHere>;

const Instead = ({
  code,
  isUndrawn,
  onAgain,
}: Pick<Here, "code" | "isUndrawn" | "onAgain">) => {
  const { TEXT_LINK } = hub();

  return isUndrawn || code.kind === "failed" ? (
    <output className="text-muted mb-2 block text-xs">
      {isUndrawn
        ? "This browser cannot draw the world now, so this is the plan."
        : "The world did not load, so this is the plan."}{" "}
      <button className={TEXT_LINK} onClick={onAgain} type="button">
        Try again
      </button>
    </output>
  ) : null;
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

/** The floor under its name, as the world of the person's look or flat, with the buttons that change and hide it. */
export const FloorPart = memo(
  ({
    isBeside,
    isLooking,
    isPhone,
    isShown,
    left,
    line,
    lookId,
    onAll,
    onAsk,
    onLook,
    onToggle,
    rooms,
    tall,
    visit,
    width,
    ...news
  }: FloorPartProps) => {
    const { current, hasBoard, pieces } = news;
    const heading = useId();
    const drawing = useId();
    const machines = useMemo(() => rooms.map(({ name }) => name), [rooms]);
    const { isPlan, onFail, ...here } = useWorldHere(isShown);

    const drawn = useDrawnFloor(
      isShown && isPlan && machines.length > 0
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

    const height = heightFor({ isBeside, isLooking, isPhone, tall, width });
    const plan = drawn === null ? 0 : Math.ceil(drawn.floor.h * drawn.k);
    const whole = (isPlan ? plan : height) + HEADER + STICKY_TOP;

    return (
      <section aria-labelledby={heading} className="factory-side">
        <div style={{ top: `min(${STICKY_TOP}px, calc(100dvh - ${whole}px))` }}>
          <FloorHead
            drawing={drawing}
            heading={heading}
            isLooking={isLooking}
            isShown={isShown}
            lookId={lookId}
            onLook={onLook}
            onToggle={onToggle}
          />
          {isShown ? (
            <div id={drawing}>
              <Instead {...here} />
              {isPlan ? null : (
                <WorldPlace
                  {...news}
                  code={here.code}
                  height={height}
                  machines={rooms}
                  onAll={onAll}
                  onAsk={onAsk}
                  onFail={onFail}
                  visit={visit}
                />
              )}
              {drawn === null ? null : (
                <FactoryFloor {...news} drawn={drawn} machines={rooms} />
              )}
              {isPlan && rooms.length === 0 ? (
                <p className="factory-bare text-muted text-xs">
                  No machine has a room here yet.
                </p>
              ) : null}
              <Under left={left} line={line} now={news.now} />
            </div>
          ) : null}
        </div>
      </section>
    );
  }
);

FloorPart.displayName = "FloorPart";
