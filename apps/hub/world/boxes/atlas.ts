import { HAND } from "@/world/boxes/fonts";
import { createAtlas } from "@/world/town/atlas";
import { cssOf, mix, shade } from "@/world/town/ink";
import { dot, line, linesOf, ROUND, sizeFor, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const INK = "#fff";

const PRINTS = {
  care: (pen) => {
    pen.beginPath();
    pen.moveTo(24, 10);
    pen.lineTo(72, 10);
    pen.quadraticCurveTo(70, 48, 52, 52);
    pen.lineTo(52, 74);
    pen.lineTo(66, 84);
    pen.lineTo(30, 84);
    pen.lineTo(44, 74);
    pen.lineTo(44, 52);
    pen.quadraticCurveTo(26, 48, 24, 10);
    pen.fill();
  },
  dry: (pen) => {
    pen.beginPath();
    pen.arc(48, 46, 34, Math.PI, 0);
    pen.closePath();
    pen.fill();
    line(pen, [
      [48, 44],
      [48, 80],
    ]);
    pen.beginPath();
    pen.arc(56, 80, 8, 0, Math.PI);
    pen.stroke();
  },
  up: (pen) => {
    for (const x of [28, 68]) {
      line(pen, [
        [x, 72],
        [x, 18],
      ]);
      line(pen, [
        [x - 15, 36],
        [x, 16],
        [x + 15, 36],
      ]);
    }

    line(pen, [
      [12, 86],
      [84, 86],
    ]);
  },
} satisfies Record<string, (pen: Pen) => void>;

/** What a box is printed with, so that whoever carries it knows. */
export type PrintId = keyof typeof PRINTS;

const NOTES = ["#f8c93c", "#7cc8a4", "#fbf7ee", "#8dc4ee"] as const;

const sheetOf = (pen: Pen, wide: number, high: number, kind: number) => {
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.lineWidth = 5;

  if (kind === 0) {
    pen.fillStyle = "#2c5f96";
    pen.fillRect(0, 0, wide, high);
    pen.strokeStyle = "#dcecf5";

    for (const [x, y, w, h] of [
      [86, 60, 60, 56],
      [146, 60, 40, 56],
      [30, 60, 56, 56],
      [86, 18, 60, 42],
      [86, 116, 60, 42],
    ] as const) {
      pen.strokeRect(x, y, w, h);
    }
  } else if (kind === 1) {
    pen.fillStyle = "#fbf7ee";
    pen.fillRect(0, 0, wide, high);
    pen.fillStyle = "#f8c93c";
    pen.fillRect(0, 0, wide, 42);
    write(pen, "days dry", [wide / 2, 23], {
      font: HAND,
      ink: "#2a2521",
      size: 26,
    });
    write(pen, "128", [wide / 2, 112], {
      font: HAND,
      ink: "#2a2521",
      size: 84,
    });
  } else {
    pen.fillStyle = "#8fd0ae";
    pen.fillRect(0, 0, wide, high);
    write(pen, "think", [wide / 2, 62], {
      font: HAND,
      ink: "#2a2521",
      size: 50,
    });
    write(pen, "inside it", [wide / 2, 124], {
      font: HAND,
      ink: "#2a2521",
      size: 42,
    });
  }
};

/** What is written and printed in Box works, beside the marks and faces every town has. */
export const createBoxAtlas = () => {
  const atlas = createAtlas(HAND);
  const { cell } = atlas;

  return {
    ...atlas,
    ask: () =>
      cell("ask", 260, 224, (own, wide, high) => {
        own.fillStyle = "#ff1f57";
        own.fillRect(0, 0, wide, high);
        write(own, "?", [wide / 2, high * 0.52], {
          font: HAND,
          ink: "#fff",
          size: 208,
        });
      }),
    broke: () =>
      cell("broke", 224, 224, (own, wide, high) => {
        own.fillStyle = "#e3173f";
        own.fillRect(0, 0, wide, high);
        own.strokeStyle = "#fff";
        own.lineWidth = 34;
        own.lineCap = "round";
        line(own, [
          [60, 60],
          [164, 164],
        ]);
        line(own, [
          [164, 60],
          [60, 164],
        ]);
      }),
    cork: (back: number) =>
      cell(`cork:${back}`, 420, 190, (own, wide, high) => {
        own.fillStyle = cssOf(back);
        own.fillRect(0, 0, wide, high);

        for (let index = 0; index < 160; index += 1) {
          dot(
            own,
            [(index * 73.7) % wide, (index * 41.3) % high, 2.2],
            cssOf(shade(back, index % 2 === 0 ? 0.86 : 1.1))
          );
        }

        for (let index = 0; index < 6; index += 1) {
          const x = 22 + index * 64;

          own.save();
          own.translate(x + 26, 132 + (index % 2) * 10);
          own.rotate((((index * 5) % 7) - 3) * 0.035);
          own.fillStyle = NOTES[index % NOTES.length] ?? INK;
          own.fillRect(-26, -26, 52, 52);
          own.strokeStyle = "#2a252188";
          own.lineWidth = 4;
          line(own, [
            [-16, -8],
            [14, -8],
          ]);
          line(own, [
            [-16, 6],
            [4, 6],
          ]);
          own.restore();
        }
      }),
    edge: (back: number, ink: number) =>
      cell(`edge:${back}`, 512, 40, (own, wide, high) => {
        own.fillStyle = cssOf(back);
        own.fillRect(0, 0, wide, high);
        own.strokeStyle = cssOf(ink);
        own.lineWidth = 6;
        own.beginPath();

        for (let x = -2; x <= wide + 2; x += 2) {
          const y = high / 2 + Math.sin((x / 32) * ROUND) * (high / 2 - 7);

          if (x < 0) {
            own.moveTo(x, y);
          } else {
            own.lineTo(x, y);
          }
        }

        own.stroke();
        own.fillStyle = cssOf(mix(back, ink, 0.4));
        own.fillRect(0, 0, wide, 5);
        own.fillRect(0, high - 5, wide, 5);
      }),
    print: (id: PrintId, ink: number, back: number) =>
      cell(`print:${id}:${ink}:${back}`, 64, 64, (own) => {
        own.scale(2 / 3, 2 / 3);
        own.fillStyle = cssOf(back);
        own.fillRect(-2, -2, 100, 100);
        own.fillStyle = cssOf(ink);
        own.strokeStyle = cssOf(ink);
        own.lineWidth = 9;
        own.lineCap = "round";
        own.lineJoin = "round";
        PRINTS[id](own);
      }),
    ring: (back: number, ink: number) =>
      cell(`ring:${back}`, 256, 256, (own) => {
        own.fillStyle = cssOf(back);
        own.fillRect(0, 0, 256, 256);
        own.strokeStyle = cssOf(ink);
        own.lineWidth = 12;
        own.beginPath();
        own.arc(128, 128, 112, 0, ROUND);
        own.stroke();
        own.setLineDash([26, 18]);
        own.beginPath();
        own.arc(128, 128, 84, 0, ROUND);
        own.stroke();
      }),
    sheet: (kind: number) =>
      cell(`sheet:${kind}`, 216, 176, (own, wide, high) => {
        sheetOf(own, wide, high, kind);
      }),
    words: (
      text: string,
      {
        back,
        ink,
        high = 140,
        most = high * 0.74,
        wide = 620,
      }: {
        readonly back: number;
        readonly high?: number;
        readonly ink: number;
        readonly most?: number;
        readonly wide?: number;
      }
    ) =>
      cell(`words:${text}:${back}:${ink}:${wide}`, wide, high, (own) => {
        const lines = linesOf(text);

        const size = Math.min(
          ...lines.map((each) =>
            sizeFor(own, each, {
              font: HAND,
              most: lines.length > 1 ? Math.min(high * 0.44, most) : most,
              wide: wide - 24,
            })
          )
        );

        own.fillStyle = cssOf(back);
        own.fillRect(-2, -2, wide + 4, high + 4);

        for (const [index, each] of lines.entries()) {
          const off = (index - (lines.length - 1) / 2) * size * 1.06;

          write(own, each, [wide / 2, high / 2 + off], {
            font: HAND,
            ink: cssOf(ink),
            size,
          });
        }
      }),
  };
};

export type BoxAtlas = ReturnType<typeof createBoxAtlas>;
