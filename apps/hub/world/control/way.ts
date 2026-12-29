import type { Pose, Vec2 } from "@/world/engine/types";

const CELL = 0.3;
const BLOCKED = 26;
const NEAR = 1.5;

/** What one step costs at a point: 1 where nothing stands, and much more where something does. */
export type Costs = (x: number, z: number) => number;

const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** The ways over a floor of `w` by `d`, the shortest round all that stands on it. */
export const waysOver = (w: number, d: number, costs: Costs) => {
  const across = Math.ceil(w / CELL);
  const along = Math.ceil(d / CELL);

  const price = Float32Array.from({ length: across * along }, (_, index) =>
    costs(
      ((index % across) + 0.5) * CELL,
      (Math.floor(index / across) + 0.5) * CELL
    )
  );

  const cellOf = ({ x, z }: Pick<Pose, "x" | "z">) => {
    const column = Math.min(across - 1, Math.max(0, Math.floor(x / CELL)));
    const row = Math.min(along - 1, Math.max(0, Math.floor(z / CELL)));

    return row * across + column;
  };

  const middleOf = (cell: number) =>
    [
      ((cell % across) + 0.5) * CELL,
      (Math.floor(cell / across) + 0.5) * CELL,
    ] satisfies Vec2;

  const isOpen = ([fromX, fromZ]: Vec2, [toX, toZ]: Vec2) => {
    const steps = Math.ceil(Math.hypot(toX - fromX, toZ - fromZ) / 0.12);

    for (let step = 0; step <= steps; step += 1) {
      const part = steps === 0 ? 0 : step / steps;

      const at = {
        x: fromX + (toX - fromX) * part,
        z: fromZ + (toZ - fromZ) * part,
      };

      if ((price[cellOf(at)] ?? BLOCKED) > NEAR) {
        return false;
      }
    }

    return true;
  };

  const cellsBetween = (from: number, to: number) => {
    const cost = new Float32Array(price.length).fill(Number.POSITIVE_INFINITY);
    const came = new Int32Array(price.length).fill(-1);
    const [goalX, goalZ] = middleOf(to);
    const open: { cell: number; rank: number }[] = [{ cell: from, rank: 0 }];

    cost[from] = 0;

    while (open.length > 0) {
      let best = 0;

      for (let index = 1; index < open.length; index += 1) {
        if ((open[index]?.rank ?? 0) < (open[best]?.rank ?? 0)) {
          best = index;
        }
      }

      const [next] = open.splice(best, 1);
      const cell = next?.cell ?? to;

      if (cell === to) {
        break;
      }

      const column = cell % across;
      const row = Math.floor(cell / across);

      for (const [right, down] of AROUND) {
        const [atColumn, atRow] = [column + right, row + down];

        if (
          atColumn < 0 ||
          atRow < 0 ||
          atColumn >= across ||
          atRow >= along
        ) {
          continue;
        }

        const other = atRow * across + atColumn;

        const total =
          (cost[cell] ?? 0) +
          Math.hypot(right, down) * CELL * (price[other] ?? BLOCKED);

        if (total < (cost[other] ?? 0)) {
          const [x, z] = middleOf(other);

          cost[other] = total;
          came[other] = cell;
          open.push({
            cell: other,
            rank: total + Math.hypot(goalX - x, goalZ - z),
          });
        }
      }
    }

    const cells = [to];

    while (cells[0] !== from && came[cells[0] ?? 0] !== -1) {
      cells.unshift(came[cells[0] ?? 0] ?? from);
    }

    return cells;
  };

  return (from: Pose, to: Pose) => {
    const points = [
      [from.x, from.z],
      ...cellsBetween(cellOf(from), cellOf(to))
        .slice(1, -1)
        .map((cell) => middleOf(cell)),
      [to.x, to.z],
    ] satisfies readonly Vec2[];

    const kept: Vec2[] = [points[0] ?? [from.x, from.z]];
    let at = 0;

    while (at < points.length - 1) {
      let next = at + 1;

      for (let far = points.length - 1; far > at + 1; far -= 1) {
        if (isOpen(points[at] ?? [0, 0], points[far] ?? [0, 0])) {
          next = far;
          break;
        }
      }

      kept.push(points[next] ?? [to.x, to.z]);
      at = next;
    }

    return kept;
  };
};
