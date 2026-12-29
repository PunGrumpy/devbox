import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from "three";

import { markOf, monogramOf } from "@/lib/marks";
import { drawFace } from "@/world/market/faces";
import type { Face } from "@/world/market/faces";
import { FONTS } from "@/world/market/fonts";
import type { Cell } from "@/world/market/mesher";
import { dot, line, linesOf, ROUND, sizeFor, write } from "@/world/market/pen";
import type { Pen } from "@/world/market/pen";
import { WORDS } from "@/world/market/words";

const SIZE = 2048;
const APART = 4;
const SIGN_INK = "#1f2438";

type Draw = (pen: Pen, wide: number, high: number) => void;

/** A part of the picture with how much wider than high it is. */
export interface Print extends Cell {
  readonly ratio: number;
}

const drawMark = (pen: Pen, id: string, wide: number, high: number) => {
  const mark = id === "terminal" ? null : markOf(id);

  if (id === "terminal") {
    pen.strokeStyle = "#fff";
    pen.lineWidth = 11;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    line(pen, [
      [18, 26],
      [42, 48],
      [18, 70],
    ]);
    line(pen, [
      [52, 72],
      [80, 72],
    ]);

    return;
  }

  if (mark === null) {
    write(pen, monogramOf(id), [wide / 2, high / 2], {
      font: FONTS.sign,
      ink: "#fff",
      size: 64,
    });

    return;
  }

  const [x = 0, y = 0, w = 1, h = 1] = mark.viewBox.split(" ").map(Number);
  const size = Math.min((wide - 6) / w, (high - 6) / h);

  pen.save();
  pen.translate(wide / 2 - (w * size) / 2, high / 2 - (h * size) / 2);
  pen.scale(size, size);
  pen.translate(-x, -y);

  for (const step of (mark.transform ?? "").split(")")) {
    const [name = "", list = ""] = step.trim().split("(");
    const [first = 0, second] = list.split(/[ ,]+/u).map(Number);

    if (name === "translate") {
      pen.translate(first, second ?? 0);
    } else if (name === "scale") {
      pen.scale(first, second ?? first);
    } else if (name === "rotate") {
      pen.rotate((first * Math.PI) / 180);
    }
  }

  const path = new Path2D(mark.path);

  pen.fillStyle = "#fff";
  pen.clip(path, mark.fillRule ?? "nonzero");
  pen.fillRect(x, y, w, h);
  pen.restore();
};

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

/** How a card with words on it looks. */
export interface Card {
  readonly back: string;
  readonly font?: string;
  readonly high: number;
  readonly ink: string;
  readonly line?: string;
  readonly size?: number;
  readonly under?: string;
  readonly wide: number;
}

/**
 * One picture that holds every sign, mark and face, so that all of them are one texture. Each is drawn
 * the first time it is asked for. `keep` is for once all is drawn that never changes. `forget` drops
 * what came after that where the picture is filling up, such as the names of machines that are gone. It is
 * for just before the market is built again.
 */
