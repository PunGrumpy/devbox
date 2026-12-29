import { dot, line, ROUND } from "@/world/market/pen";
import type { Pen } from "@/world/market/pen";

/** A face somebody makes. */
export const FACES = [
  "asleep",
  "ask",
  "blank",
  "blink",
  "busy",
  "calm",
  "glad",
  "hurt",
] as const;

export type Face = (typeof FACES)[number];

const INK = "#2a1a1e";
const CHEEK = "rgba(255, 158, 84, 0.5)";

type Drawn = (pen: Pen, wide: number, high: number) => void;

const eyes = (wide: number) => [wide * 0.27, wide * 0.73];

const open = (large: number) => (pen: Pen, wide: number, high: number) => {
  const y = high * 0.42;

  for (const x of eyes(wide)) {
    dot(pen, [x, y, 17 * large, 24 * large], INK);
    dot(pen, [x + 6, y - 9 * large, 6.5, 7.5], "#fff");
  }
};

const bent =
  (off: number, from: number, to: number) =>
  (pen: Pen, wide: number, high: number) => {
    for (const x of eyes(wide)) {
      pen.beginPath();
      pen.arc(x, high * 0.42 + off, 18, Math.PI * from, Math.PI * to);
      pen.stroke();
    }
  };

const EYES = {
  ask: open(1.12),
  asleep: bent(-7, 0.12, 0.88),
  blank: (pen, wide, high) => {
    for (const x of eyes(wide)) {
      pen.beginPath();
      pen.arc(x, high * 0.42, 9, 0, ROUND);
      pen.stroke();
    }
  },
  blink: (pen, wide, high) => {
    for (const x of eyes(wide)) {
      line(pen, [
        [x - 15, high * 0.42 + 3],
        [x + 15, high * 0.42 + 3],
      ]);
    }
  },
  busy: open(0.84),
  calm: open(1),
  glad: bent(15, 1.12, 1.88),
  hurt: (pen, wide, high) => {
    const y = high * 0.42;

    pen.lineWidth = 11;

    for (const x of eyes(wide)) {
      line(pen, [
        [x - 14, y - 14],
        [x + 14, y + 14],
      ]);
      line(pen, [
        [x + 14, y - 14],
        [x - 14, y + 14],
      ]);
    }
  },
} satisfies Record<Face, Drawn>;

const curved =
  (down: number, radius: number, from: number, to: number) =>
  (pen: Pen, wide: number, high: number) => {
    pen.lineWidth = 7;
    pen.beginPath();
    pen.arc(wide / 2, high * down, radius, Math.PI * from, Math.PI * to);
    pen.stroke();
  };

const smile = curved(0.63, 13, 0.12, 0.88);

const MOUTHS = {
  ask: (pen, wide, high) => {
    dot(pen, [wide / 2, high * 0.77, 13, 16], INK);
    dot(pen, [wide / 2, high * 0.83, 8, 8], "#ff9a5c");
  },
  asleep: (pen, wide, high) => {
    dot(pen, [wide / 2, high * 0.74, 7, 6], INK);
  },
  blank: null,
  blink: smile,
  busy: (pen, wide, high) => {
    pen.lineWidth = 7;
    line(pen, [
      [wide * 0.45, high * 0.73],
      [wide * 0.55, high * 0.73],
    ]);
  },
  calm: smile,
  glad: (pen, wide, high) => {
    pen.beginPath();
    pen.arc(wide / 2, high * 0.63, 17, 0, Math.PI);
    pen.fill();
  },
  hurt: curved(0.86, 15, 1.12, 1.88),
} satisfies Record<Face, Drawn | null>;

const HAS_CHEEKS: ReadonlySet<Face> = new Set([
  "ask",
  "asleep",
  "blink",
  "busy",
  "calm",
  "glad",
]);

/** Draws a face in ink, for the front of whoever wears it. */
export const drawFace = (pen: Pen, face: Face, wide: number, high: number) => {
  if (HAS_CHEEKS.has(face)) {
    for (const x of [wide * 0.1, wide * 0.9]) {
      dot(pen, [x, high * 0.66, 15, 10], CHEEK);
    }
  }

  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.lineWidth = 9;
  pen.strokeStyle = INK;
  EYES[face](pen, wide, high);
  pen.fillStyle = INK;
  MOUTHS[face]?.(pen, wide, high);
};
