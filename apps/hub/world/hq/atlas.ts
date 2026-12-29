import { SIGN } from "@/world/hq/fonts";
import { createAtlas } from "@/world/town/atlas";
import type { Draw } from "@/world/town/atlas";
import { dot, line, linesOf, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const HIGH = 120;
const INK = "#2b2430";
const CLEAR = "rgba(255, 255, 255, 0.012)";

const paper = (pen: Pen, wide: number, high: number, ink: string) => {
  pen.fillStyle = ink;
  pen.fillRect(-2, -2, wide + 4, high + 4);
};

const nose = (pen: Pen, x: number, y: number, large: number, ink: string) => {
  pen.fillStyle = ink;
  pen.beginPath();
  pen.moveTo(x - 11 * large, y - 6 * large);
  pen.quadraticCurveTo(x, y - 11 * large, x + 11 * large, y - 6 * large);
  pen.quadraticCurveTo(x + 7 * large, y + 7 * large, x, y + 8 * large);
  pen.quadraticCurveTo(
    x - 7 * large,
    y + 7 * large,
    x - 11 * large,
    y - 6 * large
  );
  pen.fill();
};

/** What of a face stays the same whatever it does: the snout, the whiskers and the glasses. */
export const MASKS = {
  beak: (pen, wide, high) => {
    for (const x of [wide * 0.27, wide * 0.73]) {
      dot(pen, [x, high * 0.42, 40, 42], "#fff6e2");
    }

    pen.fillStyle = "#f3a62c";
    pen.beginPath();
    pen.moveTo(wide / 2 - 13, high * 0.52);
    pen.lineTo(wide / 2 + 13, high * 0.52);
    pen.lineTo(wide / 2, high * 0.76);
    pen.fill();
  },
  cat: (pen, wide, high) => {
    dot(pen, [wide / 2, high * 0.62, 54, 40], "#5b4038");
    dot(pen, [wide * 0.27, high * 0.42, 27, 30], "#dff1ff");
    dot(pen, [wide * 0.73, high * 0.42, 27, 30], "#dff1ff");
    nose(pen, wide / 2, high * 0.58, 1, "#2b1d1a");
  },
  dog: (pen, wide, high) => {
    dot(pen, [wide / 2, high * 0.7, 44, 36], "#fff3dd");
    nose(pen, wide / 2, high * 0.54, 1.5, INK);
  },
  fox: (pen, wide, high) => {
    for (const x of [wide * 0.2, wide * 0.8]) {
      dot(pen, [x, high * 0.82, 50, 40], "#fff6e8");
    }

    dot(pen, [wide / 2, high * 0.8, 40, 34], "#fff6e8");
    nose(pen, wide / 2, high * 0.55, 1.25, INK);
  },
  plain: (pen, wide, high) => {
    nose(pen, wide / 2, high * 0.56, 0.9, INK);
  },
} satisfies Record<string, Draw>;

export type MaskId = keyof typeof MASKS;

const PICTURES = {
  ask: (pen, wide, high) => {
    paper(pen, wide, high, "#ff1f57");
    write(pen, "?", [wide / 2, high * 0.52], {
      font: SIGN,
      ink: "#fff",
      size: high * 0.98,
    });
  },
  board: (pen, wide, high) => {
    paper(pen, wide, high, "#fbfcfe");
    pen.lineCap = "round";
    pen.lineJoin = "round";
    pen.lineWidth = 5;
    pen.strokeStyle = "#3a78c8";
    pen.strokeRect(20, 22, 54, 34);
    pen.strokeRect(116, 70, 54, 34);
    pen.strokeStyle = "#2f8f62";
    pen.strokeRect(20, 92, 54, 34);
    pen.strokeStyle = "#39404e";
    line(pen, [
      [76, 40],
      [142, 40],
      [142, 66],
    ]);
    line(pen, [
      [114, 88],
      [78, 108],
    ]);
    line(pen, [
      [46, 90],
      [46, 60],
    ]);
    pen.strokeStyle = "#f0a020";
    line(pen, [
      [176, 22],
      [196, 22],
      [196, 120],
      [90, 132],
    ]);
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
} satisfies Record<string, Draw>;

/** A picture that is on a wall, on a sign or on a screen. */
export type PictureId = keyof typeof PICTURES;

const SIZES = {
  ask: [150, 170],
  board: [216, 144],
  broke: [150, 110],
} satisfies Record<PictureId, readonly [number, number]>;

/** What is written and drawn in the headquarters, beside the marks and faces every town has. */
export const createHouseAtlas = () => {
  const atlas = createAtlas(SIGN, MASKS);
  const probe = document.createElement("canvas").getContext("2d");

  const longest = (lines: readonly string[]) => {
    if (probe === null) {
      return HIGH * 4;
    }

    probe.font = `${HIGH}px ${SIGN}`;

    return Math.max(...lines.map((each) => probe.measureText(each).width));
  };

  return {
    ...atlas,
    letters: (text: string, isOneLine = false) => {
      const lines = isOneLine ? [text] : linesOf(text);
      const size = lines.length > 1 ? HIGH * 0.56 : HIGH;
      const wide = longest(lines) * (size / HIGH) + 24;

      return atlas.cell(
        `letters:${text}:${lines.length}`,
        wide,
        HIGH * 1.36,
        (pen, across, high) => {
          paper(pen, across, high, CLEAR);

          for (const [index, each] of lines.entries()) {
            const off = (index - (lines.length - 1) / 2) * size * 1.08;

            write(pen, each, [across / 2, high * 0.53 + off], {
              font: SIGN,
              ink: "#fff",
              size,
            });
          }
        }
      );
    },
    picture: (id: PictureId) =>
      atlas.cell(`picture:${id}`, SIZES[id][0], SIZES[id][1], PICTURES[id]),
  };
};

export type HouseAtlas = ReturnType<typeof createHouseAtlas>;
