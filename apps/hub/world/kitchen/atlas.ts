import type { Vec2 } from "@/world/engine/types";
import { SIGN } from "@/world/kitchen/fonts";
import { WORDS } from "@/world/kitchen/words";
import type { Draw } from "@/world/town/atlas";
import { dot, line, ROUND, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";
import { createSignAtlas, paper } from "@/world/town/signs";

const INK = "#2b2430";
const BLUE = "#3a6a88";

const glasses: Draw = (pen, wide, high) => {
  const y = high * 0.42;

  pen.strokeStyle = INK;
  pen.lineWidth = 7;

  for (const x of [wide * 0.27, wide * 0.73]) {
    pen.fillStyle = "rgba(255, 255, 255, 0.4)";
    pen.beginPath();
    pen.arc(x, y, 33, 0, ROUND);
    pen.fill();
    pen.stroke();
  }

  line(pen, [
    [wide * 0.27 + 33, y - 4],
    [wide * 0.73 - 33, y - 4],
  ]);
};

const moustache: Draw = (pen, wide, high) => {
  for (const side of [-1, 1]) {
    dot(pen, [wide / 2 + side * 15, high * 0.63, 19, 9], "#5c4030");
  }
};

const freckles: Draw = (pen, wide, high) => {
  for (const [x, y] of [
    [0.12, 0.6],
    [0.18, 0.66],
    [0.24, 0.6],
    [0.76, 0.6],
    [0.82, 0.66],
    [0.88, 0.6],
  ] as const) {
    dot(pen, [wide * x, high * y, 4, 4], "#a8804c");
  }
};

/** What of a face stays the same whatever it does. */
export const MASKS = {
  freckles,
  glasses,
  moustache,
} satisfies Record<string, Draw>;

export type MaskId = keyof typeof MASKS;

const tiled = (columns: number, rows: number, own: Draw) =>
  ((pen, wide, high) => {
    paper(pen, wide, high, "#9fb6c0");

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        pen.save();
        pen.translate((column * wide) / columns, (row * high) / rows);
        own(pen, wide / columns, high / rows);
        pen.restore();
      }
    }
  }) satisfies Draw;

const plain = ((pen, wide, high) => {
  pen.fillStyle = "#f3f1e8";
  pen.fillRect(1.5, 1.5, wide - 3, high - 3);
}) satisfies Draw;

const glazed = ((pen, wide, high) => {
  pen.fillStyle = "#3a7490";
  pen.fillRect(1.5, 1.5, wide - 3, high - 3);
  pen.fillStyle = "#4a88a4";
  pen.fillRect(4, 4, wide - 8, high * 0.2);
}) satisfies Draw;

const flower: Draw = (pen, wide, high) => {
  plain(pen, wide, high);

  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const) {
    dot(pen, [x * wide, y * high, wide * 0.3, high * 0.3], "#7ea6ba");
  }

  for (const [x, y] of [
    [0.5, 0.3],
    [0.7, 0.5],
    [0.5, 0.7],
    [0.3, 0.5],
  ] as const) {
    dot(pen, [x * wide, y * high, wide * 0.13, high * 0.13], BLUE);
  }

  dot(pen, [wide / 2, high / 2, wide * 0.08, high * 0.08], "#e0a438");
};

