import { SIGN } from "@/world/control/fonts";
import { LAND } from "@/world/control/land";
import { DAY, WORDS } from "@/world/control/words";
import { createAtlas } from "@/world/town/atlas";
import type { Draw } from "@/world/town/atlas";
import { chance } from "@/world/town/kit";
import { dot, line, linesOf, ROUND, sizeFor, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const HIGH = 132;
const INK = "#2b2430";
const CLEAR = "rgba(255, 255, 255, 0.012)";
const MINT = "#7cf2d4";
const AMBER = "#ffb22e";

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

const MUZZLES = {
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

const glasses: Draw = (pen, wide, high) => {
  pen.lineWidth = 8;
  pen.strokeStyle = "#2a3a44";
  pen.fillStyle = "rgba(240, 252, 255, 0.92)";

  for (const x of [wide * 0.27, wide * 0.73]) {
    pen.beginPath();
    pen.ellipse(x, high * 0.42, 32, 32, 0, 0, ROUND);
    pen.fill();
    pen.stroke();
  }

  line(pen, [
    [wide * 0.27 + 30, high * 0.38],
    [wide * 0.73 - 30, high * 0.38],
  ]);
};

export type Muzzle = keyof typeof MUZZLES;

const MASKS = Object.fromEntries(
  Object.entries(MUZZLES).flatMap(([id, draw]) => [
    [id, draw],
    [
      `${id}+glasses`,
      ((pen, wide, high) => {
        draw(pen, wide, high);
        glasses(pen, wide, high);
      }) satisfies Draw,
    ],
  ])
);

/** Where the way of all machines goes over the map: how high at `part` of its width, from 0 to 1. */
export const orbitAt = (part: number) =>
  0.47 + Math.sin(part * ROUND * 1.18 - 0.9) * 0.3;

const map: Draw = (pen, wide, high) => {
  paper(pen, wide, high, "#0b2a34");
  pen.strokeStyle = "rgba(124, 242, 212, 0.14)";
  pen.lineWidth = 2;

  for (let index = 1; index < 12; index += 1) {
    line(pen, [
      [(index * wide) / 12, 0],
      [(index * wide) / 12, high],
    ]);
  }

  for (let index = 1; index < 5; index += 1) {
    line(pen, [
      [0, (index * high) / 5],
      [wide, (index * high) / 5],
    ]);
  }

  for (const [row, spans] of LAND.entries()) {
    const y = ((row + 0.9) / (LAND.length + 0.8)) * high;

    for (const [from, to] of spans) {
      for (let at = Math.ceil(from / 4) * 4; at <= Math.max(to, from + 1); at += 4) {
        const x = ((at + 180) / 360) * wide;
        const by = 0.62 + chance(row * 31 + at) * 0.38;

        dot(pen, [x, y, 5.6], `rgba(108, 226, 200, ${by})`);
      }
    }
  }

  pen.setLineDash([16, 12]);
  pen.lineCap = "round";

  for (const [off, ink, thick] of [
    [0.34, "rgba(255, 178, 46, 0.24)", 4],
    [0, "rgba(255, 190, 70, 0.9)", 6],
  ] as const) {
    pen.strokeStyle = ink;
    pen.lineWidth = thick;
    line(
      pen,
      Array.from({ length: 80 }, (_, index) => {
        const part = index / 79;

        return [part * wide, (1 - orbitAt(part + off)) * high] as const;
      })
    );
  }

  pen.setLineDash([]);
};

const waves: Draw = (pen, wide, high) => {
  paper(pen, wide, high, "#0b2a34");

  for (const [row, ink] of [MINT, AMBER, "#8cd0ff"].entries()) {
    const middle = ((row + 0.5) * high) / 3;

    pen.strokeStyle = "rgba(124, 242, 212, 0.18)";
    pen.lineWidth = 2;
    line(pen, [
      [0, middle + high / 6],
      [wide, middle + high / 6],
    ]);
    pen.strokeStyle = ink;
    pen.lineWidth = 6;
    pen.lineJoin = "round";
    line(
      pen,
      Array.from({ length: 48 }, (_, index) => {
        const beat = index % 16;
        const jump = [0, 0, 0, 0.9, -0.7, 0.2, 0][beat] ?? 0;

        const up =
          row === 0
            ? jump
            : Math.sin(index * (row === 1 ? 0.42 : 0.9)) *
              (row === 1 ? 0.7 : 0.35 + 0.4 * chance(index));

        return [(index / 47) * wide, middle - up * high * 0.13] as const;
      })
    );
  }
};

const bars: Draw = (pen, wide, high) => {
  paper(pen, wide, high, "#0b2a34");

  for (let index = 0; index < 9; index += 1) {
    const up = 2 + Math.floor(chance(index * 3 + 5) * 8);

    for (let at = 0; at < up; at += 1) {
      pen.fillStyle = at > 7 ? AMBER : MINT;
      pen.globalAlpha = 0.55 + at * 0.05;
      pen.fillRect(
        12 + index * ((wide - 20) / 9),
        high - 16 - at * ((high - 28) / 10),
        (wide - 20) / 9 - 7,
        (high - 28) / 10 - 5
      );
    }
  }

  pen.globalAlpha = 1;
};

const radar: Draw = (pen, wide, high) => {
  paper(pen, wide, high, "#0b2a34");
  pen.strokeStyle = "rgba(124, 242, 212, 0.6)";
  pen.lineWidth = 3;

  for (const by of [0.15, 0.29, 0.43]) {
    pen.beginPath();
    pen.arc(wide / 2, high / 2, high * by, 0, ROUND);
    pen.stroke();
  }

  line(pen, [
    [wide / 2, high * 0.06],
    [wide / 2, high * 0.94],
  ]);
  line(pen, [
    [wide / 2 - high * 0.44, high / 2],
    [wide / 2 + high * 0.44, high / 2],
  ]);

  for (const [x, y] of [
    [0.36, 0.3],
    [0.62, 0.42],
    [0.55, 0.72],
  ] as const) {
    dot(pen, [wide * x, high * y, 6], AMBER);
  }
};

const panel =
  (seed: number): Draw =>
  (pen, wide, high) => {
    paper(pen, wide, high, "#ffffff");

    const inks = ["#ffb22e", "#ffe08a", "#7cf2d4", "#fff6e2", "#8cd0ff"];

    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 14; column += 1) {
        const by = chance(seed + row * 37 + column * 11);

        pen.fillStyle =
          by > 0.42 ? (inks[Math.floor(by * 97) % 5] ?? MINT) : "#22414c";
        pen.beginPath();
        pen.roundRect(
          8 + (column * (wide - 12)) / 14,
          8 + (row * (high - 12)) / 3,
          (wide - 12) / 14 - 6,
          (high - 12) / 3 - 6,
          4
        );
        pen.fill();
      }
    }
  };

