import type { Atlas } from "@/world/town/atlas";
import { createKit } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";
import { createMesher } from "@/world/town/mesher";
import type { MesherLook } from "@/world/town/mesher";

/** Builds `pieces` into one solid, with the lights and the dark that go with them. */
export const buildPieces = (
  atlas: Atlas,
  pieces: readonly Piece[],
  look: MesherLook
) => {
  const kit = createKit(createMesher(atlas.white, look), atlas);

  for (const { build, ...block } of pieces) {
    kit.piece(block, () => {
      build(kit);
    });
  }

  const geometry = kit.m.build();

  return {
    geometry,
    built: kit.built,
    fittings: kit.fittings,
    glass: kit.m.glass(geometry),
    parts: kit.parts(),
  };
};

export type Solid = ReturnType<typeof buildPieces>;
