import { z } from "zod";

import {
  BACKUP_SETTINGS,
  newSealKey,
  unseal,
} from "../../../../packages/machine/src/seal.ts";
import type { SealKey } from "../../../../packages/machine/src/seal.ts";

const { key, sealed } = z
  .object({
    key: z.object({ key: z.string(), sealTo: z.string() }).nullable(),
    sealed: z.array(
      z.object({
        at: z.union([
          z.literal(BACKUP_SETTINGS),
          z.object({ name: z.string(), project: z.string() }),
        ]),
        value: z.string(),
      })
    ),
  })
  .parse(await Bun.stdin.json());

const openedWith = async (
  by: SealKey,
  { at, value }: (typeof sealed)[number]
) => {
  try {
    return await unseal(by, at, value);
  } catch {
    return null;
  }
};

process.stdout.write(
  JSON.stringify(
    key === null
      ? await newSealKey()
      : await Promise.all(
          sealed.map(async (each) => await openedWith(key, each))
        )
  )
);
