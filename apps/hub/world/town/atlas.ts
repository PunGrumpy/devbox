import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from "three";

import { markOf, monogramOf } from "@/lib/marks";
import { drawFace } from "@/world/town/faces";
import type { Face } from "@/world/town/faces";
import { ALARM, cssOf } from "@/world/town/ink";
import type { Cell } from "@/world/town/mesher";
import { dot, line, ROUND, sizeFor, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const SIZE = 2048;
const APART = 4;
const LEAST = 0.2;
const SPARE = 220;
const MOST_SAID = 99;
const SIGN_INK = "#1f2438";

/** Draws in a part of the picture that is this wide and high. */
export type Draw = (pen: Pen, wide: number, high: number) => void;

/** A part of the picture with how much wider than high it is. */
export interface Print extends Cell {
  readonly ratio: number;
}

const drawMark = (
  pen: Pen,
  id: string,
  [wide, high]: readonly [number, number],
  font: string
) => {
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
      font,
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
 * the first time it is asked for. `keep` is for once all is drawn that never changes. `fitting` is for all
 * that comes after that, each time it is made anew: where the picture is filling up it drops what is
 * there, such as the names of machines that are gone, and where there is no room for all of it, all of it
 * is drawn smaller, with some room left for what the crowd brings. A `sign` is the font of what says no other,
 * and `masks` are what a face can have under it.
 */
export const createAtlas = (
  sign: string,
  masks: Readonly<Record<string, Draw>> = {}
) => {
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
  let scale = 1;

  const cell = (key: string, across: number, up: number, draw: Draw) => {
    const had = prints.get(key);

    if (had !== undefined) {
      return had;
    }

    const wide = Math.ceil(across * scale);
    const high = Math.ceil(up * scale);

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
      pen.scale(scale, scale);
      draw(pen, across, up);
      pen.restore();
      texture.needsUpdate = true;
    }

    x += wide + APART * 2;
    row = Math.max(row, high + APART * 2);

    const print = {
      ratio: across / up,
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

  const isTight = () => y + row > SIZE - SPARE && scale > LEAST;

  const drop = () => {
    pen.clearRect(0, from, SIZE, SIZE - from);
    prints.clear();

    for (const [key, print] of kept) {
      prints.set(key, print);
    }

    x = 0;
    y = from;
    row = 0;
  };

  const mark = (id: string) =>
    cell(`mark:${id}`, 96, 96, (own, wide, high) => {
      drawMark(own, id, [wide, high], sign);
    });

  return {
    canvas,
    cell,
    mark,
    texture,
    card: (key: string, text: string, card: Card) =>
      cell(`card:${key}:${text}`, card.wide, card.high, (own, wide, high) => {
        const { back, font = sign, ink, size = high * 0.62 } = card;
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
    count: (count: number, isRound: boolean) =>
      cell(`count:${count}`, 128, 128, (own, wide, high) => {
        const text = count > MOST_SAID ? `${MOST_SAID}+` : String(count);
        const back = cssOf(ALARM.signal);

        if (isRound) {
          dot(own, [wide / 2, high / 2, wide / 2, high / 2], back);
        } else {
          own.fillStyle = back;
          own.fillRect(0, 0, wide, high);
        }

        write(own, text, [wide / 2, high * 0.53], {
          font: sign,
          ink: "#fff",
          size: sizeFor(own, text, {
            font: sign,
            most: high * 0.86,
            wide: wide * 0.76,
          }),
        });
      }),
    dispose: () => {
      texture.dispose();
    },
    face: (face: Face, isPale: boolean, mask = "") =>
      cell(`face:${face}:${isPale}:${mask}`, 192, 128, (own, wide, high) => {
        masks[mask]?.(own, wide, high);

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
    fitting: <Made>(make: () => Made) => {
      if (y > SIZE * 0.72) {
        drop();
      }

      let made = make();

      while (isTight()) {
        scale *= 0.96 * Math.sqrt((SIZE - SPARE - from) / (y + row - from));
        drop();
        made = make();
      }

      return made;
    },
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
        own.roundRect(1, 1, wide - 2, high - 2, 10);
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
            font: sign,
            ink: "#33405e",
            size: 52,
          });
        }
      }),
    paint: (text: string, size: number) =>
      cell(
        `paint:${text}`,
        Math.ceil(text.length * size * 0.72),
        Math.ceil(size * 1.5),
        (own, wide, high) => {
          write(own, text, [wide / 2, high * 0.55], {
            font: sign,
            ink: "#fff",
            size: sizeFor(own, text, {
              font: sign,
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
          drawMark(other, id, [wide, high], sign);
          other.globalCompositeOperation = "source-in";
          other.fillStyle = SIGN_INK;
          other.fillRect(0, 0, wide, high);
          own.drawImage(small, 13, 13, 70, 70);
        }
      });
    },
    white: [(u0 + u1) / 2, (v0 + v1) / 2] as const,
  };
};

export type Atlas = ReturnType<typeof createAtlas>;
