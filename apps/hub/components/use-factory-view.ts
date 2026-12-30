import { useMemo } from "react";

import type { Near } from "@/components/factory-bar";
import { useFactory } from "@/components/use-factory";
import { useSame } from "@/components/use-same";
import { fleetAccounts } from "@/lib/accounts";
import { fleetAgentsView } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import { pieceTitle, workIn } from "@/lib/factory";
import type { Piece, WorkFilter, WorkLine } from "@/lib/factory";
import { piecesAt, placeIn } from "@/lib/factory-places";
import type { FloorPlace } from "@/lib/factory-places";
import { isTailscaleOnly } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const MOST_ROOMS = 12;

const roomsFor = (
  machines: readonly Machine[],
  agents: readonly FleetAgent[]
) => {
  const own = machines.filter((machine) => !isTailscaleOnly(machine));

  if (own.length <= MOST_ROOMS) {
    return { left: 0, rooms: own };
  }

  const busy = new Set(agents.map(({ machine }) => machine));
  const rooms = own.filter(({ name }) => busy.has(name));

  return { left: own.length - rooms.length, rooms };
};

const lineOf = (lines: readonly WorkLine[], key: string | null) =>
  lines.find(
    ({ helpers, piece }) =>
      piece.key === key || helpers.some((helper) => helper.key === key)
  ) ?? null;

const isBare = ({ at, machine, status }: WorkFilter) =>
  at === null && machine === null && status === null;

/** Whether one of `lines` has the piece with `key`. */
export const isLineOf = (lines: readonly WorkLine[], key: string | null) =>
  lineOf(lines, key) !== null;

/** What the floor shows from near: `place`, or else the piece of `line`, or null for all of it. */
export const nearOf = (
  place: FloorPlace | null,
  line: WorkLine | null,
  pieces: readonly Piece[]
) => {
  if (place !== null) {
    return {
      place,
      count: piecesAt(place, pieces).length,
      name: place.name,
    } satisfies Near;
  }

  return line === null
    ? null
    : ({
        count: null,
        name: pieceTitle(line.piece),
        place: null,
      } satisfies Near);
};

interface Address extends WorkFilter {
  readonly now: number;
  /** The words of the search. */
  readonly query: string;
}

/** All that the Factory page shows of `machines` at an address: the work, what of it is in view, and who waits. */
export const useFactoryView = (
  machines: readonly Machine[],
  { at, machine, now, query, status }: Address
) => {
  const factory = useFactory(machines);
  const { agents, kept, lines, picked } = factory;

  const { left, rooms } = useMemo(
    () => roomsFor(machines, agents),
    [agents, machines]
  );

  const view = useMemo(
    () => fleetAgentsView({ machines }, machine),
    [machine, machines]
  );

  const accounts = useSame(
    useMemo(() => fleetAccounts(machines, now), [machines, now])
  );

  const shownMachine = view.machine;

  const filter = useMemo(
    () => ({ at, status, machine: shownMachine }) satisfies WorkFilter,
    [at, shownMachine, status]
  );

  const isWhole = isBare(filter) && query.trim() === "";

  const found = useMemo(
    () => (isWhole ? lines : workIn(lines, filter, query, kept)),
    [filter, isWhole, kept, lines, query]
  );

  const line = lineOf(lines, picked?.key ?? null);
  const pickedKey = line === null || picked === null ? null : picked.key;
  const current = pickedKey ?? kept.hand;

  const place = useSame(placeIn(filter));

  const waiting = useMemo(() => {
    const byKey = new Map(agents.map((agent) => [agent.key, agent]));

    return kept.queue.flatMap((key) => byKey.get(key) ?? []);
  }, [agents, kept.queue]);

  return {
    ...factory,
    accounts,
    current,
    filter,
    found,
    isWhole,
    left,
    line,
    pickedKey,
    place,
    rooms,
    view,
    waiting,
  };
};
