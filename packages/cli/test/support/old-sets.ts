import { hashOf, manifestOf, manifestText } from "@devbox/machine/dotfiles.ts";
import type { DotSet } from "@devbox/machine/dotfiles.ts";
import { Option } from "effect";

import { fileName, versionName } from "../../src/hub/dotfiles-store.ts";
import type { Sql } from "../../src/hub/record.ts";
import type { Sealer } from "../../src/hub/sealed.ts";
import { inTurn } from "./setup-hub.ts";

const OLD_TABLES = [
  `CREATE TABLE dotfiles_set (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    made_at INTEGER NOT NULL
  )`,
  `CREATE TABLE dotfiles_version (
    set_id TEXT NOT NULL,
    n INTEGER NOT NULL,
    hash TEXT NOT NULL,
    by TEXT NOT NULL,
    at INTEGER NOT NULL,
    what TEXT NOT NULL,
    manifest TEXT NOT NULL,
    files TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    PRIMARY KEY (set_id, n)
  )`,
  `CREATE TABLE dotfiles_file (
    sha256 TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    bytes INTEGER NOT NULL
  )`,
];

/**
 * The tables of a hub from before the lists left the version, with `versions` of one set in them.
 * Answers the hash of each version, which a machine that took it says it has.
 */
export const oldSet = async (
  sql: Sql,
  sealer: Option.Option<Sealer>,
  id: string,
  versions: readonly DotSet[]
) => {
  const { seal } = Option.getOrThrow(sealer);

  for (const table of OLD_TABLES) {
    sql(table);
  }

  sql(
    "INSERT INTO dotfiles_set (id, name, made_at) VALUES (?, ?, ?)",
    id,
    "Everyday",
    1
  );

  return await inTurn(versions, async (set, i) => {
    const manifest = await manifestOf(set);
    const hash = await hashOf(manifest);

    await inTurn(manifest.files, async ({ bytes, sha256 }, at) => {
      sql(
        "INSERT OR IGNORE INTO dotfiles_file (sha256, text, bytes) VALUES (?, ?, ?)",
        sha256,
        await seal(fileName(sha256), set.files[at]?.text ?? ""),
        bytes
      );
    });

    sql(
      "INSERT INTO dotfiles_version (set_id, n, hash, by, at, what, manifest, files, bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      i + 1,
      hash,
      "user-4242",
      i + 2,
      "Made up",
      await seal(versionName(id, i + 1), manifestText(manifest)),
      JSON.stringify(manifest.files.map(({ sha256 }) => sha256)),
      0
    );

    return hash;
  });
};
