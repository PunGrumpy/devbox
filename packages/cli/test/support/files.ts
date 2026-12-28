import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import type { FakeMachine } from "./host.ts";
import { readJson } from "./json.ts";

/** Writes `file`, and makes the folder it goes in. */
export const write = (file: string, text = "") => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** Where `devbox up` records the machine it set up. */
export const recordFile = (m: FakeMachine) =>
  path.join(m.home, ".config", "devbox", "machine.json");

/** The flags `devbox up` recorded on `m`. */
export const recordedUp = (m: FakeMachine) =>
  readJson(
    Schema.Struct({ up: Schema.Array(Schema.String) }),
    readFileSync(recordFile(m), "utf-8")
  ).up;

export const dataOf = (m: FakeMachine) => path.join(m.base, "data");

/** Records `m` as edge-7 with its data in `dataOf(m)`, as `devbox up` with the flags `up` does. */
export const recordUp = (
  m: FakeMachine,
  up: readonly string[] = ["--data", dataOf(m)]
) => {
  write(
    recordFile(m),
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: dataOf(m),
      baseDir: path.join(dataOf(m), ".t3"),
      t3: path.join(dataOf(m), ".local", "bin", "t3"),
      up,
    })
  );
};
