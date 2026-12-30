import type { Anchor, Box, Place, Sign, Vec3 } from "@/world/engine/types";
import type { Ground, Lot, Patch } from "@/world/town/plan";

const round = ({ d, w, x, z }: Patch, high: number) =>
  ({
    max: [x + w / 2 + 0.4, high, z + d / 2 + 0.6],
    min: [x - w / 2 - 0.4, 0, z - d / 2 - 0.4],
  }) satisfies Box;

/** The front of a sign, by its middle. */
export const plate = (
  [x, y, z]: Vec3,
  { high, wide }: { readonly high: number; readonly wide: number }
) =>
  ({
    max: [x + wide / 2, y + high / 2, z],
    min: [x - wide / 2, y - high / 2, z],
  }) satisfies Box;

type Anchors<Of> = (of: Of) => readonly Anchor[];

/** Where the names of a town may stand, and how high what they name is. */
export interface Named {
  readonly board: Anchors<Patch>;
  readonly lot: Anchors<Lot>;
  readonly merged: Anchors<Ground>;
  readonly requests: Anchors<Ground>;
  readonly sign: (lot: Lot) => Sign;
  readonly tall: {
    readonly board: number;
    readonly merged: number;
    readonly open: number;
    readonly requests: number;
    readonly road: number;
    readonly shut: number;
  };
}

/** What a person can point at in a town: each machine, and each station it has. */
export const placesWith =
  ({ board: overBoard, lot: overLot, merged, requests, sign, tall }: Named) =>
  (town: Ground) => {
    const { bay, board, lots, scale, shelves, slips } = town;

    const [left, right] = [scale, shelves].toSorted(
      (one, other) => one.x - other.x
    );

    const from = (left?.x ?? 0) - (left?.w ?? 0) / 2;
    const until = (right?.x ?? 0) + (right?.w ?? 0) / 2;

    return [
      ...lots.map(
        (lot) =>
          ({
            anchors: overLot(lot),
            box: {
              max: [
                lot.x + lot.w,
                lot.standing === "open" ? tall.open : tall.shut,
                lot.z + lot.d + 0.5,
              ],
              min: [lot.x, 0, lot.z - 0.2],
            },
            id: `machine:${lot.room.name}`,
            sign: sign(lot),
          }) satisfies Place
      ),
      ...(board === null
        ? []
        : [
            {
              anchors: overBoard(board),
              box: round(board, tall.board),
              id: "board",
            } satisfies Place,
          ]),
      {
        anchors: merged(town),
        box: {
          max: [
            Math.max(bay.x + bay.w / 2, slips.x + slips.w / 2) + 0.3,
            tall.merged,
            bay.z + bay.d / 2,
          ],
          min: [
            Math.min(bay.x - bay.w / 2, slips.x - slips.w / 2),
            tall.road,
            slips.z - 0.4,
          ],
        },
        id: "merged",
      } satisfies Place,
      {
        anchors: requests(town),
        box: round(
          { ...shelves, w: until - from, x: (from + until) / 2 },
          tall.requests
        ),
        id: "pull-request",
      } satisfies Place,
    ];
  };
