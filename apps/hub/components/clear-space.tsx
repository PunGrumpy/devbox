"use client";

import type { ActionCells } from "@/components/action-cells";
import { ClearButton, NotLoaded } from "@/components/clear-button";
import { RowAct } from "@/components/row-act";
import { Word } from "@/components/skeleton-parts";
import { useRoom } from "@/components/use-room";
import type { Room } from "@/components/use-room";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";

const noteOf = ({ drawn, hasFailed, kind }: Room) => {
  if (drawn !== null) {
    return <drawn.code.Answer seen={drawn.seen} />;
  }

  if (hasFailed) {
    return <NotLoaded />;
  }

  return kind === "busy" ? <Word letters={28} /> : null;
};

interface ClearSpaceProps {
  cells: ActionCells;
  machine: Machine;
  now: number;
}

/**
 * Clear space in a row about a full disk: the button, which asks first and says what goes, and how it
 * goes. A person who may not clear has the row alone.
 */
export const ClearSpace = ({ cells, machine, now }: ClearSpaceProps) => {
  const canClear = useMay()("clean");
  const room = useRoom(machine, now);

  return (
    <RowAct
      act={
        canClear && room.kind === "ready" ? (
          <ClearButton className={cells.button} room={room} />
        ) : null
      }
      cells={cells}
    >
      {noteOf(room)}
    </RowAct>
  );
};
