import { z } from "zod";

import { projectAskOf } from "../../../../packages/machine/src/project.ts";

const samples = z.record(z.string(), z.unknown()).parse(await Bun.stdin.json());

const verdictOf = (spec: string) => {
  const { _tag } = projectAskOf({ by: "sam", spec });

  return _tag === "Success" ? "taken" : "refused";
};

process.stdout.write(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(samples).map(([name, spec]) => [
        name,
        verdictOf(JSON.stringify(spec)),
      ])
    )
  )
);
