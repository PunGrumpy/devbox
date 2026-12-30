import type { Vec2 } from "@/world/engine/types";
import { FONTS } from "@/world/factory/fonts";
import { createAtlas } from "@/world/town/atlas";
import type { Draw, Print } from "@/world/town/atlas";
import { dot, line, linesOf, ROUND, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const HIGH = 120;
const TALL = HIGH * 1.3;
const BARE = 14;
const CLEAR = "rgba(255, 255, 255, 0.012)";
const INK = "#26302c";

const paper = (pen: Pen, wide: number, high: number, ink: string) => {
  pen.fillStyle = ink;
  pen.fillRect(-2, -2, wide + 4, high + 4);
};

const within = ({ u0, u1, v0, v1 }: Print, [wide, high]: Vec2) => {
  const across = ((u1 - u0) * BARE) / (wide + BARE * 2);
  const up = ((v1 - v0) * BARE) / (high + BARE * 2);

  return {
    ratio: wide / high,
    u0: u0 + across,
    u1: u1 - across,
    v0: v0 + up,
    v1: v1 - up,
  } satisfies Print;
};

const nose: Draw = (pen, wide, high) => {
  dot(pen, [wide / 2, high * 0.57, 9, 8], "#b9814a");
};

/** What of a face stays the same whatever it does. */
export const MASKS = {
  beard: (pen, wide, high) => {
    nose(pen, wide, high);
    pen.fillStyle = "#8a5a34";
    pen.beginPath();
    pen.moveTo(wide / 2, high * 0.62);
    pen.bezierCurveTo(
      wide * 0.4,
      high * 0.58,
      wide * 0.32,
      high * 0.68,
      wide * 0.27,
      high * 0.66
    );
    pen.bezierCurveTo(
      wide * 0.34,
      high * 0.8,
      wide * 0.44,
      high * 0.76,
      wide / 2,
      high * 0.7
    );
    pen.bezierCurveTo(
      wide * 0.56,
      high * 0.76,
      wide * 0.66,
      high * 0.8,
      wide * 0.73,
      high * 0.66
    );
    pen.bezierCurveTo(
      wide * 0.68,
      high * 0.68,
      wide * 0.6,
      high * 0.58,
      wide / 2,
      high * 0.62
    );
    pen.fill();
  },
  plain: nose,
} satisfies Record<string, Draw>;

export type MaskId = keyof typeof MASKS;

const PICTURES = {
  ask: (pen, wide, high) => {
    paper(pen, wide, high, "#ff1f57");
    write(pen, "?", [wide / 2, high * 0.52], {
      font: FONTS.plate,
      ink: "#fff",
      size: high * 1.02,
    });
  },
  broke: (pen, wide, high) => {
    paper(pen, wide, high, "#e3173f");
    pen.strokeStyle = "#fff";
    pen.lineWidth = wide * 0.16;
    pen.lineCap = "round";

    for (const [from, to] of [
      [0.27, 0.73],
      [0.73, 0.27],
    ] as const) {
      line(pen, [
        [wide * from, high * 0.25],
        [wide * to, high * 0.75],
      ]);
    }
  },
  dial: (pen, wide, high) => {
    const [x, y] = [wide / 2, high / 2];

    paper(pen, wide, high, "#f6f0de");
    pen.strokeStyle = INK;
    pen.lineCap = "round";

    for (let step = 0; step <= 8; step += 1) {
      const angle = Math.PI * (0.75 + (step / 8) * 1.5);
      const [out, inside] = [wide * 0.42, wide * (step % 4 === 0 ? 0.3 : 0.35)];

      pen.lineWidth = step % 4 === 0 ? 7 : 4;
      line(pen, [
        [x + Math.cos(angle) * inside, y + Math.sin(angle) * inside],
        [x + Math.cos(angle) * out, y + Math.sin(angle) * out],
      ]);
    }

    pen.lineWidth = 7;
    line(pen, [
      [x - wide * 0.07, y + high * 0.1],
      [x + wide * 0.17, y - high * 0.2],
    ]);
    dot(pen, [x, y, 9], INK);
  },
  stripes: (pen, wide, high) => {
    paper(pen, wide, high, "#ffc81c");
    pen.fillStyle = INK;

    for (let at = -1; at < wide / high + 1; at += 1) {
      pen.beginPath();
      pen.moveTo(at * high, high + 2);
      pen.lineTo(at * high + high / 2, high + 2);
      pen.lineTo(at * high + high * 1.5, -2);
      pen.lineTo(at * high + high, -2);
      pen.fill();
    }
  },
  tick: (pen, wide, high) => {
    dot(pen, [wide / 2, high / 2, wide / 2 - 2, high / 2 - 2], "#1d7f55");
    pen.strokeStyle = "#fff";
    pen.lineWidth = wide * 0.13;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    line(pen, [
      [wide * 0.28, high * 0.52],
      [wide * 0.44, high * 0.68],
      [wide * 0.74, high * 0.34],
    ]);
  },
  wheel: (pen, wide, high) => {
    const [x, y] = [wide / 2, high / 2];

    pen.strokeStyle = "#fff";
    pen.lineWidth = wide * 0.1;
    pen.beginPath();
    pen.arc(x, y, wide * 0.42, 0, ROUND);
    pen.stroke();
  },
} satisfies Record<string, Draw>;

/** A picture that is on a wall, on a sign or on a thing. */
export type PictureId = keyof typeof PICTURES;

const SIZES = {
  ask: [112, 164],
  broke: [150, 110],
  dial: [128, 128],
  stripes: [256, 48],
  tick: [96, 96],
  wheel: [64, 64],
} satisfies Record<PictureId, readonly [number, number]>;

interface Lettering {
  readonly edge?: number;
  readonly font?: string;
  readonly isOneLine?: boolean;
}

/** What is written and drawn in the factory, beside the marks and faces every town has. */
export const createWorksAtlas = () => {
  const atlas = createAtlas(FONTS.plate, MASKS);
  const probe = document.createElement("canvas").getContext("2d");

  const longest = (lines: readonly string[], font: string) => {
    if (probe === null) {
      return HIGH * 4;
    }

    probe.font = `${HIGH}px ${font}`;

    return Math.max(...lines.map((each) => probe.measureText(each).width));
  };

  return {
    ...atlas,
    letters: (
      text: string,
      { edge = 0, font = FONTS.plate, isOneLine = false }: Lettering = {}
    ) => {
      const lines = isOneLine ? [text] : linesOf(text);
      const size = lines.length > 1 ? HIGH * 0.56 : HIGH;
      const wide = longest(lines, font) * (size / HIGH) + 24;

      const print = atlas.cell(
        `letters:${font}:${text}:${lines.length}:${edge}`,
        wide + BARE * 2,
        TALL + BARE * 2,
        (pen, across, high) => {
          paper(pen, across, high, CLEAR);

          for (const [index, each] of lines.entries()) {
            const off = (index - (lines.length - 1) / 2) * size * 1.08;

            write(pen, each, [across / 2, high * 0.5 + off], {
              font,
              size,
              edge: edge > 0 ? { ink: "#fff", wide: edge * 2 } : undefined,
              ink: "#fff",
            });
          }
        }
      );

      return within(print, [wide, TALL]);
    },
    picture: (id: PictureId) =>
      atlas.cell(`picture:${id}`, SIZES[id][0], SIZES[id][1], PICTURES[id]),
  };
};

export type WorksAtlas = ReturnType<typeof createWorksAtlas>;
