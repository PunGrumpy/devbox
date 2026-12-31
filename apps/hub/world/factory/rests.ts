import { REST, restsFor } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import type { Piece } from "@/world/town/kit";

const pallet = ({ m }: WorksKit) => {
  for (const layer of [0, 1]) {
    const y = layer * 0.16;

    for (const x of [-0.42, 0, 0.42]) {
      m.box([0.14, 0.09, 0.86], WORKS.pineDark, { at: [x, y + 0.045, 0] });
    }

    for (const z of [-0.33, 0, 0.33]) {
      m.box([1.02, 0.065, 0.25], layer === 0 ? WORKS.pineDark : WORKS.pine, {
        at: [0, y + 0.122, z],
      });
    }
  }
};

const draughts = ({ m }: WorksKit) => {
  m.box([0.46, 0.44, 0.46], WORKS.ochre, { at: [0, 0.22, 0], bevel: 0.02 });
  m.box([0.6, 0.05, 0.6], WORKS.pinePale, { at: [0, 0.465, 0], bevel: 0.01 });

  for (let index = 0; index < 16; index += 1) {
    const [column, row] = [index % 4, Math.floor(index / 4)];

    if ((column + row) % 2 === 0) {
      m.box([0.13, 0.006, 0.13], WORKS.greenDeep, {
        at: [(column - 1.5) * 0.13, 0.493, (row - 1.5) * 0.13],
      });
    }
  }

  for (const [x, z, ink] of [
    [-0.195, -0.195, WORKS.yellow],
    [0.065, -0.065, WORKS.yellow],
    [0.195, 0.195, WORKS.cream],
    [-0.065, 0.065, WORKS.cream],
  ] as const) {
    m.cyl(0.05, 0.035, ink, { at: [x, 0.512, z], sides: 8 });
  }
};

const flask = ({ m }: WorksKit) => {
  m.cyl(0.09, 0.32, WORKS.greenDark, { at: [0, 0.16, 0], sides: 10 });
  m.cyl(0.07, 0.1, WORKS.steel, { at: [0, 0.37, 0], sides: 10 });
};

/** The pallets by the open door where two of a machine rest, with a game and a flask between them. */
export const restPieces = ({ cells, site }: Hall) =>
  cells.flatMap(({ kind, name }, index) => {
    if (kind !== "open") {
      return [];
    }

    const [one, other] = restsFor(site, index);

    if (one === undefined || other === undefined) {
      return [];
    }

    const x = (one.x + other.x) / 2;

    return [
      {
        build: (kit) => {
          shifted(kit, [x, 0, one.z], (own) => {
            own.blot([0, 0], [3, 1.4], 0.4);

            for (const side of [-1, 1]) {
              shifted(own, [side * (REST.side + 0.06), 0, -0.06], pallet);
            }

            shifted(own, [0, 0, 0.1], draughts);

            if (index % 2 === 0) {
              shifted(own, [0.62, REST.high, 0.32], flask);
            }
          });
        },
        d: 1,
        key: `rest:${name}`,
        w: REST.w,
        x: x - REST.w / 2,
        z: one.z - 0.5,
      } satisfies Piece<WorksKit>,
    ];
  });
