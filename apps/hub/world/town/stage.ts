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
import { goingFrom, heightIn, placedAt, pointIn } from "@/world/town/blocks";
import type { Going, Placed } from "@/world/town/blocks";
import { buildPieces } from "@/world/town/build";
import type { Solid } from "@/world/town/build";
import { createCrowd, placed } from "@/world/town/crowd";
import { isCrowded } from "@/world/town/drafts";
import { createLampMap, tileOf, TILES } from "@/world/town/ground";
import type { Piece } from "@/world/town/kit";
import { createMaterials } from "@/world/town/material";
import type { Heights, Patch, Town } from "@/world/town/plan";
import { pose } from "@/world/town/poses";
import type { Dress, Trade } from "@/world/town/trade";
import {
  drawGone,
  drawLying,
  kickOf,
  rideFrom,
  weighedIn,
} from "@/world/town/work";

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

const solidAsChosen = ({ paint, pet, sign, tone }: Choices) =>
  JSON.stringify([paint, pet, sign, tone]);

const STANDS: Vec3 = [1, 1, 1];

/**
 * A town as it stands on a page. All that stands still is one solid with a bone for each piece of it, so
 * that the pieces go to their new places from where they stood, and the geometry is built again only
 * where a lot is another one. What takes merged work away is one more, and the crowd is drawn in batches.
 */
