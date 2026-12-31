import type { Object3D } from "three";

import type { AgentStatus } from "@/lib/agents";
import type { Choices } from "@/lib/factory-look";
import type { Station } from "@/lib/stations";

export type Vec2 = readonly [number, number];

export type Vec3 = readonly [number, number, number];

/** A station that is no machine. */
export type Stop = Exclude<Station, "agent">;

/** One agent, as a world needs it. */
export interface Folk {
  readonly app: string;
  readonly host: string;
  /** Whether another agent started it. */
  readonly isHelper: boolean;
  readonly key: string;
  readonly machine: string;
  /** What it works on, which its work is marked with. */
  readonly project: string;
  readonly status: AgentStatus;
  readonly title: string;
}

/** One piece of work that is in nobody's hands. Where an agent made it, it has the agent's key. */
export interface Parcel {
  readonly at: Stop;
  readonly key: string;
  readonly machine: string;
  readonly project: string;
  readonly title: string;
}

/** An account of an agent on a machine. `left` is in percent, or null where nothing says. */
export interface Account {
  readonly app: string;
  readonly isSignedOut: boolean;
  readonly left: number | null;
}

/** One machine. A `quiet` one is there and says nothing of its agents. */
export interface Room {
  readonly accounts: readonly Account[];
  readonly kind: "off" | "open" | "quiet";
  readonly name: string;
}

/** What is true now, in the hub's own words. The engine and the worlds know nothing else of it. */
export interface Scene {
  readonly folks: readonly Folk[];
  readonly hasBoard: boolean;
  readonly parcels: readonly Parcel[];
  readonly rooms: readonly Room[];
}

/** Where somebody or something stands. A yaw of 0 looks to the front. */
export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly yaw: number;
  readonly z: number;
}

/** What a place of a machine is for: at work, up where a person sees it, or at rest. */
export type SeatKind = "bench" | "front" | "rest";

/** The free and the taken places of one machine, each kind in the order they fill up. */
export type Seats = Readonly<Record<SeatKind, readonly Pose[]>>;

export interface Box {
  readonly max: Vec3;
  readonly min: Vec3;
}

/** A point a label may stand over, or under where it `isFoot`. */
export interface Anchor {
  readonly at: Vec3;
  readonly isFoot?: boolean;
}

/** The name of a place as the world itself has it: the middle of that sign, and how high its letters are. */
export interface Sign {
  readonly at: Vec3;
  readonly high: number;
  readonly wide: number;
}

/** What a person can point at and go to: a machine by its name, or a station. */
export interface Place {
  /** Where its label may stand, the best first. */
  readonly anchors: readonly Anchor[];
  /** All of it that one has to see from near by, which is also whoever waits for a person there. */
  readonly box: Box;
  readonly id: string;
  /** Not there where the world does not have its name. */
  readonly sign?: Sign;
}

/** What the camera can go to without anybody pointing at it, such as the sign of a world. */
export interface Sight {
  readonly box: Box;
  readonly id: string;
}

/** Where a station has its work, and where whoever brings or fetches it stands. */
export interface Stand {
  readonly bring: Pose;
  readonly fetch: Pose;
  readonly slots: readonly Pose[];
}

/** Where everything stands for one scene. A world makes it, and the engine walks in it. */
export interface Layout {
  /** Where somebody new comes from. */
  readonly door: Pose;
  /** How high the ground is at a point. */
  readonly ground: (x: number, z: number) => number;
  /** Points that are all in view when a person looks at the whole. */
  readonly hull: readonly Vec3[];
  readonly places: readonly Place[];
  readonly seats: ReadonlyMap<string, Seats>;
  /** What a person who changes the look of the world is shown, beside the places. */
  readonly sights: readonly Sight[];
  /** What a label had better not cover. */
  readonly signs: readonly Box[];
  readonly stands: Readonly<Record<Stop, Stand | null>>;
  /** The way from one pose to another, which goes through nothing. */
  readonly way: (from: Pose, to: Pose) => readonly Vec2[];
}

/** What somebody does with its body. */
export type Act = "act" | "stand" | "walk";