const flaps: Draw = (pen, wide, high) => {
  paper(pen, wide, high, "#10181d");

  const rows = DAY.length;
  const [tall, gap] = [high / rows, 5];

  const spans = [
    [0, 0.24],
    [0.24, 0.63],
    [0.63, 1],
  ] as const;

  for (const [row, words] of DAY.entries()) {
    for (const [column, [from, to]] of spans.entries()) {
      const x = from * wide + gap;
      const across = (to - from) * wide - gap * 2;
      const y = row * tall + gap;
      const up = tall - gap * 2;

      pen.fillStyle = "#26323a";
      pen.beginPath();
      pen.roundRect(x, y, across, up, 5);
      pen.fill();

      const text = words[column] ?? "";
      const isOff = text === "ยกเลิก" || text === "ล่าช้า";

      write(pen, text, [x + across / 2, y + up * 0.53], {
        font: SIGN,
        ink: column === 2 ? (isOff ? "#ffb22e" : "#7cf2d4") : "#fff3d8",
        size: sizeFor(pen, text, {
          font: SIGN,
          most: up * 0.7,
          wide: across - 14,
        }),
      });
      pen.fillStyle = "rgba(0, 0, 0, 0.55)";
      pen.fillRect(x, y + up / 2 - 1.5, across, 3);
    }
  }
};

const plateOf =
  (text: string, back: string, ink: string): Draw =>
  (pen, wide, high) => {
    paper(pen, wide, high, back);
    write(pen, text, [wide / 2, high * 0.55], {
      font: SIGN,
      ink,
      size: sizeFor(pen, text, {
        font: SIGN,
        most: high * 0.7,
        wide: wide - 20,
      }),
    });
  };

const PICTURES = {
  ask: (pen, wide, high) => {
    paper(pen, wide, high, "#ff1f57");
    write(pen, "?", [wide / 2, high * 0.52], {
      font: SIGN,
      ink: "#fff",
      size: high * 0.98,
    });
  },
  bars,
  board: plateOf(WORDS.board, "#ffb22e", "#17303c"),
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
  cups: plateOf(WORDS.cups, "#fdfaf2", INK),
  flaps,
  map,
  offline: plateOf(WORDS.offline, "#ffe9b0", INK),
  pad: plateOf(WORDS.pad, "#ffb22e", "#17303c"),
  panel1: panel(3),
  panel2: panel(71),
  plate: plateOf(WORDS.plate, "#17303c", "#ffdc9a"),
  press: plateOf(WORDS.press, "#ffb22e", "#17303c"),
  radar,
  review: plateOf(WORDS.review, "#7cf2d4", "#123a44"),
  waves,
} satisfies Record<string, Draw>;

/** A picture that is on a wall, on a sign or on a screen. */
export type PictureId = keyof typeof PICTURES;

const SIZES = {
  ask: [150, 170],
  bars: [240, 170],
  board: [240, 84],
  broke: [150, 110],
  cups: [260, 60],
  flaps: [620, 400],
  map: [1180, 420],
  offline: [240, 70],
  pad: [240, 84],
  panel1: [420, 100],
  panel2: [420, 100],
  plate: [420, 90],
  press: [130, 60],
  radar: [240, 200],
  review: [380, 84],
  waves: [320, 220],
} satisfies Record<PictureId, readonly [number, number]>;

/** What is written and drawn in mission control, beside the marks and faces every town has. */
export const createControlAtlas = () => {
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
    /** Letters with nothing round them. */
    letters: (text: string, isOneLine = false) => {
      const lines = isOneLine ? [text] : linesOf(text);
      const size = lines.length > 1 ? HIGH * 0.56 : HIGH;
      const wide = longest(lines) * (size / HIGH) + 24;

      return atlas.cell(
        `letters:${text}:${lines.length}`,
        wide,
        HIGH * 1.3,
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

export type ControlAtlas = ReturnType<typeof createControlAtlas>;
