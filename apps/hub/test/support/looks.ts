import { PRESETS } from "@/lib/factory-look";
import type { PresetId } from "@/lib/factory-look";

/** The look of the preset with `id`. */
export const lookOf = (id: PresetId) => {
  const preset = PRESETS.find((each) => each.id === id);

  if (preset === undefined) {
    throw new Error(`There is no preset ${id}.`);
  }

  return preset.look;
};
