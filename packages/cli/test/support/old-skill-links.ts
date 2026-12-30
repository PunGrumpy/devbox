import { readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";

import { itself, orNull } from "../../src/clean/folder.ts";

/**
 * What a devbox from before a press could link did to `home` when it linked the skills it chose, by the
 * text of each link alone. `data` holds the default Claude home.
 */
export const linkedByOldDevbox = (
  data: string,
  home: string,
  chosen: readonly string[]
) => {
  const dir = path.join(data, ".claude", "skills");
  const into = path.join(home, "skills");

  const linked = (orNull(() => readdirSync(into)) ?? []).filter((name) => {
    const target = orNull(() => readlinkSync(path.join(into, name)));

    return target !== null && path.dirname(target) === dir;
  });

  for (const name of new Set([...chosen, ...linked])) {
    const link = path.join(into, name);
    const source = path.join(dir, name);
    const isIts = linked.includes(name);

    if (!isIts && itself(link) !== null) {
      continue;
    }

    if (isIts && (!chosen.includes(name) || readlinkSync(link) !== source)) {
      unlinkSync(link);
    }

    if (chosen.includes(name) && itself(link) === null) {
      orNull(() => {
        symlinkSync(source, link);
      });
    }
  }
};
