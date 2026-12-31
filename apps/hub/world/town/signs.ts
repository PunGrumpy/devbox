import type { Vec2, Vec3 } from "@/world/engine/types";
import { createAtlas } from "@/world/town/atlas";
import type { Draw, Print } from "@/world/town/atlas";
import { shade } from "@/world/town/ink";
import type { Kit } from "@/world/town/kit";
import type { Glow } from "@/world/town/mesher";
import { linesOf, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";

const HIGH = 120;
const TALL = HIGH * 1.36;
const BARE = 14;
const FAT = 7;
const LEAF = 0.014;
const CLEAR = 0.84;
const PAPER = "rgba(255, 255, 255, 0.012)";
const WHITE = 0xff_ff_ff;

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

/** Fills all of a part of the picture, and a little more, so that no edge of it is seen through. */
export const paper = (pen: Pen, wide: number, high: number, ink: string) => {
  pen.fillStyle = ink;
  pen.fillRect(-2, -2, wide + 4, high + 4);
};

interface Drawn<Id extends string> {
  readonly font: string;
  readonly masks: Readonly<Record<string, Draw>>;
  readonly pictures: Readonly<Record<Id, Draw>>;
  readonly sizes: Readonly<Record<Id, Vec2>>;
}

/**
 * The picture that holds every sign of a world, with what that world writes and draws for itself beside the
 * marks and faces every town has. The letters of a sign are white and take the colour of what they are on.
 */
export const createSignAtlas = <Id extends string>({
  font,
  masks,
  pictures,
  sizes,
}: Drawn<Id>) => {
  const atlas = createAtlas(font, masks);
  const probe = document.createElement("canvas").getContext("2d");

  const longest = (lines: readonly string[]) => {
    if (probe === null) {
      return HIGH * 4;
    }

    probe.font = `${HIGH}px ${font}`;

    return Math.max(...lines.map((each) => probe.measureText(each).width));
  };

  return {
    ...atlas,
    letters: (text: string, isOneLine = false, edge = 0) => {
      const lines = isOneLine ? [text] : linesOf(text);
      const size = lines.length > 1 ? HIGH * 0.56 : HIGH;
      const wide = longest(lines) * (size / HIGH) + 32;

      const print = atlas.cell(
        `letters:${text}:${lines.length}:${edge}`,
        wide + BARE * 2,
        TALL + BARE * 2,
        (pen, across, high) => {
          paper(pen, across, high, PAPER);

          for (const [index, each] of lines.entries()) {
            const off = (index - (lines.length - 1) / 2) * size * 1.08;

            write(pen, each, [across / 2, high * 0.53 + off], {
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
    picture: (id: Id) => {
      const [wide, high] = sizes[id];

      return atlas.cell(`picture:${id}`, wide, high, pictures[id]);
    },
  };
};

export type SignAtlas<Id extends string> = ReturnType<
  typeof createSignAtlas<Id>
>;

interface Written extends Glow {
  readonly at: Vec3;
  readonly deep?: number;
  readonly high: number;
  readonly ink: number;
  readonly isOneLine?: boolean;
  readonly most: number;
  readonly turn?: Vec3;
}

interface Hung extends Glow {
  readonly at: Vec3;
  readonly turn?: Vec3;
}

/**
 * What hangs on the walls of a world: plates, panes of `glass`, pictures of its own, and words. Words that are
 * `deep` stand out from what they are on, with sides in `edge`.
 */
export const signsWith = <Id extends string>(
  { m }: Pick<Kit, "m">,
  atlas: SignAtlas<Id>,
  { edge, glass }: { readonly edge: number; readonly glass: number }
) => {
  const flat = (
    [wide, high]: Vec2,
    ink: number,
    { at, turn, ...look }: Hung,
    cell?: Parameters<typeof m.sign>[2]
  ) => {
    m.group({ at, turn }, () => {
      m.face(
        [
          [-wide / 2, -high / 2, 0],
          [wide / 2, -high / 2, 0],
          [wide / 2, high / 2, 0],
          [-wide / 2, high / 2, 0],
        ],
        ink,
        { ...look, cell }
      );
    });
  };

  return {
    flat,
    pane: (size: Vec2, at: Vec3, turn: Vec3 = [0, 0, 0]) => {
      flat(size, glass, { at, turn, clear: CLEAR, glow: 0.12 });
    },
    picture: (
      id: Id,
      size: Vec2,
      { ink = WHITE, ...look }: Hung & { readonly ink?: number }
    ) => {
      flat(size, ink, look, atlas.picture(id));
    },
    written: (
      text: string,
      {
        at,
        deep = 0,
        high,
        ink,
        isOneLine,
        most,
        turn = [0, 0, 0],
        ...look
      }: Written
    ) => {
      const print = atlas.letters(text, isOneLine);
      const tall = Math.min(high, most / print.ratio);
      const size = [tall * print.ratio, tall] satisfies Vec2;

      m.group({ at, turn }, () => {
        const fat = deep > 0 ? atlas.letters(text, isOneLine, FAT) : print;
        const steps = Math.ceil(deep / LEAF);

        for (let step = steps; step > 0; step -= 1) {
          flat(
            size,
            step === 1 ? edge : shade(edge, 1.5),
            { at: [0, 0, -LEAF * step], clear: 0 },
            fat
          );
        }

        flat(size, ink, { at: [0, 0, 0], clear: 0, ...look }, print);
      });

      return size[0];
    },
  };
};
