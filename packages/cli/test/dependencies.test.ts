import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import { readJson } from "./support/json.ts";

const ROOT = path.join(import.meta.dir, "../../..");

const Names = Schema.optional(Schema.Record(Schema.String, Schema.String));

const Needs = Schema.Struct({
  dependencies: Names,
  optionalDependencies: Names,
  optionalPeers: Schema.optional(Schema.Array(Schema.String)),
});

const Lock = Schema.Struct({
  workspaces: Schema.Record(
    Schema.String,
    Schema.Struct({ ...Needs.fields, name: Schema.String })
  ),
  packages: Schema.Record(Schema.String, Schema.Array(Schema.Unknown)),
});

const isNeeds = Schema.is(Needs);

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf-8");

const lock = Schema.decodeUnknownSync(Lock)(Bun.JSONC.parse(read("bun.lock")));

const NOTHING: typeof Needs.Type = {};

const needsOf = (name: string) => {
  const workspace = Object.values(lock.workspaces).find(
    (each) => each.name === name
  );

  const listed = lock.packages[name]?.[2];

  return workspace ?? (isNeeds(listed) ? listed : NOTHING);
};

const installedFrom = (name: string, found = new Set<string>()) => {
  if (!found.has(name)) {
    found.add(name);
    const { dependencies, optionalDependencies } = needsOf(name);

    for (const next of Object.keys({
      ...dependencies,
      ...optionalDependencies,
    })) {
      installedFrom(next, found);
    }
  }

  return found;
};

const installed = installedFrom("devbox");

const doneWithout = new Set(
  [...installed].flatMap((name) => needsOf(name).optionalPeers ?? [])
);

const loaded = async () => {
  const { metafile } = await Bun.build({
    entrypoints: [path.join(ROOT, "packages/cli/src/cli.ts")],
    metafile: true,
    target: "bun",
  });

  return new Set(
    Object.keys(metafile?.inputs ?? {}).flatMap((file) => {
      const [scope = "", name = ""] =
        file.split("node_modules/").slice(1).at(-1)?.split("/") ?? [];

      return scope.startsWith("@") ? [`${scope}/${name}`] : [scope];
    })
  ).difference(new Set([""]));
};

describe("the packages a machine gets", () => {
  let needed: ReadonlySet<string>;

  beforeAll(async () => {
    needed = await loaded();
  }, 60_000);

  test("hold every one the CLI loads, on whatever command", () => {
    expect(needed.size).toBeGreaterThan(10);
    expect([...needed.difference(installed).difference(doneWithout)]).toEqual(
      []
    );
  });

  test("share only zod with the hub page, whose own are four fifths of the size", () => {
    const { dependencies } = readJson(Needs, read("apps/hub/package.json"));

    const shared = [...installed].filter(
      (name) => name in (dependencies ?? {})
    );

    expect(shared).toEqual(["zod"]);
  });

  test.each(["install.sh", ".github/workflows/ci.yml"])(
    "are what %s installs",
    (file) => {
      const lines = read(file)
        .split("\n")
        .filter((line) => line.includes("--filter devbox"));

      expect(lines).not.toBeEmpty();
      expect(lines.filter((line) => !line.includes("--omit=peer"))).toEqual([]);
    }
  );
});
