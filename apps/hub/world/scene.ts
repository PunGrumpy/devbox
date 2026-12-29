import type { FleetAccount } from "@/lib/accounts";
import { appOf, quietReason, TERMINAL, threadKey } from "@/lib/agents";
import { pieceTitle, roomLeft } from "@/lib/factory";
import type { AgentPiece, Piece } from "@/lib/factory";
import { MOST_FLIGHTS, movedOn } from "@/lib/flight";
import type { Machine } from "@/lib/machines";
import type { Folk, Parcel, Room, Scene } from "@/world/engine/types";

/** What the page knows, all of it as the list and the flat floor have it too. */
export interface Facts {
  readonly accounts: readonly FleetAccount[];
  readonly hasBoard: boolean;
  readonly machines: readonly Machine[];
  readonly pieces: readonly Piece[];
}

const kindOf = (machine: Machine) => {
  if (machine.state === "offline") {
    return "off" satisfies Room["kind"];
  }

  return quietReason(machine) === null
    ? ("open" satisfies Room["kind"])
    : ("quiet" satisfies Room["kind"]);
};

const isHelper = (
  { agent: { machine, thread } }: AgentPiece,
  keys: ReadonlySet<string>
) =>
  thread !== null &&
  thread.parent !== null &&
  keys.has(threadKey(machine, thread.parent));

const folkOf = (piece: AgentPiece, keys: ReadonlySet<string>) => {
  const { agent, key, machine, status } = piece;

  return {
    key,
    machine,
    status,
    app: agent.app ?? "",
    host: agent.host ?? TERMINAL,
    isHelper: isHelper(piece, keys),
    project: agent.project ?? "",
    title: pieceTitle(piece),
  } satisfies Folk;
};

const changedAt = (piece: Piece) =>
  piece.kind === "agent" ? Date.parse(piece.agent.updatedAt ?? "") || 0 : 0;

const parcelsOf = (pieces: readonly Piece[]) =>
  pieces
    .toSorted((one, other) => changedAt(one) - changedAt(other))
    .flatMap((piece) => {
      const { at, key, machine } = piece;

      return at === "agent"
        ? []
        : [
            {
              at,
              key,
              machine,
              project:
                piece.kind === "agent"
                  ? (piece.agent.project ?? "")
                  : piece.task.channel,
              title: pieceTitle(piece),
            } satisfies Parcel,
          ];
    });

/**
 * The scene of a world from what the page knows: a room for each machine, somebody for each agent, and
 * a parcel for each piece of work that is on a Board, in a pull request or merged, the oldest first.
 */
export const sceneOf = ({ accounts, hasBoard, machines, pieces }: Facts) => {
  const byMachine = Map.groupBy(accounts, ({ machine }) => machine);
  const keys = new Set(pieces.map(({ key }) => key));

  return {
    hasBoard,
    folks: pieces.flatMap((piece) =>
      piece.kind === "agent" ? [folkOf(piece, keys)] : []
    ),
    parcels: parcelsOf(pieces),
    rooms: machines.map((machine) => ({
      accounts: (byMachine.get(machine.name) ?? []).map((each) => ({
        app: appOf(each.account.driver),
        isSignedOut: each.standing === "signed-out",
        left: roomLeft(each),
      })),
      kind: kindOf(machine),
      name: machine.name,
    })),
  } satisfies Scene;
};

const stoodAt = ({ at, key, machine }: Piece) => ({
  key,
  place: at === "agent" ? machine : at,
});

/**
 * Who walks between two reports: those whose work stands at another station now, and those who are new.
 * When more change at once than an eye follows, nobody walks, as nothing flies over the flat floor.
 */
export const walksOf = (before: readonly Piece[], now: readonly Piece[]) => {
  const had = new Set(before.map(({ key }) => key));

  const walks = [
    ...movedOn(before.map(stoodAt), now.map(stoodAt)).map(({ to }) => to.key),
    ...now.flatMap(({ key }) => (had.has(key) ? [] : [key])),
  ];

  return new Set(walks.length > MOST_FLIGHTS ? [] : walks);
};
