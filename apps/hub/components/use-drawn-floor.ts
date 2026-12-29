import { useState } from "react";

import { needsYou } from "@/lib/agents";
import type { Piece } from "@/lib/factory";
import { floorOf } from "@/lib/floor";
import type { Floor, FloorPiece } from "@/lib/floor";

const rankOf = (piece: Piece, current: string | null) => {
  if (piece.kind === "task") {
    return 1;
  }

  if (piece.key === current || needsYou(piece.agent)) {
    return 0;
  }

  return piece.status === "working" || piece.status === "done" ? 1 : 2;
};

const floorPiece = (piece: Piece, current: string | null) =>
  ({
    app: piece.kind === "agent" ? piece.agent.host : null,
    at: piece.at,
    key: piece.key,
    machine: piece.machine,
    rank: rankOf(piece, current),
  }) satisfies FloorPiece;

type FloorInput = Omit<Parameters<typeof floorOf>[0], "before">;

const LARGEST = 1.7;
const FEW_ROOMS = 4;

const scaleFor = (input: FloorInput, tall: number) => {
  const { machines, width } = input;

  let k = Math.min(
    LARGEST,
    Math.max(1, width / (machines.length <= FEW_ROOMS ? 556 : 740))
  );

  while (
    k > 1 &&
    floorOf({ ...input, before: null, width: width / k }).h * k > tall
  ) {
    k = Math.max(1, k - 0.04);
  }

  return k;
};

/** The floor as it stands, and how many times larger than its own pixels it is drawn. */
export interface DrawnFloor {
  readonly floor: Floor;
  readonly k: number;
}

interface Kept extends DrawnFloor {
  readonly sign: string;
  readonly size: string;
}

const drawn = (before: Kept | null, input: FloorInput, tall: number) => {
  const sign = JSON.stringify([input, tall]);

  if (before?.sign === sign) {
    return before;
  }

  const size = JSON.stringify([
    input.width,
    tall,
    input.machines.length,
    input.hasBoard,
  ]);

  const k = before?.size === size ? before.k : scaleFor(input, tall);

  return {
    k,
    sign,
    size,
    floor: floorOf({
      ...input,
      before: before?.floor ?? null,
      width: input.width / k,
    }),
  } satisfies Kept;
};

interface Room extends Omit<FloorInput, "pieces"> {
  /** The piece that has to be seen, whatever else has no place. */
  readonly current: string | null;
  readonly pieces: readonly Piece[];
  /** How much height there is for it. */
  readonly tall: number;
}

/**
 * The floor for the work there is, as large as the window holds, or null while `room` is. Its size is
 * set once for a window, so work that moves never resizes it, and what stands on it keeps its place.
 */
export const useDrawnFloor = (room: Room | null) => {
  const [before, setBefore] = useState<Kept | null>(null);

  if (room === null) {
    return null;
  }

  const { current, pieces, tall, ...input } = room;

  const next = drawn(
    before,
    { ...input, pieces: pieces.map((piece) => floorPiece(piece, current)) },
    tall
  );

  if (next !== before) {
    setBefore(next);
  }

  return next satisfies DrawnFloor;
};
