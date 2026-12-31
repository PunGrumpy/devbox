import type { Vec2 } from "@/world/engine/types";
import { SIGN } from "@/world/launch/fonts";
import type { Draw } from "@/world/town/atlas";
import { dot, line, ROUND, write } from "@/world/town/pen";
import { createSignAtlas, paper } from "@/world/town/signs";

const INK = "#2b2430";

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

const beard = (ink: string) =>
  ((pen, wide, high) => {
    dot(pen, [wide / 2, high * 0.84, wide * 0.36, high * 0.3], ink);
    dot(pen, [wide / 2, high * 0.72, 30, 20], "#f0c49c");
  }) satisfies Draw;

const freckles: Draw = (pen, wide, high) => {
  for (const [x, y] of [
    [0.12, 0.6],
    [0.18, 0.66],
    [0.24, 0.6],
    [0.76, 0.6],
    [0.82, 0.66],
    [0.88, 0.6],
  ] as const) {
    dot(pen, [wide * x, high * y, 4, 4], "#b87448");
  }
};

const moustache: Draw = (pen, wide, high) => {
  for (const side of [-1, 1]) {
    dot(pen, [wide / 2 + side * 15, high * 0.63, 19, 9], "#5c4030");
  }
};

/** What of a face stays the same whatever it does. */
export const MASKS = {
  beard: beard("#7a5236"),
  greyBeard: beard("#c8ccd0"),
  freckles,
  glasses,
  moustache,
} satisfies Record<string, Draw>;

export type MaskId = keyof typeof MASKS;

const PICTURES = {
  ask: (pen, wide, high) => {
    paper(pen, wide, high, "#ff1f57");
    write(pen, "?", [wide / 2, high * 0.5], {
      font: SIGN,
      ink: "#fff",
      size: high * 1.1,
    });
  },
  broke: (pen, wide, high) => {
    paper(pen, wide, high, "#e3173f");
    pen.strokeStyle = "#fff";
    pen.lineWidth = wide * 0.17;
    pen.lineCap = "round";

    for (const [from, to] of [
      [0.26, 0.74],
      [0.74, 0.26],
    ] as const) {
      line(pen, [
        [wide * from, high * 0.26],
        [wide * to, high * 0.74],
      ]);
    }
  },
  tick: (pen, wide, high) => {
    paper(pen, wide, high, "#f4efe2");
    dot(pen, [wide / 2, high / 2, wide * 0.47, high * 0.47], "#35506e");
    pen.strokeStyle = "#fff";
    pen.lineWidth = wide * 0.13;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    line(pen, [
      [wide * 0.29, high * 0.53],
      [wide * 0.44, high * 0.67],
      [wide * 0.72, high * 0.35],
    ]);
  },
} satisfies Record<string, Draw>;

const SIZES = {
  ask: [112, 150],
  broke: [128, 128],
  tick: [128, 128],
} satisfies Record<keyof typeof PICTURES, Vec2>;

/** What is written and drawn on the launch site, beside the marks and faces every town has. */
export const createPortAtlas = () =>
  createSignAtlas({
    font: SIGN,
    masks: MASKS,
    pictures: PICTURES,
    sizes: SIZES,
  });

export type PortAtlas = ReturnType<typeof createPortAtlas>;