export const openTown = <Own extends Town>(
  trade: Trade<Own>,
  { deep: low, road: roadAt, storeys }: Heights,
  first: Choices,
  crowded: number
) => {
  const root = new Group();
  const { acts, atlas, dish, ride, things, slips, sun: shines } = trade;
  const materials = createMaterials(atlas.texture);
  const { uniforms } = materials;
  const lampMap = createLampMap(storeys);

  const grounds = [0, 1].map(() => {
    const { material, wear } = materials.ground(TILES);
    const mesh = flat(material, 0);

    root.add(mesh);

    return { mesh, wear };
  });

  const [paving, road] = grounds.map(({ mesh }) => mesh);
  const page = flat(materials.page, -1);
  const spill = flat(materials.spill, -2);
  const crowd = createCrowd({ atlas, things }, materials, root, crowded);
  const sky = new HemisphereLight();
  const ambient = new AmbientLight();
  const sun = new DirectionalLight();

  const solid = new SkinnedMesh(
    new BufferGeometry(),
    trade.hasCuts === true ? materials.stencil : materials.still
  );

  const glass = new SkinnedMesh(new BufferGeometry(), materials.glass);
  const carrier = new SkinnedMesh(ride.geometry(), materials.still);
  const matrix = new Matrix4();
  const other = new Matrix4();
  const spot = new Vector3();

  let solidNow: Solid | null = null;
  let chosen = solidAsChosen(first);
  let dressed: Dress<Own> = trade.dress(first);
  let goings: ReadonlyMap<number, Going> = new Map();
  let isPlaced = false;
  let laid: { rooms: string; scene: Scene; town: Own } | null = null;
  let leaving: readonly Piece[] = [];
  let night = -1;
  let people = crowded;
  let pieces: readonly Piece[] = [];
  let settled = 1;
  let sizeBefore: Vec2 = [1, 1];
  let sizeNow: Vec2 = [1, 1];

  for (const mesh of [solid, carrier, glass]) {
    mesh.castShadow = mesh !== glass;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.boundingSphere = new Sphere();
  }

  solid.bind(skeletonOf(1), new Matrix4());
  glass.bind(solid.skeleton, new Matrix4());
  glass.renderOrder = 2;
  carrier.name = "ride";
  carrier.bind(skeletonOf(ride.parts + 1), new Matrix4());
  sun.castShadow = true;
  sun.shadow.mapSize.set(MAP, MAP);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  uniforms.uLamp.value = lampMap.texture;
  uniforms.uLampFrom.value.set(...lampMap.from);
  uniforms.uStoreys.value.set(storeys?.first ?? 0, storeys?.rise ?? 0);
  root.add(solid, carrier, page, spill, sky, ambient, sun, sun.target);
  atlas.keep();

  const now = (going: Going) => placedAt(going, settled);

  const boneAt = ({ block }: Going, at: Placed) => {
    const wide = at.w / block.w;
    const deep = at.d / block.d;

    return matrix
      .makeScale(wide, Math.max(at.high, 1e-4), deep)
      .setPosition(
        at.x - block.x * wide,
        at.y - (block.y ?? 0) * at.high,
        at.z - block.z * deep
      );
  };

  const pointAt = (part: number, x: number, z: number) => {
    const going = goings.get(part);

    return going === undefined
      ? ([x, z] satisfies Vec2)
      : pointIn(going, now(going), [x, z]);
  };

  const heightAt = (part: number, y: number) => {
    const going = goings.get(part);

    return going === undefined ? y : heightIn(going, now(going), y);
  };

  const patchNow = (key: string, patch: Patch) => {
    const going = goings.values().find(({ block }) => block.key === key);

    if (going === undefined) {
      return patch;
    }

    const { d, w, x, z } = now(going);

    return { ...patch, x: x + w / 2, z: z + d / 2 } satisfies Patch;
  };

  const townNow = (town: Own) =>
    settled === 1
      ? town
      : ({
          ...town,
          bay: patchNow("bay", town.bay),
          scale: patchNow("scale", town.scale),
          slips: patchNow("slips", town.slips),
        } satisfies Own);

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
    const own = deep - (laid?.town.road.d ?? 0);

    uniforms.uLampSize.value.set(w + 4, deep + 4);
    materials.half.set(w / 2, deep / 2);
    lay(spill, [w / 2, low - 0.012, deep / 2], [w + SPILL, deep + SPILL]);
    lay(page, [w / 2, low - 0.006, deep / 2], [w + PAGE, deep + PAGE]);

    const floors = laid?.town.floors ?? [
      { d: own, w, x: w / 2, y: 0, z: own / 2 },
      { d: deep - own, w, x: w / 2, y: roadAt, z: (own + deep) / 2 },
    ];

    for (const [index, floor] of floors.entries()) {
      const mesh = index === 0 ? paving : road;

      if (mesh !== undefined) {
        lay(mesh, [floor.x, floor.y + 0.003, floor.z], [floor.w, floor.d]);
      }
    }

    lampMap.paint(lamps, [w, deep], pointAt, heightAt);
    crowd.halos.start(halos.length + 40 + people * 3);

    for (const { at, ink, part, power, size: wide } of halos) {
      const [x, z] = pointAt(part, at[0], at[2]);

      crowd.halos.add([x, heightAt(part, at[1]), z], {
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
        [x, heightAt(part, at[1]), z],
        [wide[0] * 0.62, wide[1] * 0.62],
        power * up(part)
      );
    }

    for (const { at, ink, part, print, size: wide } of letters) {
      const [x, z] = pointAt(part, at[0], at[2]);

      crowd.print([x, heightAt(part, at[1]), z], wide, print, ink % 2 ** 24);
    }

    crowd.keepGround();
  };

  const build = (scene: Scene, town: Own) => {
    const isMoved = laid !== null && laid.town !== town;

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

    pieces = dressed.piecesOf(town, scene.rooms);

    const kept = new Set(pieces.map(({ key }) => key));

    if (isMoved) {
      leaving = [...had, ...leaving].filter(
        ({ key }) => !kept.has(key) && (before?.get(key)?.high ?? 0) > 0
      );

      const wide = mixed(sizeBefore[0], sizeNow[0], settled);
      const deep = mixed(sizeBefore[1], sizeNow[1], settled);

      sizeBefore = [wide, deep];
      sizeNow = [town.w, town.road.z + town.road.d / 2];
      settled = 0;
    } else if (laid === null) {
      sizeNow = [town.w, town.road.z + town.road.d / 2];
      sizeBefore = sizeNow;
    }

    solidNow = atlas.fitting(() =>
      buildPieces(atlas, [...pieces, ...leaving], {
        isCoarse: isCrowded(town.lots.length),
        line: dressed.line,
        toned: dressed.toned,
      })
    );
    goings = goingFrom(
      solidNow.built,
      before,
      new Set(leaving.map(({ key }) => key))
    );
    solid.geometry.dispose();
    glass.geometry.dispose();
    solid.geometry = solidNow.geometry;

    if (solidNow.glass === null) {
      root.remove(glass);
    } else {
      glass.geometry = solidNow.glass;
      root.add(glass);
    }

    solid.skeleton.dispose();
    solid.bind(skeletonOf(solidNow.parts + 1), new Matrix4());
    glass.bind(solid.skeleton, new Matrix4());
    isPlaced = false;
  };

  const shine = ({ road: front, tall = 0, w }: Own) => {
    const deep = front.z + front.d / 2;
    const half = Math.hypot(w, deep, tall) / 2 + 1.5;
    const { camera } = sun.shadow;

    sun.position.set(
      w / 2 + shines[0] * FAR,
      tall / 2 + shines[1] * FAR,
      deep / 2 + shines[2] * FAR
    );
    sun.target.position.set(w / 2, tall / 2, deep / 2);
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

    const moment = { idle: at.idle, kick: kickOf(weighedIn(at)), night };

    for (const { at: stands, motion, on, own } of solidNow.fittings.movers) {
      const { off = [0, 0, 0], size = STANDS, turn } = motion(moment);
      const base = solid.skeleton.bones[on];
      const [x, y, z] = stands;

      placed(other, [x + off[0], y + off[1], z + off[2]], turn, size);

      if (base !== undefined) {
        solid.skeleton.bones[own]?.matrixWorld.multiplyMatrices(
          base.matrixWorld,
          other
        );
      }
    }
  };

  const drive = (town: Own, at: Now) => {
    const began = rideFrom(at.gone, ride.boards);
    const ridden = ride.ridden(at.time - began, town, at);
    const { bones } = carrier.skeleton;

    placed(matrix, ridden.at, ridden.turn, ridden.size ?? STANDS);
    carrier.visible = ridden.isSeen;
    bones[0]?.matrixWorld.copy(matrix);

    for (const [index, part] of ridden.parts.entries()) {
      placed(other, part.at, part.turn, part.size ?? STANDS);
      bones[index + 1]?.matrixWorld.multiplyMatrices(matrix, other);
    }

    const inRide = (point: Vec3) => {
      const { x, y, z } = spot.set(...point).applyMatrix4(matrix);

      return [x, y, z] satisfies Vec3;
    };

    if (ridden.isSeen) {
      for (const { at: point, ...halo } of ridden.halos) {
        crowd.halos.add(inRide(point), halo);
      }

      crowd.blob(ridden.shade.at, ridden.shade.size, ridden.shade.power);
    }

    drawGone(crowd, at, {
      inRide,
      ride,
      slips,
      from: began,
      isLoaded: ridden.isLoaded,
      print: atlas.label("✓"),
      slipAt: (index) => slips.at(town, index),
    });
  };

  const from = new Color();
  const to = new Color();

  const between = (ink: Color, day: number, dark: number) =>
    ink.copy(from.setHex(day)).lerp(to.setHex(dark), night);

  const lit = (next: number) => {
    const { day, night: dark } = dressed.light;

    night = next;
    uniforms.uNight.value = next;
    uniforms.uLampPower.value = mixed(day.lamp, dark.lamp, next);
    uniforms.uRim.value = mixed(day.rim, dark.rim, next);
    between(uniforms.uRimInk.value, day.rimInk, dark.rimInk);
    between(materials.warm, day.spill, dark.spill);
    sun.intensity = mixed(day.sunPower, dark.sunPower, next);
    sun.shadow.intensity = mixed(day.shadow, dark.shadow, next);
    between(sun.color, day.sun, dark.sun);
    sky.intensity = mixed(day.skyPower, dark.skyPower, next);
    between(sky.color, day.sky, dark.sky);
    between(sky.groundColor, day.skyFrom, dark.skyFrom);
    ambient.intensity = mixed(day.ambient, dark.ambient, next);
    materials.page.opacity = mixed(0.2, 0.4, next);
    between(materials.page.color, 0x4a_34_24, 0x00_00_00);
  };

  const pave = () => {
    for (const [at, { wear }] of grounds.entries()) {
      const paint = dressed.grounds[at === 0 ? 0 : 1];

      wear(tileOf(paint));
    }
  };

  pave();

  return {
    root,
    dispose: () => {
      crowd.dispose();
      materials.dispose();
      atlas.dispose();
      lampMap.texture.dispose();
      solid.skeleton.dispose();
      carrier.skeleton.dispose();
      sun.shadow.dispose();
      sun.dispose();
      sky.dispose();
      ambient.dispose();

      for (const mesh of [solid, glass, carrier, paving, road, page, spill]) {
        mesh?.geometry.dispose();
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

      const town = townNow(laid.town);

      moveParts(at);

      for (const actor of at.actors) {
        pose(crowd, actor, at, dressed.castOf, acts);
      }

      drawLying(crowd, dish(town), at);
      drive(town, at);
      crowd.end();
    },
    dress: (next: Choices) => {
      const { tone } = dressed;
      const was = chosen;

      chosen = solidAsChosen(next);
      dressed = trade.dress(next);

      if (dressed.tone !== tone) {
        crowd.undress();
        pave();
        lit(night);
      }

      if (laid !== null && chosen !== was) {
        build(laid.scene, laid.town);
      }
    },
    light: (next: number) => {
      if (next !== night) {
        lit(next);
      }
    },
    set: (scene: Scene, town: Own) => {
      const rooms = roomsAsBuilt(scene);

      if (laid?.town !== town || laid.rooms !== rooms) {
        build(scene, town);
        shine(town);
      }

      if (scene.folks.length > people) {
        people = scene.folks.length;
        isPlaced = false;
      }

      laid = { rooms, scene, town };
      crowd.reserve(scene.folks.length + 8, scene.parcels.length + 8);
    },
    simplify: () => {
      sun.castShadow = false;
    },
  } satisfies Stage<Own>;
};
