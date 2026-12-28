import { z } from "zod";

import { DEFAULT_SOURCES } from "../../../../packages/cli/src/backup/config.ts";
import {
  MOST_SEALED_CHARS,
  placeOf,
  SETUP_CODES,
  SETUP_STEPS,
} from "../../../../packages/machine/src/backup-settings.ts";
import {
  BACKUP_SETTINGS,
  newSealKey,
  seal,
} from "../../../../packages/machine/src/seal.ts";

const places = z.array(z.string()).parse(await Bun.stdin.json());

const { sealTo } = await newSealKey();

const longest = places.toSorted((a, b) => b.length - a.length).at(0) ?? "";
const sealed = await seal(sealTo, BACKUP_SETTINGS, longest);

process.stdout.write(
  JSON.stringify({
    codes: SETUP_CODES,
    fits: sealed.length <= MOST_SEALED_CHARS,
    sources: DEFAULT_SOURCES.split("\n").flatMap((line) =>
      line === "" || line.startsWith("#") ? [] : [line.split(/\s/u)[0]]
    ),
    steps: SETUP_STEPS,
    takes: places.map((text) => placeOf(text)._tag === "Some"),
  })
);
