import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Atlas, Print } from "@/world/town/atlas";
import type { Mesher } from "@/world/town/mesher";

/** The light a lamp throws on the ground, in the picture the shaders read. */
export interface Lamp {
  readonly ink: number;
  readonly part: number;
  readonly power: number;
  readonly radius: number;
  readonly x: number;
  readonly z: number;
}

/** The soft light round a bulb or a sign. */
export interface Halo {
  readonly at: Vec3;
  readonly ink: number;
  readonly part: number;
  readonly power: number;
  readonly size: number;
}

/** The dark under what stands on the ground. */
export interface Blot {
  readonly at: Vec3;
  readonly part: number;
  readonly power: number;
  readonly size: Vec2;
}

/** Letters painted on the ground, `size` by how wide and deep they are. */
export interface Letters {
  readonly at: Vec3;
  readonly ink: number;
  readonly part: number;
  readonly print: Print;
  readonly size: Vec2;
}

/** What a thing that moves by itself knows of the moment. */
export interface Moment {
  readonly idle: number;
  /** How far the needle is over that says something was brought. */
  readonly kick: number;
  /** From 0 by day to 1 by night. */
  readonly night: number;
}

/** How a thing that moves by itself is turned at a moment, how large it is then, and how far from its place. */
export type Motion = (moment: Moment) => {
  readonly off?: Vec3;
  readonly size?: Vec3;
  readonly turn: Vec3;
};

export interface Mover {
  readonly at: Vec3;
  readonly motion: Motion;
  /** The part it stands on, and the one it is. */
  readonly on: number;
  readonly own: number;
}

/** A piece of the ground, by its back left corner, and what stands on it. */
export interface Block {
  readonly d: number;
  readonly key: string;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/**
 * A piece of a town that goes to its new place as one, where the town is laid out again. It has to
 * build the same thing wherever it stands, since a thing that keeps to another piece would jump.
 */
export interface Piece<Tools extends Kit = Kit> extends Block {
  readonly build: (kit: Tools) => void;
}

/** A piece as it was built, with the number of its bone. */
export interface Built {
  readonly block: Block;
  readonly part: number;
}

/** All that belongs to a town beside its one solid. */
export interface Fittings {
  readonly blots: Blot[];
  readonly halos: Halo[];
  readonly lamps: Lamp[];
  readonly letters: Letters[];
  readonly movers: Mover[];
}

/** Between 0 and 1, and always the same for one number. */
export const chance = (index: number) => {
  const wave = Math.sin(index * 127.1 + 3.7) * 43_758.5453;

  return wave - Math.floor(wave);
};

/**
 * What every town is built with: the solids of a mesher, and the lights and the dark that go with them.
 * All of one `piece` goes to its new place as one.
 */
export const createKit = (m: Mesher, atlas: Atlas) => {
  const built: Built[] = [];

  const fittings: Fittings = {
    blots: [],
    halos: [],
    lamps: [],
    letters: [],
    movers: [],
  };

  let part = 0;
  let parts = 0;

  const newPart = () => {
    parts += 1;

    return parts;
  };

  return {
    built,
    fittings,
    m,
    blot: ([x, z]: Vec2, size: Vec2, power: number, y = 0) => {
      fittings.blots.push({ at: [x, y, z], part, power, size });
    },
    halo: (at: Vec3, size: number, ink: number, power: number) => {
      fittings.halos.push({ at, ink, part, power, size });
    },
    lamp: ([x, z]: Vec2, radius: number, ink: number, power: number) => {
      fittings.lamps.push({ ink, part, power, radius, x, z });
    },
    letters: (text: string, at: Vec3, high: number, ink: number) => {
      const print = atlas.paint(text, 64);

      fittings.letters.push({
        at,
        ink,
        part,
        print,
        size: [high * print.ratio, high],
      });
    },
    mover: (motion: Motion, at: Vec3, make: () => void) => {
      const own = newPart();

      fittings.movers.push({ at, motion, own, on: part });
      m.part(own, make);
    },
    parts: () => parts,
    piece: (block: Block, make: () => void) => {
      part = newPart();
      built.push({ block, part });
      m.part(part, make);
      part = 0;
    },
  };
};

export type Kit = ReturnType<typeof createKit>;

/**
 * `kit` for what is built round its own middle, which is at the point given. The solids have a group of the
 * mesher for that, and this does the same for the lights, the dark, the letters and what moves.
 */
export const movedBy = (kit: Kit, [x, y, z]: Vec3) =>
  ({
    ...kit,
    blot: (at, size, power, up) => {
      kit.blot([at[0] + x, at[1] + z], size, power, (up ?? 0) + y);
    },
    halo: (at, ...look) => {
      kit.halo([at[0] + x, at[1] + y, at[2] + z], ...look);
    },
    lamp: (at, ...look) => {
      kit.lamp([at[0] + x, at[1] + z], ...look);
    },
    letters: (text, at, ...look) => {
      kit.letters(text, [at[0] + x, at[1] + y, at[2] + z], ...look);
    },
    mover: (motion, at, make) => {
      kit.mover(motion, [at[0] + x, at[1] + y, at[2] + z], () => {
        kit.m.group({ at: [-x, -y, -z] }, make);
      });
    },
  }) satisfies Kit;
