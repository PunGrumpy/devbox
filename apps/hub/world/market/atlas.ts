import { FONTS } from "@/world/market/fonts";
import { WORDS } from "@/world/market/words";
import { createAtlas } from "@/world/town/atlas";
import { dot, line, linesOf, ROUND, sizeFor, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const drawDial = (pen: Pen, wide: number) => {
  const middle = wide / 2;

  const at = (angle: number, inward: number) =>
    [
      middle + Math.cos(angle) * (middle - inward),
      middle + Math.sin(angle) * (middle - inward),
    ] as const;

  pen.fillStyle = "#1fa58c";
  pen.fillRect(-3, -3, wide + 6, wide + 6);
  dot(pen, [middle, middle, middle - 1], "#fffdf4");
  pen.strokeStyle = "#20293f";
  pen.lineWidth = 6;
  pen.beginPath();
  pen.arc(middle, middle, middle - 6, 0, ROUND);
  pen.stroke();

  for (let mark = 0; mark < 40; mark += 1) {
    const angle = (mark / 40 - 0.25) * ROUND;
    const isLong = mark % 5 === 0;

    pen.lineWidth = isLong ? 6 : 2.5;
    line(pen, [at(angle, 14), at(angle, isLong ? 34 : 25)]);

    if (isLong) {
      write(pen, String(mark / 5), at(angle, 54), {
        font: FONTS.sign,
        ink: "#20293f",
        size: 34,
      });
    }
  }

  write(pen, WORDS.kilos, [middle, middle + 46], {
    font: FONTS.hand,
    ink: "#20293f",
    size: 24,
  });
};

const CODE = 15;

const drawScan = (pen: Pen, wide: number, high: number) => {
  const step = 130 / CODE;
  let seed = 9;

  const fill = (ink: string, [x, y, size]: readonly number[]) => {
    pen.fillStyle = ink;
    pen.fillRect(
      15 + (x ?? 0) * step,
      62 + (y ?? 0) * step,
      (size ?? 1) * step,
      (size ?? 1) * step
    );
  };

  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, wide, high);
  pen.fillStyle = "#1d4fa3";
  pen.fillRect(0, 0, wide, 46);
  write(pen, WORDS.scan, [wide / 2, 24], {
    font: FONTS.sign,
    ink: "#fff",
    size: 30,
  });

  for (let index = 0; index < CODE * CODE; index += 1) {
    seed = (seed * 16_807) % 2_147_483_647;

    if (seed % 100 > 52) {
      fill("#111", [index % CODE, Math.floor(index / CODE), 1.04]);
    }
  }

  for (const [x, y] of [
    [0, 0],
    [CODE - 5, 0],
    [0, CODE - 5],
  ] as const) {
    fill("#fff", [x - 0.5, y - 0.5, 6]);
    fill("#111", [x, y, 5]);
    fill("#fff", [x + 1, y + 1, 3]);
    fill("#111", [x + 1.6, y + 1.6, 1.8]);
  }
};

/** The signs of the market, beside the marks and faces every town has. */
export const createMarketAtlas = () => {
  const atlas = createAtlas(FONTS.sign);
  const { cell } = atlas;

  return {
    ...atlas,
    ask: () =>
      cell("ask", 260, 224, (own, wide, high) => {
        own.fillStyle = "#ff1f57";
        own.fillRect(0, 0, wide, high);
        write(own, "?", [wide / 2, high * 0.36], {
          font: FONTS.sign,
          ink: "#fff",
          size: 148,
        });
        write(own, WORDS.ask, [wide / 2, high * 0.84], {
          font: FONTS.sign,
          ink: "#ffe9b0",
          size: 46,
        });
      }),
    broke: () =>
      cell("broke", 224, 224, (own, wide, high) => {
        own.fillStyle = "#fff4e2";
        own.fillRect(0, 0, wide, high);
        own.strokeStyle = "#e3173f";
        own.lineWidth = 16;
        own.strokeRect(12, 12, wide - 24, high - 24);
        own.lineWidth = 30;
        own.lineCap = "round";
        line(own, [
          [66, 66],
          [158, 158],
        ]);
        line(own, [
          [158, 66],
          [66, 158],
        ]);
      }),
    dial: () => cell("dial", 256, 256, drawDial),
    gate: (text: string, isOwn: boolean) =>
      cell(`gate:${text}`, 1080, 200, (own, wide, high) => {
        const font = isOwn ? FONTS.brush : FONTS.sign;
        const size = sizeFor(own, text, { font, most: 150, wide: wide - 90 });

        own.fillStyle = "#12234f";
        own.fillRect(0, 0, wide, high);
        write(own, text, [wide / 2, high * 0.53], {
          font,
          size,
          edge: { ink: "#ff8f1f", wide: size * 0.2 },
          ink: "#fff6d8",
        });
      }),
    machine: (name: string, ink: string, isLit: boolean) => {
      const lines = linesOf(name);
      const wide = lines.length > 1 || name.length > 10 ? 620 : 420;

      return cell(
        `machine:${name}:${ink}:${isLit}`,
        wide,
        140,
        (own, _, high) => {
          const size = Math.min(
            ...lines.map((each) =>
              sizeFor(own, each, {
                font: FONTS.sign,
                most: lines.length > 1 ? 58 : 92,
                wide: wide - 40,
              })
            )
          );

          own.fillStyle = isLit ? "#fff6df" : "#b9b4a8";
          own.fillRect(0, 0, wide, high);

          for (const [index, each] of lines.entries()) {
            const off = (index - (lines.length - 1) / 2) * size * 1.12;

            write(own, each, [wide / 2, high / 2 + off], {
              font: FONTS.sign,
              ink: isLit ? ink : "#5b584f",
              size,
            });
          }
        }
      );
    },
    scan: () => cell("scan", 160, 208, drawScan),
  };
};

export type MarketAtlas = ReturnType<typeof createMarketAtlas>;
