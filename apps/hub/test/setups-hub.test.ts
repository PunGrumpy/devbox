import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { seeded } from "../../../packages/cli/test/search/search";
import { nameTrouble } from "../../../packages/machine/src/dotfiles";
import { DATASETS } from "../dev/datasets";
import { isFit, setupsRoute } from "../dev/setups";
import { putShelf, rowsOf, shelfIn } from "../dev/shelves";
import { askForSetups, HUB_MACHINES } from "./support/setups-asks";
import type { Asking } from "./support/setups-asks";

const SEEDS = [1, 2, 3, 4, 5, 6];

const toldSchema = z.array(
  z.array(z.object({ body: z.json(), status: z.number() }))
);

let real: z.infer<typeof toldSchema> = [];

beforeAll(async () => {
  const ran = Bun.spawn([
    process.execPath,
    path.join(import.meta.dir, "hub-side", "setups.ts"),
    ...SEEDS.map(String),
  ]);

  real = toldSchema.parse(await new Response(ran.stdout).json());
});

const fake = (async (method, at, body) => {
  const request = new Request(`https://hub.example.com${at}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { cookie: "devbox-data=empty" },
    method,
  });

  const { pathname } = new URL(request.url);

  const response = await setupsRoute(
    request,
    pathname.split("/").slice(3),
    HUB_MACHINES
  );

  return { body: await response.text(), status: response.status };
}) satisfies Asking;

describe("the setups of the hub the page is made against", () => {
  test.each(SEEDS)(
    "are made, changed, refused and stopped as the real one does, in its words, with seed %d",
    async (seed) => {
      putShelf("empty", { machines: new Map(), sets: [] });

      const told = await askForSetups(fake, seeded(seed), 120);
      const at = SEEDS.indexOf(seed);

      expect(told.length).toBeGreaterThan(140);
      expect(told).toEqual(real[at] ?? []);
    }
  );

  test.each(DATASETS)("are ones a hub would have made, in %s", (dataset) => {
    const { sets } = shelfIn(dataset);
    const machines = sets.flatMap((kept) => rowsOf(kept).machines);

    const troubles = sets.flatMap((kept) => {
      const { keeps, machines: sharing, things } = rowsOf(kept);

      return [
        ...[nameTrouble(kept.name)].filter((why) => why !== null),
        ...[...things, ...keeps].flatMap((thing) =>
          isFit(thing) ? [] : [`no hub takes ${thing.kind} ${thing.id}`]
        ),
        ...keeps.flatMap(({ machine }) =>
          sharing.some(({ name }) => name === machine)
            ? []
            : [`${machine} does not share ${kept.name}`]
        ),
      ];
    });

    expect(troubles).toEqual([]);
    expect(new Set(machines.map(({ name }) => name)).size).toBe(
      machines.length
    );
  });
});
