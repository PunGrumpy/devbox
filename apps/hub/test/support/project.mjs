import { projectAskOf } from "../../../../packages/machine/src/project.ts";

const samples = await Bun.stdin.json();

const verdictOf = (spec) => {
  const { _tag } = projectAskOf({ by: "sam", spec: JSON.stringify(spec) });

  return _tag === "Success" ? "taken" : "refused";
};

process.stdout.write(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(samples).map(([name, spec]) => [name, verdictOf(spec)])
    )
  )
);
