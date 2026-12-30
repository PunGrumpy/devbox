import type { Piece, WorkFilter } from "@/lib/factory";
import type { Machine } from "@/lib/machines";
import { STATION_LABEL } from "@/lib/stations";
import type { Station } from "@/lib/stations";

/** One place of the floor: a machine's own, or a station that all of them share. */
export interface FloorPlace {
  readonly at: Station | null;
  /** By this the world and the address name the same place. */
  readonly id: string;
  readonly machine: string | null;
  readonly name: string;
}

/** What stands before the name of a machine in the id of its place. */
export const MACHINE = "machine:";

const machinePlace = (name: string) =>
  ({
    name,
    at: null,
    id: `${MACHINE}${name}`,
    machine: name,
  }) satisfies FloorPlace;

const stationPlace = (at: Station) =>
  ({
    at,
    id: at,
    machine: null,
    name: STATION_LABEL[at],
  }) satisfies FloorPlace;

/** The places on the floor of `machines`, in the order a person goes through them. */
export const placesOn = (machines: readonly Machine[], hasBoard: boolean) => [
  ...machines.map(({ name }) => machinePlace(name)),
  ...(hasBoard ? [stationPlace("board")] : []),
  stationPlace("pull-request"),
  stationPlace("merged"),
];

/** The one place that `filter` narrows the page to, or null where it does not name just that. */
export const placeIn = ({ at, machine, status }: WorkFilter) => {
  if (status !== null || (at === null) === (machine === null)) {
    return null;
  }

  return at === null ? machinePlace(machine ?? "") : stationPlace(at);
};

/** The pieces of work at `place`, the same ones that the list has at its address. */
export const piecesAt = (
  { at, machine }: FloorPlace,
  pieces: readonly Piece[]
) =>
  pieces.filter((piece) =>
    machine === null ? piece.at === at : piece.machine === machine
  );

/** The place before `place` and the one after it, round the floor, or null where it is not on it. */
export const besidePlace = (place: FloorPlace, all: readonly FloorPlace[]) => {
  const at = all.findIndex(({ id }) => id === place.id);
  const before = all.at(at - 1);
  const after = all[(at + 1) % all.length];

  return at === -1 || before === undefined || after === undefined
    ? null
    : { after, before, nth: at + 1, of: all.length };
};
