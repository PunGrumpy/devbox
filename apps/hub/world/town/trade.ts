import type { BufferGeometry } from "three";

import type { Choices } from "@/lib/factory-look";
import type { Now, Room, Vec2, Vec3 } from "@/world/engine/types";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import type { Piece } from "@/world/town/kit";
import type { Toned } from "@/world/town/mesher";
import type { Pen } from "@/world/town/pen";
import type { Town } from "@/world/town/plan";
import type { Acts } from "@/world/town/poses";

/** How a town is lit at one time of the day. */
export interface Light {
  readonly ambient: number;
  readonly lamp: number;
  readonly rim: number;
  readonly rimInk: number;
  readonly shadow: number;
  readonly sky: number;
  readonly skyFrom: number;
  readonly skyPower: number;
  readonly spill?: number;
  readonly sun: number;
  readonly sunPower: number;
}

/** Somebody that an agent can be. */
export interface Character {
  readonly build: Build;
  readonly geometry: (isFine: boolean) => BufferGeometry;
  readonly id: string;
  /** Whether it is so dark that its face is on a pale ground. */
  readonly isPale?: boolean;
  /** What of `atlas` is drawn under its face, such as a nose. */
  readonly mask?: string;
}

/** The solids of what people carry, hold up and stand on, and of their arms and legs. */
export interface Things {
  readonly arm: (isFine: boolean) => BufferGeometry;
  readonly ask: () => BufferGeometry;
  readonly broke: () => BufferGeometry;
  /** Where on what `ask` makes the number stands of all that wait on a machine, how large, and on what. */
  readonly count?: {
    readonly at: Vec3;
    readonly isRound: boolean;
    readonly size: number;
  };
  readonly crate: () => BufferGeometry;
  readonly leg: (isFine: boolean) => BufferGeometry;
  /** What else the people of a world have about them, by the name their poses put it down under. */
  readonly more?: Readonly<Record<string, () => BufferGeometry>>;
  readonly parcel: () => BufferGeometry;
  /** One simple body that throws the shadow of everybody. Without it each throws its own. */
  readonly shade?: () => BufferGeometry;
  /** Which of all these are too small or too high up for anybody to miss a shadow of theirs. */
  readonly slight?: ReadonlySet<string>;
  readonly torn: () => BufferGeometry;
}

/** Where a part is on what carries it, how it is turned and how large it is. */
export interface Put {
  readonly at: Vec3;
  readonly size?: Vec3;
  readonly turn: Vec3;
}

/** What takes merged work away, as it is at one moment of its ride. */
export interface Ridden extends Put {
  /** The soft lights on it, in its own places. */
  readonly halos: readonly {
    readonly at: Vec3;
    readonly hex: number;
    readonly power: number;
    readonly size: number;
  }[];
  readonly isLoaded: boolean;
  readonly isSeen: boolean;
  /** What moves on it, in the order of its parts. */
  readonly parts: readonly Put[];
  readonly shade: {
    readonly at: Vec3;
    readonly power: number;
    readonly size: Vec2;
  };
}

/** What takes merged work away. */
export interface Ride<Own extends Town = Town> {
  /** How long it is away with it, and how long it waits for more before. */
  readonly away: number;
  readonly boards: number;
  readonly geometry: () => BufferGeometry;
  /** Where piece `index` lies in it. */
  readonly loadAt: (index: number) => Vec3;
  /** How many parts of it move. */
  readonly parts: number;
  /** Where it is `since` seconds after somebody put the first piece in it. */
  readonly ridden: (since: number, town: Own, now: Now) => Ridden;
}

/** Where the slips of merged work hang, once it is away. */
export interface Slips<Own extends Town = Town> {
  readonly at: (town: Own, index: number) => Vec3;
  readonly most: number;
  readonly size: number;
}

/** A town as a person has it: its tone, its characters, its colours and its words. */
export interface Dress<Own extends Town = Town> {
  /** Who an agent is, by its app and by a number from 0 to 1 that is its own. */
  readonly castOf: (app: string, seed: number) => Character;
  /** What the lots and the road are paved with. */
  readonly grounds: readonly [
    (pen: Pen, isNight: boolean) => void,
    (pen: Pen, isNight: boolean) => void,
  ];
  readonly light: { readonly day: Light; readonly night: Light };
  /** The colour of every cut edge, where it is all drawn. */
  readonly line?: number;
  readonly piecesOf: (town: Own, rooms: readonly Room[]) => readonly Piece[];
  /** The name of its tone. What stands on the ground is painted again only for another. */
  readonly tone: string;
  readonly toned?: Toned;
}

/** All that one world brings to a town, from its people to what takes merged work away. */
export interface Trade<Own extends Town = Town> {
  /** How its people do what the people of every town do, where they have their own way. */
  readonly acts?: (town: Own) => Acts;
  readonly atlas: Atlas;
  readonly dish: (town: Own) => Vec3;
  readonly dress: (choices: Choices) => Dress<Own>;
  readonly ride: Ride<Own>;
  readonly things: Things;
  readonly slips: Slips<Own>;
  /** From where the one light with a shadow comes. */
  readonly sun: Vec3;
}
