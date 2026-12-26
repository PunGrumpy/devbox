import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeMachine } from "../../../../packages/cli/test/support/host.ts";
import { devbox } from "../../../../packages/cli/test/support/run.ts";

const samples = await Bun.stdin.json();

const verdictOf = async (blueprint) => {
  const machine = makeMachine();
  const file = path.join(machine.base, "blueprint.json");
  writeFileSync(file, JSON.stringify(blueprint));

  const { code, err } = await devbox(
    { HOME: machine.home, PATH: "/usr/bin:/bin" },
    ["provision", "render", file, "--out", path.join(machine.base, "out")],
    { machine }
  );

  if (code === 0) {
    return "taken";
  }

  return err.includes("is not a blueprint") ? "refused" : err;
};

const verdicts = await Promise.all(
  Object.entries(samples).map(async ([name, blueprint]) => [
    name,
    await verdictOf(blueprint),
  ])
);

process.stdout.write(JSON.stringify(Object.fromEntries(verdicts)));
