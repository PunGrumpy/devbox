import {
  AmbientLight,
  Bone,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";
import type { Material } from "three";

import type { Choices } from "@/lib/factory-look";
import { mixed } from "@/world/engine/motion";
import type { Now, Scene, Stage, Vec2, Vec3 } from "@/world/engine/types";
import { createAtlas } from "@/world/market/atlas";
import { goingFrom, placedAt, pointIn } from "@/world/market/blocks";
import type { Going, Placed } from "@/world/market/blocks";
import { buildPieces, piecesOf } from "@/world/market/build";
import type { Solid } from "@/world/market/build";
import { createCrowd, placed } from "@/world/market/crowd";
import { isCrowded } from "@/world/market/drafts";
import {
  createLampMap,
  paintPaving,
  paintRoad,
  TILES,
} from "@/world/market/ground";
import type { Mover, Piece } from "@/world/market/kit";
import { createMaterials } from "@/world/market/material";
import { LIGHT, SUN } from "@/world/market/palette";
import { DEEP, ROAD } from "@/world/market/plan";
import type { Market, Patch } from "@/world/market/plan";
import { pose } from "@/world/market/poses";
import { tukTukOf, WHEEL, WHEELS } from "@/world/market/tuktuk";
import {
  drawGone,
  drawLying,
  kickOf,
  rideNow,
  weighedIn,
} from "@/world/market/work";

const { PI } = Math;
const MAP = 2048;
const FAR = 4;
const SPILL = 10;
const PAGE = 60;
const LEVEL = 5;

const skeletonOf = (count: number) => {
  const bones = Array.from({ length: count }, () => {
    const bone = new Bone();

    bone.matrixAutoUpdate = false;
    bone.matrixWorldAutoUpdate = false;

    return bone;
  });

  return new Skeleton(
    bones,
    bones.map(() => new Matrix4())
  );
};

const flat = (material: Material, order: number) => {
  const geometry = new PlaneGeometry(1, 1);

  geometry.rotateX(-PI / 2);

  const mesh = new Mesh(geometry, material);

  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;

  return mesh;
};

const lay = (mesh: Mesh, [x, y, z]: Vec3, [w, d]: Vec2) => {
  mesh.position.set(x, y, z);
  mesh.scale.set(w, 1, d);
};

const moverTurn = (
  { motion, turn }: Mover,
  { idle, kick }: { readonly idle: number; readonly kick: number }
) => {
  switch (motion) {
    case "blade": {
      return [0, turn, idle * 17] satisfies Vec3;
    }

    case "breath":
    case "broom": {
      return [0, turn, 0] satisfies Vec3;
    }

    case "chaser": {
      return [0, idle * 5.2 + turn, 0] satisfies Vec3;
    }

    case "needle": {
      return [0, 0, -kick] satisfies Vec3;
    }

    case "tail": {
      const calm = Math.sin(idle * 0.37) > 0 ? 1 : 0.25;

      return [
        0,
        turn + PI * 0.78 + Math.sin(idle * 1.1) * 0.35 * calm,
        0,
      ] satisfies Vec3;
    }

    default: {
      return motion satisfies never;
    }
  }
};

const roomsAsBuilt = ({ rooms }: Scene) =>
  JSON.stringify(
    rooms.map(({ accounts, kind, name }) => [
      name,
      kind,
      accounts.map(({ app, isSignedOut, left }) => [
        app,
        isSignedOut,
        left === null ? null : Math.round(left / LEVEL),
      ]),
    ])
  );

/**
 * The market as it stands on a page. All that stands still is one solid with a bone for each piece of
 * it, so that the pieces go to their new places from where they stood, and the geometry is built again
 * only where a stall is another one. The tuk-tuk is one more, and the crowd is drawn in batches.
 */
export const openMarket = (first: Choices, crowded: number) => {
  const root = new Group();
  const atlas = createAtlas();
  const materials = createMaterials(atlas.texture);
  const { uniforms } = materials;

  const grounds = [paintPaving, paintRoad].map(
    (paint) => [paint(false), paint(true)] as const
  );

  const lampMap = createLampMap();

  const [paving, road] = grounds.map(([day, dark]) => {
    const mesh = flat(materials.ground(day, dark, TILES), 0);

    root.add(mesh);

    return mesh;
  });

  const page = flat(materials.page, -1);
  const spill = flat(materials.spill, -2);
  const crowd = createCrowd(atlas, materials, root, crowded);
  const sky = new HemisphereLight();
  const ambient = new AmbientLight();
  const sun = new DirectionalLight();
  const solid = new SkinnedMesh(new BufferGeometry(), materials.still);
  const tukTuk = new SkinnedMesh(tukTukOf(atlas), materials.still);
  const matrix = new Matrix4();
  const other = new Matrix4();
  const spot = new Vector3();

  let solidNow: Solid | null = null;
  let choices = first;
  let goings: ReadonlyMap<number, Going> = new Map();
  let isPlaced = false;
  let laid: { market: Market; rooms: string; scene: Scene } | null = null;
  let leaving: readonly Piece[] = [];
  let night = -1;
  let people = crowded;
  let pieces: readonly Piece[] = [];
  let settled = 1;
  let sizeBefore: Vec2 = [1, 1];
  let sizeNow: Vec2 = [1, 1];

  for (const mesh of [solid, tukTuk]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.boundingSphere = new Sphere();
    root.add(mesh);
  }

  solid.bind(skeletonOf(1), new Matrix4());
  tukTuk.name = "tuk-tuk";
  tukTuk.bind(skeletonOf(WHEELS.length + 1), new Matrix4());
  sun.castShadow = true;
  sun.shadow.mapSize.set(MAP, MAP);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  uniforms.uLamp.value = lampMap.texture;
  uniforms.uLampFrom.value.set(...lampMap.from);
  root.add(page, spill, sky, ambient, sun, sun.target);
  atlas.keep();

  const now = (going: Going) => placedAt(going, settled);

  const boneAt = ({ block }: Going, at: Placed) => {
    const wide = at.w / block.w;
    const deep = at.d / block.d;

    return matrix
      .makeScale(wide, Math.max(at.high, 1e-4), deep)
      .setPosition(at.x - block.x * wide, 0, at.z - block.z * deep);
  };

  const pointAt = (part: number, x: number, z: number) => {
    const going = goings.get(part);

    return going === undefined
      ? ([x, z] satisfies Vec2)
      : pointIn(going, now(going), [x, z]);
  };

  const patchNow = (key: string, patch: Patch) => {
    const going = goings.values().find(({ block }) => block.key === key);

    if (going === undefined) {
      return patch;
    }

    const { d, w, x, z } = now(going);

    return { ...patch, x: x + w / 2, z: z + d / 2 } satisfies Patch;
  };

  const marketNow = (market: Market) =>
    settled === 1
      ? market
      : ({
          ...market,
          bay: patchNow("bay", market.bay),
          scale: patchNow("scale", market.scale),
          slips: patchNow("slips", market.slips),
        } satisfies Market);

  const place = () => {
    if (solidNow === null) {
      return;
    }

    const { blots, halos, lamps, letters } = solidNow.fittings;
    const highs = new Map<number, number>();

    for (const [part, going] of goings) {
      const at = now(going);

      highs.set(part, at.high);
      solid.skeleton.bones[part]?.matrixWorld.copy(boneAt(going, at));
    }

    const up = (part: number) => highs.get(part) ?? 1;

    const w = mixed(sizeBefore[0], sizeNow[0], settled);
    const deep = mixed(sizeBefore[1], sizeNow[1], settled);
    const own = deep - (laid?.market.road.d ?? 0);

    uniforms.uLampSize.value.set(w + 4, deep + 4);
    materials.half.set(w / 2, deep / 2);
    lay(spill, [w / 2, DEEP - 0.012, deep / 2], [w + SPILL, deep + SPILL]);
    lay(page, [w / 2, DEEP - 0.006, deep / 2], [w + PAGE, deep + PAGE]);

    if (paving !== undefined && road !== undefined) {
      lay(paving, [w / 2, 0.003, own / 2], [w, own]);
      lay(road, [w / 2, ROAD + 0.003, (own + deep) / 2], [w, deep - own]);
    }

    lampMap.paint(lamps, [w, deep], pointAt);
    crowd.halos.start(halos.length + 40 + people * 3);

    for (const { at, ink, part, power, size: wide } of halos) {
      const [x, z] = pointAt(part, at[0], at[2]);

      crowd.halos.add([x, at[1] * up(part), z], {
        hex: ink,
        power: power * up(part),
        size: wide,
      });
    }

    crowd.halos.keep();
    crowd.startGround(blots.length + people + 40, letters.length + 40);

    for (const { at, part, power, size: wide } of blots) {
      const [x, z] = pointAt(part, at[0], at[2]);

      crowd.blob(
        [x, at[1], z],
        [wide[0] * 0.62, wide[1] * 0.62],
        power * up(part)
      );
    }

    for (const { at, ink, part, print, size: wide } of letters) {
      const [x, z] = pointAt(part, at[0], at[2]);

      crowd.print([x, at[1], z], wide, print, ink % 2 ** 24);
    }

    crowd.keepGround();
  };

  const build = (scene: Scene, market: Market) => {
    const isMoved = laid !== null && laid.market !== market;

    const before =
      laid === null
        ? null
        : new Map(
            goings
              .values()
              .map((going) => [
                going.block.key,
                isMoved ? now(going) : going.from,
              ])
          );

    const had = pieces;

    pieces = piecesOf(market, scene.rooms, choices);

    const kept = new Set(pieces.map(({ key }) => key));

    if (isMoved) {
      leaving = [...had, ...leaving].filter(
        ({ key }) => !kept.has(key) && (before?.get(key)?.high ?? 0) > 0
      );

      const wide = mixed(sizeBefore[0], sizeNow[0], settled);
      const deep = mixed(sizeBefore[1], sizeNow[1], settled);

      sizeBefore = [wide, deep];
      sizeNow = [market.w, market.road.z + market.road.d / 2];
      settled = 0;
    } else if (laid === null) {
      sizeNow = [market.w, market.road.z + market.road.d / 2];
      sizeBefore = sizeNow;
    }

    atlas.forget();
    solidNow = buildPieces(
      atlas,
      [...pieces, ...leaving],
      isCrowded(market.lots.length)
    );
    goings = goingFrom(
      solidNow.built,
      before,
      new Set(leaving.map(({ key }) => key))
    );
    solid.geometry.dispose();
    solid.geometry = solidNow.geometry;
    solid.skeleton.dispose();
    solid.bind(skeletonOf(solidNow.parts + 1), new Matrix4());
    isPlaced = false;
  };

  const shine = (market: Market) => {
    const deep = market.road.z + market.road.d / 2;
    const half = Math.hypot(market.w, deep) / 2 + 1.5;
    const { camera } = sun.shadow;

    sun.position.set(
      market.w / 2 + SUN[0] * FAR,
      SUN[1] * FAR,
      deep / 2 + SUN[2] * FAR
    );
    sun.target.position.set(market.w / 2, 0, deep / 2);
    camera.left = -half;
    camera.right = half;
    camera.top = half;
    camera.bottom = -half;
    camera.near = 1;
    camera.far = 140;
    camera.updateProjectionMatrix();
  };

  const moveParts = (at: Now) => {
    if (solidNow === null) {
      return;
    }

    const kick = kickOf(weighedIn(at));
    const breath = 1 + Math.sin(at.idle * 1.8) * 0.035;

    for (const mover of solidNow.fittings.movers) {
      const { at: from, motion, on, own } = mover;
      const by = motion === "broom" ? Math.max(1e-4, 1 - night) : 1;
      const high = motion === "breath" ? breath : by;
      const base = solid.skeleton.bones[on];

      placed(other, from, moverTurn(mover, { idle: at.idle, kick }), [
        by,
        high,
        by,
      ]);

      if (base !== undefined) {
        solid.skeleton.bones[own]?.matrixWorld.multiplyMatrices(
          base.matrixWorld,
          other
        );
      }
    }
  };

  const drive = (market: Market, at: Now, lane: number) => {
    const ride = rideNow(at, market);
    const { isSeen, shake, x: along } = ride.trip;
    const { bay } = market;
    const x = bay.x + along;
    const front = market.ground(x + 1.25, lane);
    const back = market.ground(x - 0.9, lane);
    const pitch = Math.atan2(front - back, 2.15);
    const { bones } = tukTuk.skeleton;

    placed(
      matrix,
      [
        x,
        back +
          0.9 * Math.tan(pitch) +
          Math.abs(Math.sin(at.time * 31)) * 0.012 * shake,
        bay.z,
      ],
      [0, 0, pitch + Math.sin(at.time * 27) * 0.008 * shake],
      [1, 1, 1]
    );
    tukTuk.visible = isSeen;
    bones[0]?.matrixWorld.copy(matrix);

    for (const [index, wheel] of WHEELS.entries()) {
      placed(other, wheel, [0, 0, -x / WHEEL], [1, 1, 1]);
      bones[index + 1]?.matrixWorld.multiplyMatrices(matrix, other);
    }

    const inRide = (point: Vec3) => {
      const { x: right, y, z } = spot.set(...point).applyMatrix4(matrix);

      return [right, y, z] satisfies Vec3;
    };

    if (isSeen) {
      crowd.halos.add(inRide([1.6, 0.82, 0]), {
        hex: 0xff_f0_c0,
        power: 0.6 + 0.4 * shake,
        size: 2.2,
      });
      crowd.halos.add(inRide([-1.5, 0.7, 0]), {
        hex: 0xff_a5_3a,
        power: 0.28,
        size: 1.7,
      });
      crowd.blob([x - 0.05, ROAD, bay.z], [1.75, 0.95], 0.6);
    }

    drawGone(crowd, market, at, { ...ride, inRide, print: atlas.label("✓") });
  };

  const from = new Color();
  const to = new Color();

  const between = (ink: Color, day: number, dark: number) =>
    ink.copy(from.setHex(day)).lerp(to.setHex(dark), night);

  return {
    root,
    dispose: () => {
      crowd.dispose();
      materials.dispose();
      atlas.dispose();
      lampMap.texture.dispose();
      solid.skeleton.dispose();
      tukTuk.skeleton.dispose();
      sun.shadow.dispose();
      sun.dispose();
      sky.dispose();
      ambient.dispose();

      for (const mesh of [solid, tukTuk, paving, road, page, spill]) {
        mesh?.geometry.dispose();
      }

      for (const texture of grounds.flat()) {
        texture.dispose();
      }

      root.clear();
    },
    draw: (at: Now) => {
      if (laid === null || solidNow === null) {
        return;
      }

      if (!isPlaced || settled !== at.settled) {
        ({ settled } = at);
        place();
        isPlaced = true;
      }

      if (settled === 1 && leaving.length > 0) {
        leaving = [];
      }

      const market = marketNow(laid.market);

      moveParts(at);

      for (const actor of at.actors) {
        pose(crowd, actor, at);
      }

      drawLying(crowd, market, at);
      drive(market, at, laid.market.road.z);
      crowd.end();
    },
    dress: (next: Choices) => {
      choices = next;

      if (laid !== null) {
        build(laid.scene, laid.market);
      }
    },
    light: (next: number) => {
      if (next === night) {
        return;
      }

      night = next;

      const { day, night: dark } = LIGHT;

      const by = (part: Exclude<keyof typeof day, `${string}Ink`>) =>
        mixed(day[part], dark[part], next);

      uniforms.uNight.value = next;
      uniforms.uLampPower.value = by("lamp");
      uniforms.uRim.value = by("rim");
      between(uniforms.uRimInk.value, day.rimInk, dark.rimInk);
      sun.intensity = by("sunPower");
      sun.shadow.intensity = by("shadow");
      between(sun.color, day.sun, dark.sun);
      sky.intensity = by("skyPower");
      between(sky.color, day.sky, dark.sky);
      between(sky.groundColor, day.skyFrom, dark.skyFrom);
      ambient.intensity = by("ambient");
      materials.page.opacity = mixed(0.2, 0.4, next);
      between(materials.page.color, 0x4a_34_24, 0x00_00_00);
    },
    set: (scene: Scene, market: Market) => {
      const rooms = roomsAsBuilt(scene);

      if (laid?.market !== market || laid.rooms !== rooms) {
        build(scene, market);
        shine(market);
      }

      if (scene.folks.length > people) {
        people = scene.folks.length;
        isPlaced = false;
      }

      laid = { market, rooms, scene };
      crowd.reserve(scene.folks.length + 8, scene.parcels.length + 8);
    },
    simplify: () => {
      sun.castShadow = false;
    },
  } satisfies Stage<Market>;
};
