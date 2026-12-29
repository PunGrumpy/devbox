import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { snapshotSchema } from "@/lib/machines";

import {
  MAX_SETS,
  nameTrouble,
  secretsIn,
  setTroubles,
  whatTrouble,
} from "../../../packages/machine/src/dotfiles";
import { DATASETS } from "../dev/datasets";
import { dotfilesRoute, takeDotfiles } from "../dev/dotfiles";
import { DEVBOX_SET, shelfOf } from "../dev/dotfiles-sets";
import { askForDotfiles } from "./support/dotfiles-asks";
import type { Asking } from "./support/dotfiles-asks";

const HAS = {
  changed: [".config/starship.toml"],
  hash: "a".repeat(64),
  hub: "made-up-key",
  later: true,
  more: 2,
  own: [{ lines: 3, path: ".zshrc" }],
  set: "0123456789ab",
  version: 4,
};

const saidSchema = z.object({
  snapshots: z.array(z.string()),
  told: z.array(z.object({ body: z.json(), status: z.number() })),
});

let real: z.infer<typeof saidSchema> = { snapshots: [], told: [] };

beforeAll(async () => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "dotfiles.ts")],
    { stdin: Response.json([HAS, null]) }
  );

  real = saidSchema.parse(await new Response(ran.stdout).json());
});

const fakeOf = (dataset: string) =>
  (async (method, at, body) => {
    const request = new Request(`https://hub.example.com${at}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { cookie: `devbox-data=${dataset}` },
      method,
    });

    const parts = at.split("/").slice(3);

    const response =
      parts[0] === "take"
        ? await takeDotfiles(request)
        : await dotfilesRoute(request, ...parts);

    return { body: await response.text(), status: response.status };
  }) satisfies Asking;

describe("the dotfiles of the hub the page is made against", () => {
  test("are saved, refused, given and removed as the real one does, in its words", async () => {
    const fake = await askForDotfiles(fakeOf("empty"));

    expect(real.told.length).toBeGreaterThan(40);
    expect(fake).toEqual(real.told);
  });

  test.each(DATASETS)("are ones a hub would have taken, in %s", (dataset) => {
    const { machines, sets } = shelfOf(dataset);
    const hashes = [...sets, DEVBOX_SET].flatMap(({ versions }) => versions);

    const troubles = sets.flatMap(({ id, name, versions }) => {
      const numbers = versions.map(({ n }) => n);

      return [
        ...(/^[0-9a-f]{12}$/u.test(id) ? [] : [id]),
        ...[nameTrouble(name)].filter((why) => why !== null),
        ...versions.flatMap(({ set, what }) => [
          ...[whatTrouble(what)].filter((why) => why !== null),
          ...setTroubles(set),
          ...set.files.flatMap(({ text }) => secretsIn(text)),
        ]),
        ...(new Set(versions.map(({ hash }) => hash)).size === versions.length
          ? []
          : [`two versions of ${name} are the same`]),
        ...(numbers.every(
          (n, index) => index === 0 || n + 1 === numbers[index - 1]
        )
          ? []
          : [`${name} skips a version`]),
      ];
    });

    expect(troubles).toEqual([]);
    expect(sets.length).toBeLessThanOrEqual(MAX_SETS);
    expect(
      [...machines.values()].filter(
        ({ hash }) => !hashes.some((version) => version.hash === hash)
      )
    ).toEqual([]);
  });
});

describe("what a machine says of its dotfiles", () => {
  test("reaches the page as the hub sends it", () => {
    const [has, none] = real.snapshots.map((body) =>
      snapshotSchema
        .parse(JSON.parse(body))
        .machines.flatMap(({ dotfiles }) =>
          dotfiles === undefined ? [] : [dotfiles]
        )
    );

    expect(has).toEqual([HAS]);
    expect(none).toEqual([null]);
  });
});
