import { z } from "zod";

import { isBlueprint } from "../../../../packages/cli/test/support/blueprints.ts";

const samples = z.record(z.string(), z.unknown()).parse(await Bun.stdin.json());

process.stdout.write(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(samples).map(([name, blueprint]) => [
        name,
        isBlueprint(JSON.stringify(blueprint)) ? "taken" : "refused",
      ])
    )
  )
);