export const createAtlas = () => {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");

  if (pen === null) {
    throw new Error("This browser has no canvas to write the signs on.");
  }

  canvas.width = SIZE;
  canvas.height = SIZE;

  const texture = new CanvasTexture(canvas);

  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;

  const prints = new Map<string, Print>();
  let kept: ReadonlyMap<string, Print> = new Map();
  let from = 0;
  let x = 0;
  let y = 0;
  let row = 0;

  const cell = (key: string, wide: number, high: number, draw: Draw) => {
    const had = prints.get(key);

    if (had !== undefined) {
      return had;
    }

    if (x + wide + APART * 2 > SIZE) {
      x = 0;
      y += row;
      row = 0;
    }

    const isFull = y + high + APART * 2 > SIZE;
    const left = isFull ? 0 : x + APART;
    const over = isFull ? 0 : y + APART;

    if (!isFull) {
      pen.save();
      pen.translate(left, over);
      draw(pen, wide, high);
      pen.restore();
      x += wide + APART * 2;
      row = Math.max(row, high + APART * 2);
      texture.needsUpdate = true;
    }

    const print = {
      ratio: wide / high,
      u0: left / SIZE,
      u1: (left + (isFull ? 1 : wide)) / SIZE,
      v0: 1 - (over + (isFull ? 1 : high)) / SIZE,
      v1: 1 - over / SIZE,
    } satisfies Print;

    prints.set(key, print);

    return print;
  };

  const blank = () =>
    cell("white", 16, 16, (own) => {
      own.fillStyle = "#fff";
      own.fillRect(-APART, -APART, 16 + APART * 2, 16 + APART * 2);
    });

  const { u0, u1, v0, v1 } = blank();

  const mark = (id: string) =>
    cell(`mark:${id}`, 96, 96, (own, wide, high) => {
      drawMark(own, id, wide, high);
    });

  return {
    canvas,
    mark,
    texture,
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
    card: (key: string, text: string, card: Card) =>
      cell(`card:${key}:${text}`, card.wide, card.high, (own, wide, high) => {
        const { back, font = FONTS.sign, ink, size = high * 0.62 } = card;
        const { line: border, under } = card;

        own.fillStyle = back;
        own.fillRect(0, 0, wide, high);

        if (border !== undefined) {
          own.strokeStyle = border;
          own.lineWidth = 5;
          own.strokeRect(7, 7, wide - 14, high - 14);
        }

        const middle = high * (under === undefined ? 0.53 : 0.4);

        write(own, text, [wide / 2, middle], {
          font,
          ink,
          size: sizeFor(own, text, { font, most: size, wide: wide - 30 }),
        });

        if (under !== undefined) {
          write(own, under, [wide / 2, high * 0.79], {
            font,
            ink,
            size: sizeFor(own, under, {
              font,
              most: high * 0.24,
              wide: wide - 30,
            }),
          });
        }
      }),
    dial: () => cell("dial", 256, 256, drawDial),
    dispose: () => {
      texture.dispose();
    },
    face: (face: Face, isPale: boolean) =>
      cell(`face:${face}:${isPale}`, 192, 128, (own, wide, high) => {
        if (isPale) {
          own.fillStyle = "#fff3ea";
          own.beginPath();

          for (let step = 0; step < 48; step += 1) {
            const angle = (step / 48) * ROUND;
            const out = 1 + 0.045 * Math.cos(angle * 6);

            own.lineTo(
              wide / 2 + Math.cos(angle) * wide * 0.455 * out,
              high * 0.52 + Math.sin(angle) * high * 0.45 * out
            );
          }

          own.fill();
        }

        drawFace(own, face, wide, high);
      }),
    forget: () => {
      if (y < SIZE * 0.72) {
        return;
      }

      pen.clearRect(0, from, SIZE, SIZE - from);
      prints.clear();

      for (const [key, print] of kept) {
        prints.set(key, print);
      }

      x = 0;
      y = from;
      row = 0;
    },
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
    keep: () => {
      from = y + row;
      x = 0;
      y = from;
      row = 0;
      kept = new Map(prints);
    },
    label: (text: string) =>
      cell(`label:${text}`, 72, 72, (own, wide, high) => {
        own.fillStyle = "#fffaf0";
        own.beginPath();
        own.roundRect(0, 0, wide, high, 10);
        own.fill();

        if (text === "✓") {
          own.strokeStyle = "#1d7f55";
          own.lineWidth = 13;
          own.lineCap = "round";
          own.lineJoin = "round";
          line(own, [
            [16, 38],
            [31, 53],
            [57, 21],
          ]);
        } else {
          write(own, text, [wide / 2, high / 2], {
            font: FONTS.sign,
            ink: "#33405e",
            size: 52,
          });
        }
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
    paint: (text: string, size: number) =>
      cell(
        `paint:${text}`,
        Math.ceil(text.length * size * 0.72),
        Math.ceil(size * 1.5),
        (own, wide, high) => {
          write(own, text, [wide / 2, high * 0.55], {
            font: FONTS.sign,
            ink: "#fff",
            size: sizeFor(own, text, {
              font: FONTS.sign,
              most: size,
              wide: wide - 4,
            }),
          });
        }
      ),
    plate: (id: string) => {
      mark(id);

      return cell(`plate:${id}`, 96, 96, (own, wide, high) => {
        const small = document.createElement("canvas");
        const other = small.getContext("2d");

        small.width = wide;
        small.height = high;
        own.fillStyle = "#fff1d6";
        own.fillRect(0, 0, wide, high);

        if (other !== null) {
          drawMark(other, id, wide, high);
          other.globalCompositeOperation = "source-in";
          other.fillStyle = SIGN_INK;
          other.fillRect(0, 0, wide, high);
          own.drawImage(small, 13, 13, 70, 70);
        }
      });
    },
    scan: () => cell("scan", 160, 208, drawScan),
    white: [(u0 + u1) / 2, (v0 + v1) / 2] as const,
  };
};

export type Atlas = ReturnType<typeof createAtlas>;