const rooster = (pen: Pen, wide: number, high: number) => {
  const at = (x: number, y: number) => [x * wide, y * high] as const;

  pen.fillStyle = BLUE;
  pen.beginPath();
  pen.moveTo(...at(0.16, 0.3));
  pen.quadraticCurveTo(...at(0.3, 0.92), ...at(0.56, 0.84));
  pen.quadraticCurveTo(...at(0.86, 0.76), ...at(0.76, 0.24));
  pen.quadraticCurveTo(...at(0.64, 0.12), ...at(0.6, 0.3));
  pen.quadraticCurveTo(...at(0.58, 0.5), ...at(0.42, 0.48));
  pen.quadraticCurveTo(...at(0.36, 0.1), ...at(0.06, 0.14));
  pen.quadraticCurveTo(...at(0.02, 0.4), ...at(0.2, 0.54));
  pen.fill();
  pen.strokeStyle = BLUE;
  pen.lineWidth = wide * 0.035;
  pen.lineCap = "round";
  line(pen, [at(0.5, 0.82), at(0.48, 0.97), at(0.56, 0.97)]);
  line(pen, [at(0.62, 0.8), at(0.64, 0.95), at(0.72, 0.95)]);

  for (const [x, y] of [
    [0.64, 0.14],
    [0.7, 0.11],
    [0.76, 0.14],
  ] as const) {
    dot(pen, [...at(x, y), wide * 0.045, high * 0.05], "#e0932c");
  }

  pen.fillStyle = "#e0932c";
  pen.beginPath();
  pen.moveTo(...at(0.77, 0.22));
  pen.lineTo(...at(0.9, 0.28));
  pen.lineTo(...at(0.77, 0.32));
  pen.fill();
  dot(pen, [...at(0.71, 0.24), wide * 0.02, high * 0.02], "#fff");
};

const PICTURES = {
  ask: (pen, wide, high) => {
    paper(pen, wide, high, "#ff1f57");
    write(pen, "?", [wide / 2, high * 0.5], {
      font: SIGN,
      ink: "#fff",
      size: high * 1.08,
    });
  },
  broke: (pen, wide, high) => {
    paper(pen, wide, high, "#e3173f");
    pen.strokeStyle = "#fff";
    pen.lineWidth = wide * 0.17;
    pen.lineCap = "round";

    for (const [from, to] of [
      [0.24, 0.76],
      [0.76, 0.24],
    ] as const) {
      line(pen, [
        [wide * from, high * 0.24],
        [wide * to, high * 0.76],
      ]);
    }
  },
  calendar: (pen, wide, high) => {
    paper(pen, wide, high, "#fbf8ee");
    pen.fillStyle = BLUE;
    pen.fillRect(-2, -2, wide + 4, high * 0.42);
    dot(pen, [wide * 0.5, high * 0.24, wide * 0.15, high * 0.12], "#f4c858");
    pen.fillStyle = "#7ea6ba";
    pen.fillRect(-2, high * 0.32, wide + 4, high * 0.1);

    for (let day = 0; day < 28; day += 1) {
      pen.fillStyle = "#8c8478";
      pen.fillRect(
        wide * (0.1 + (day % 7) * 0.12),
        high * (0.52 + Math.floor(day / 7) * 0.11),
        wide * 0.06,
        high * 0.045
      );
    }
  },
  dishes: (pen, wide, high) => {
    paper(pen, wide, high, "#2f5a50");

    for (const [index, dish] of WORDS.dishes.entries()) {
      write(pen, dish, [wide / 2, high * (0.15 + index * 0.235)], {
        font: SIGN,
        ink: index % 2 === 0 ? "#fdf3d8" : "#ffd468",
        size: high * 0.17,
      });
    }
  },
  flowers: tiled(8, 5, flower),
  rooster: (pen, wide, high) => {
    rooster(pen, wide, high);
  },
  tick: (pen, wide, high) => {
    paper(pen, wide, high, "#fbf8ee");
    pen.strokeStyle = "#1d7f55";
    pen.lineWidth = wide * 0.13;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    line(pen, [
      [wide * 0.26, high * 0.53],
      [wide * 0.43, high * 0.7],
      [wide * 0.76, high * 0.32],
    ]);
  },
  tiles: tiled(16, 2, glazed),
} satisfies Record<string, Draw>;

const SIZES = {
  ask: [112, 150],
  broke: [128, 128],
  calendar: [112, 160],
  dishes: [340, 260],
  flowers: [320, 200],
  rooster: [200, 170],
  tick: [96, 96],
  tiles: [512, 64],
} satisfies Record<keyof typeof PICTURES, Vec2>;

/** What is written and drawn in the restaurant, beside the marks and faces every town has. */
export const createHouseAtlas = () =>
  createSignAtlas({
    font: SIGN,
    masks: MASKS,
    pictures: PICTURES,
    sizes: SIZES,
  });

export type HouseAtlas = ReturnType<typeof createHouseAtlas>;
