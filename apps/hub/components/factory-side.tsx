import { memo } from "react";

import { hub } from "@/components/factory-hub";
import { PieceDetail } from "@/components/factory-list";
import { WorldPlace } from "@/components/factory-world";
import type { Trouble, WorldCode } from "@/components/world-parts";
import type { FleetAccount } from "@/lib/accounts";
import type { Piece, WorkFilter, WorkLine } from "@/lib/factory";
import type { Machine } from "@/lib/machines";
import type { Target } from "@/world/engine/sight";

const TROUBLE = {
  undrawn: "This browser cannot draw the floor now.",
  unloaded: "The floor did not load.",
} satisfies Record<Trouble, string>;

interface NoFloorProps {
  onAgain: () => void;
  /** What is wrong, or null while there is a floor. */
  trouble: Trouble | null;
}

/** Why there is no floor though a person wants one, and a way to ask for it again. */
export const NoFloor = ({ onAgain, trouble }: NoFloorProps) => {
  const { SMALL_ACTION } = hub();

  return trouble === null ? null : (
    <div className="factory-trouble">
      <output className="text-muted">{TROUBLE[trouble]}</output>
      <button
        className={SMALL_ACTION}
        data-again=""
        onClick={onAgain}
        type="button"
      >
        Try again
      </button>
    </div>
  );
};

interface FloorPartProps {
  accounts: readonly FleetAccount[];
  code: WorldCode;
  current: string | null;
  filter: WorkFilter;
  hasBoard: boolean;
  /** The work that was picked, where the list is not in view beside the floor. */
  line: WorkLine | null;
  machines: readonly Machine[];
  now: number;
  /** Takes what is pressed in the world while its look is chosen, in the place of `onPick`. */
  onAsk: ((target: Target | null) => void) | null;
  onFail: () => void;
  onPick: (key: string) => void;
  picked: string | null;
  pieces: readonly Piece[];
  readAt: string;
  /** Where the camera goes while a person changes something there. */
  visit: Target | null;
}

/** The floor, as the world of the person's look. */
export const FloorPart = memo(({ line, ...world }: FloorPartProps) => (
  <section aria-label="Floor" className="factory-side">
    <div>
      <WorldPlace {...world} />
      {line === null ? null : (
        <div className="factory-picked">
          <PieceDetail
            helpers={line.helpers}
            now={world.now}
            piece={line.piece}
          />
        </div>
      )}
    </div>
  </section>
));

FloorPart.displayName = "FloorPart";
