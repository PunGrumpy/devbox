import { useMemo } from "react";

import { Drawing, Fronts } from "@/components/factory-drawing";
import { Labels } from "@/components/factory-labels";
import { Symbols } from "@/components/factory-marks";
import { Places } from "@/components/factory-places";
import { Sheets } from "@/components/factory-sheet";
import { useRowFocus } from "@/components/row-focus";
import type { DrawnFloor } from "@/components/use-drawn-floor";
import { useFlights } from "@/components/use-flights";
import { useSame } from "@/components/use-same";
import { accountsOn, machinesOf } from "@/lib/accounts";
import type { FleetAccount } from "@/lib/accounts";
import { quietReason } from "@/lib/agents";
import type { QuietReason } from "@/lib/agents";
import type { Piece, WorkFilter } from "@/lib/factory";
import type { Ground } from "@/lib/floor";
import { lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const QUIET = {
  offline: "Offline.",
  oldDevbox: "Its devbox is too old to say which agents run.",
  rexSilent: "Rex says nothing here.",
  rexStopped: "Rex is not running here.",
  t3Unread: "devbox cannot read T3 Code here.",
} satisfies Record<QuietReason, string>;

const quietSaid = (machine: Machine, now: number) => {
  const reason = quietReason(machine);
  const seen = lastSeen(machine, now);

  if (reason === "offline" && seen !== null) {
    return `Offline, last seen ${seen}.`;
  }

  return reason === null ? null : QUIET[reason];
};

const marksOf = (piece: Piece) =>
  piece.kind === "agent"
    ? [piece.agent.app ?? piece.agent.name, piece.agent.host ?? ""].filter(
        (id) => id !== ""
      )
    : [];

interface FactoryFloorProps {
  accounts: readonly FleetAccount[];
  /** The piece the card is about, or the one a person picked. */
  current: string | null;
  drawn: DrawnFloor;
  filter: WorkFilter;
  /** The machines that get a room. */
  machines: readonly Machine[];
  now: number;
  onPick: (key: string) => void;
  picked: string | null;
  /** All the work there is, in the order of the list. */
  pieces: readonly Piece[];
  /** When the report this draws was made. */
  readAt: string;
}

/**
 * The fleet at work, drawn: a room for each machine with a table for each app, every agent at its own
 * place with its piece of work, a Board's tasks above and the pull requests below. A place is a link
 * that shows its work in the list, and a piece is a button that shows its row. The pieces come in the
 * order of the list and say what its rows say, so a person who cannot see the drawing misses nothing.
 */
export const FactoryFloor = ({
  accounts,
  current,
  drawn: { floor, k },
  filter,
  machines,
  now,
  onPick,
  picked,
  pieces,
  readAt,
}: FactoryFloorProps) => {
  const holder = useRowFocus<HTMLDivElement>();

  useFlights(holder, { floor, k, readAt });

  const byKey = useMemo(
    () => new Map(pieces.map((piece) => [piece.key, piece])),
    [pieces]
  );

  const byRoom = useMemo(
    () =>
      new Map(
        machinesOf(accounts).map((name) => [name, accountsOn(accounts, name)])
      ),
    [accounts]
  );

  const off = useSame(
    machines.flatMap(({ name, state }) => (state === "offline" ? [name] : []))
  );

  const offline = useMemo(() => new Set(off), [off]);

  const quiet = useSame(
    Object.fromEntries(
      machines.map((machine) => [machine.name, quietSaid(machine, now)])
    )
  );

  const { spots: _spots, ...rest } = floor;
  const ground = useSame(rest satisfies Ground);

  const marks = useMemo(
    () => [...new Set(pieces.flatMap(marksOf))].toSorted().join("\n"),
    [pieces]
  );

  const scale = { "--k": k };

  return (
    <div
      className="factory-floor"
      ref={holder}
      style={{ ...scale, height: Math.ceil(floor.h * k) }}
    >
      <Symbols ids={marks} />
      <Drawing accounts={byRoom} floor={ground} k={k} offline={offline} />
      <Places
        accounts={byRoom}
        filter={filter}
        floor={ground}
        k={k}
        pieces={pieces}
        quiet={quiet}
      />
      <Sheets
        current={current}
        floor={floor}
        k={k}
        onPick={onPick}
        picked={picked}
        pieces={pieces}
      />
      <Fronts floor={ground} k={k} />
      <Labels
        accounts={byRoom}
        current={current}
        floor={floor}
        holder={holder}
        k={k}
        pieces={byKey}
      />
    </div>
  );
};