/** Somebody in the world, as it is at this moment. */
export interface Actor {
  act: Act;
  /**
   * How many of its machine wait for a person or failed, for the one of them who holds up the sign, and
   * 0 for everybody else.
   */
  asks: number;
  /** The work in its hands. */
  carry: Parcel | null;
  /** When it took up what it does now, by the clock of the world. */
  changed: number;
  folk: Folk;
  /** From 0 as it comes to 1 once it is all here. */
  here: number;
  isPointed: boolean;
  readonly key: string;
  /** Between 0 and 1, and always the same for one agent, so that no two move as one. */
  readonly seed: number;
  /** How far it has walked, for its steps. */
  walked: number;
  x: number;
  y: number;
  yaw: number;
  z: number;
}

/** Work that lies at a station. `from` is where it was let go, or null where nobody brought it. */
export interface Lying {
  /** When it came to lie there, by the clock of the world. */
  readonly changed: number;
  readonly from: Vec3 | null;
  /** From 0 as it comes to 1 once it is all here. */
  here: number;
  parcel: Parcel;
  pose: Pose;
}

/** Work that is merged. `at` is when somebody brought it, or null for what was merged before. */
export interface Gone {
  readonly at: number | null;
  readonly from: Vec3 | null;
  readonly parcel: Parcel;
}

/** All that changes from one frame to the next. */
export interface Now {
  readonly actors: readonly Actor[];
  /** What is merged, the newest last. */
  readonly gone: readonly Gone[];
  /** The clock of what moves by itself. It runs slow in a calm world and stands in a still one. */
  readonly idle: number;
  readonly lying: readonly Lying[];
  /**
   * How many times `way` something this `wide` goes from `at` until it is out of the picture, and stays
   * out however much further it goes.
   */
  readonly out: (at: Vec3, way: Vec3, wide: number) => number;
  /**
   * When the ride began that merged work is on, by the clock of the world. It goes on to its end,
   * whatever becomes of that work.
   */
  readonly rideFrom: number;
  /** How far the places are from where they stood before to where they stand now, from 0 to 1. */
  readonly settled: number;
  readonly time: number;
  /** Where the viewer stands, as an angle round the world. */
  readonly yaw: number;
}

/** What stands on the page of one world: its shapes, its lights and its people. */
export interface Stage<Own extends Layout> {
  /** Puts on other colours, characters or words. Nothing moves for it. */
  readonly dress: (choices: Choices) => void;
  readonly dispose: () => void;
  readonly draw: (now: Now) => void;
  /** From 0 by day to 1 by night. */
  readonly light: (night: number) => void;
  readonly root: Object3D;
  /** Stands as `layout` says. What stood elsewhere before goes there while the world settles. */
  readonly set: (scene: Scene, layout: Own) => void;
  /** Goes on without shadows, for a page that is too slow. */
  readonly simplify: () => void;
}

/** The middle and the size of somebody, to point at it, and how high its name stands over the ground. */
export interface Body {
  readonly middle: number;
  readonly radius: number;
  readonly top: number;
}

/** The angles a world is seen from. `narrow` is the yaw in a view that is higher than wide. */
export interface Lens {
  readonly fov: number;
  readonly narrow: number;
  readonly pitch: number;
  readonly yaw: number;
}

/**
 * A world: how the scene is laid out and drawn. The engine knows no world, so a new one is a new skin
 * and changes nothing here.
 */
export interface Skin<Own extends Layout> {
  readonly body: (actor: Actor) => Body;
  readonly lens: Lens;
  /** Opens the world. A `crowd` is how many people it will have to draw, about. */
  readonly open: (choices: Choices, crowd: number) => Stage<Own>;
  /**
   * Lays out `scene` for a view this wide over high. Hands back `before` while that still holds
   * everybody, so that nothing moves without a reason.
   */
  readonly plan: (scene: Scene, ratio: number, before: Own | null) => Own;
  /** What to wait for before `scene` can be drawn, such as a font. */
  readonly ready: (scene: Scene, choices: Choices) => Promise<void>;
  /** Once merged work is brought, how long more can be, and how long until the next can after that. */
  readonly ride: { readonly away: number; readonly boards: number };
}
