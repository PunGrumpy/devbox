import { randomBytes } from "node:crypto";

import {
  isSameName,
  MAX_HUB_BYTES,
  MAX_SETS,
  MAX_VERSIONS,
} from "@devbox/machine/dotfiles.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Array as Arr, Option, Schema } from "effect";

import { DEVBOX_SET } from "./devbox-dotfiles.ts";
import { urlDigest } from "./digest.ts";
import { CODE_MS } from "./enroll.ts";
import type { HubDatabase } from "./record.ts";
import type { Sealer } from "./sealed.ts";
import { madeOnce } from "./table.ts";

/** For a machine, whose database only its owner reads. */
export const NOT_SEALED: Sealer = {
  open: async (_name, sealed) => await Promise.resolve(Option.some(sealed)),
  seal: async (_name, text) => await Promise.resolve(text),
};

const TABLES = [
  `CREATE TABLE IF NOT EXISTS dotfiles_set (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    made_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dotfiles_version (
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
  `CREATE TABLE IF NOT EXISTS dotfiles_file (
    sha256 TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    bytes INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dotfiles_code (
    digest TEXT PRIMARY KEY,
    set_id TEXT NOT NULL,
    n INTEGER NOT NULL,
    by TEXT NOT NULL,
    login TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dotfiles_machine (
    machine TEXT PRIMARY KEY COLLATE NOCASE,
    set_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
];

const SetRow = Schema.Struct({ id: Schema.String, name: Schema.String });

const VersionRow = Schema.Struct({
  set: Schema.String,
  n: Schema.Number,
  hash: Schema.String,
  by: Schema.String,
  at: Schema.Number,
  what: Schema.String,
  files: Schema.Number,
  bytes: Schema.Number,
});

export type VersionRow = typeof VersionRow.Type;

const FileRow = Schema.Struct({ sha256: Schema.String, text: Schema.String });

const CodeRow = Schema.Struct({
  set: Schema.String,
  n: Schema.Number,
  by: Schema.String,
  login: Schema.String,
  expiresAt: Schema.Number,
});

const MachineRow = Schema.Struct({
  machine: Schema.String,
  set: Schema.String,
  hash: Schema.String,
  at: Schema.Number,
});

const rowsOf = <A, E>(schema: Schema.Codec<A, E>) =>
  Schema.decodeUnknownSync(Schema.Array(schema));

const setsIn = rowsOf(SetRow);
const versionsIn = rowsOf(VersionRow);
const filesIn = rowsOf(FileRow);
const codesIn = rowsOf(CodeRow);
const machinesIn = rowsOf(MachineRow);
const manifestsIn = rowsOf(Schema.Struct({ manifest: Schema.String }));
const sumsIn = rowsOf(Schema.Struct({ bytes: Schema.Number }));
const hashesIn = rowsOf(Schema.Struct({ sha256: Schema.String }));

const VERSION =
  "set_id AS 'set', n, hash, by, at, what, json_array_length(files) AS files, bytes";

/**
 * A version to keep: its manifest and the files whose text came with it, sealed. One the hub has already
 * is sealed again, since an older key may have sealed it.
 */
export interface Saving {
  readonly id: string;
  readonly name: string;
  /** The version it was made from, or null for the first of a new set. */
  readonly from: number | null;
  readonly hash: string;
  readonly by: string;
  readonly what: string;
  readonly manifest: string;
  /** The SHA-256 of each of its files. */
  readonly files: readonly string[];
  readonly bytes: number;
  readonly added: readonly {
    readonly sha256: string;
    readonly text: string;
    readonly bytes: number;
  }[];
}

/** Why the hub did not keep a version, all of which another person's save can bring about. */
export type NotKept =
  | "gone"
  | "newer"
  | "name-taken"
  | "too-many-sets"
  | "hub-full"
  | "file-gone";

/** Who made a code, and for which version. */
export type Coded = typeof CodeRow.Type;

export const versionName = (id: string, n: number) =>
  `dotfiles-version:${id}/${n}`;

export const fileName = (sha256: string) => `dotfiles-file:${sha256}`;

const ID_BYTES = 6;

/** An id no set had before, so what was sealed for one never opens as another's. */
export const newSetId = () => randomBytes(ID_BYTES).toString("hex");

const CODE_BYTES = 16;

const MACHINES =
  "SELECT machine, set_id AS 'set', hash, at FROM dotfiles_machine ORDER BY machine";

/** What a hub's snapshot says of a machine and its dotfiles. */
export type Listed = Pick<Machine, "dotfiles" | "name">;

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const DROP_UNNAMED = `DELETE FROM dotfiles_file WHERE sha256 NOT IN (
  SELECT named.value FROM dotfiles_version, json_each(dotfiles_version.files) AS named
)`;

const DROP_OLD = `DELETE FROM dotfiles_version WHERE set_id = ?
  AND n <= (SELECT MAX(n) FROM dotfiles_version WHERE set_id = ?) - ?
  AND hash NOT IN (SELECT hash FROM dotfiles_machine WHERE set_id = ?)`;

/** Each throws when the hub's database does not answer. */
export interface Dotfiles {
  /** None on a hub with nothing to seal a file with. */
  readonly sealer: Option.Option<Sealer>;
  readonly sets: () => readonly (typeof SetRow.Type)[];
  readonly newest: (id: string) => Option.Option<VersionRow>;
  /** Every version of every set, the newest of each first. */
  readonly versions: () => readonly VersionRow[];
  readonly version: (id: string, n: number) => Option.Option<VersionRow>;
  /** The manifest of a version, sealed under `versionName`. */
  readonly manifest: (id: string, n: number) => Option.Option<string>;
  /** Those of the files the hub has, sealed under `fileName`. */
  readonly files: (
    hashes: readonly string[]
  ) => readonly (typeof FileRow.Type)[];
  /**
   * Keeps a version, or says why not. One that holds what the newest does only gives the set its
   * name. The oldest go past `MAX_VERSIONS`, but for those a machine has.
   */
  readonly keep: (saving: Saving, now: number) => NotKept | null;
  /** Whether there was one. The machines that have it keep their files. */
  readonly remove: (id: string) => boolean;
  /** A one-time code for a version, until it expires. Only a hash of the code is kept. */
  readonly code: (
    coded: Omit<Coded, "expiresAt">,
    now: number
  ) => { readonly code: string; readonly expiresAt: number };
  /** What a code was made for. It is spent whether or not it had expired. */
  readonly spend: (code: string, now: number) => Option.Option<Coded>;
  /**
   * Notes the set each machine says it has, so the hub still knows once the machine is offline. A
   * machine it no longer lists goes, as does one that says it has none or another hub's.
   */
  readonly heard: (
    machines: readonly Listed[],
    key: string | null,
    now: number
  ) => void;
  readonly machines: () => readonly (typeof MachineRow.Type)[];
}

/**
 * The sets a hub keeps, their versions, and which machine has which. A file is one row, however many
 * versions hold it, and goes with the last of them.
 */
export const dotfilesIn = (
  { atomically, sql }: HubDatabase,
  sealer: Option.Option<Sealer>
) => {
  const ready = madeOnce(() => {
    for (const table of TABLES) {
      sql(table);
    }
  });

  const asking = (...asked: Parameters<typeof sql>) => {
    ready();

    return sql(...asked);
  };

  const sets = () =>
    setsIn(asking("SELECT id, name FROM dotfiles_set ORDER BY made_at, id"));

  const newest = (id: string) =>
    Arr.head(
      versionsIn(
        asking(
          `SELECT ${VERSION} FROM dotfiles_version WHERE set_id = ? ORDER BY n DESC LIMIT 1`,
          id
        )
      )
    );

  const having = (hashes: readonly string[]) =>
    new Set(
      hashesIn(
        asking(
          "SELECT sha256 FROM dotfiles_file WHERE sha256 IN (SELECT value FROM json_each(?))",
          JSON.stringify(hashes)
        )
      ).map(({ sha256 }) => sha256)
    );

  const allBytes = () =>
    sumsIn(
      asking("SELECT COALESCE(SUM(bytes), 0) AS bytes FROM dotfiles_file")
    )[0]?.bytes ?? 0;

  const notKept = ({ added, files, from, id, name }: Saving) => {
    const all = sets();
    const others = all.filter((set) => set.id !== id);
    const latest = Option.map(newest(id), ({ n }) => n);

    if (from === null && all.length >= MAX_SETS) {
      return "too-many-sets" satisfies NotKept;
    }

    if (from !== null && Option.isNone(latest)) {
      return "gone" satisfies NotKept;
    }

    if (from !== null && Option.getOrNull(latest) !== from) {
      return "newer" satisfies NotKept;
    }

    const taken = [DEVBOX_SET, ...others.map((set) => set.name)];

    if (taken.some((other) => isSameName(other, name))) {
      return "name-taken" satisfies NotKept;
    }

    const held = having(files);
    const comes = new Set(added.map(({ sha256 }) => sha256));

    if (!files.every((file) => held.has(file) || comes.has(file))) {
      return "file-gone" satisfies NotKept;
    }

    const more = added.reduce(
      (sum, { bytes, sha256 }) => sum + (held.has(sha256) ? 0 : bytes),
      0
    );

    return allBytes() + more > MAX_HUB_BYTES
      ? ("hub-full" satisfies NotKept)
      : null;
  };

  const named = ({ from, id, name }: Saving, now: number) => {
    if (from === null) {
      asking(
        "INSERT INTO dotfiles_set (id, name, made_at) VALUES (?, ?, ?)",
        id,
        name,
        now
      );
    } else {
      asking(
        "UPDATE dotfiles_set SET name = ? WHERE id = ? AND name <> ?",
        name,
        id,
        name
      );
    }
  };

  const isNewest = ({ hash, id }: Saving) =>
    Option.exists(newest(id), (latest) => latest.hash === hash);

  return {
    sealer,
    sets,
    newest,
    versions: () =>
      versionsIn(
        asking(
          `SELECT ${VERSION} FROM dotfiles_version ORDER BY set_id, n DESC`
        )
      ),
    version: (id: string, n: number) =>
      Arr.head(
        versionsIn(
          asking(
            `SELECT ${VERSION} FROM dotfiles_version WHERE set_id = ? AND n = ?`,
            id,
            n
          )
        )
      ),
    manifest: (id: string, n: number) =>
      Option.map(
        Arr.head(
          manifestsIn(
            asking(
              "SELECT manifest FROM dotfiles_version WHERE set_id = ? AND n = ?",
              id,
              n
            )
          )
        ),
        ({ manifest }) => manifest
      ),
    files: (hashes: readonly string[]) =>
      filesIn(
        asking(
          "SELECT sha256, text FROM dotfiles_file WHERE sha256 IN (SELECT value FROM json_each(?))",
          JSON.stringify(hashes)
        )
      ),
    keep: (saving: Saving, now: number) =>
      atomically(() => {
        const why = notKept(saving);

        if (why !== null) {
          return why;
        }

        named(saving, now);

        if (isNewest(saving)) {
          return null;
        }

        const { added, by, bytes, files, from, hash, id, manifest, what } =
          saving;

        for (const file of added) {
          asking(
            "INSERT INTO dotfiles_file (sha256, text, bytes) VALUES (?, ?, ?) ON CONFLICT (sha256) DO UPDATE SET text = excluded.text",
            file.sha256,
            file.text,
            file.bytes
          );
        }

        asking(
          "INSERT INTO dotfiles_version (set_id, n, hash, by, at, what, manifest, files, bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          id,
          (from ?? 0) + 1,
          hash,
          by,
          now,
          what,
          manifest,
          JSON.stringify(files),
          bytes
        );
        asking(DROP_OLD, id, id, MAX_VERSIONS, id);
        asking(DROP_UNNAMED);

        return null;
      }),
    remove: (id: string) =>
      atomically(() => {
        const [gone] = asking(
          "DELETE FROM dotfiles_set WHERE id = ? RETURNING id",
          id
        );

        for (const table of ["version", "code", "machine"]) {
          asking(`DELETE FROM dotfiles_${table} WHERE set_id = ?`, id);
        }

        asking(DROP_UNNAMED);

        return gone !== undefined;
      }),
    code: ({ by, login, n, set }: Omit<Coded, "expiresAt">, now: number) => {
      const code = randomBytes(CODE_BYTES).toString("base64url");
      const expiresAt = now + CODE_MS;

      atomically(() => {
        asking("DELETE FROM dotfiles_code WHERE expires_at <= ?", now);
        asking(
          "INSERT INTO dotfiles_code (digest, set_id, n, by, login, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
          urlDigest(code),
          set,
          n,
          by,
          login,
          expiresAt
        );
      });

      return { code, expiresAt };
    },
    spend: (code: string, now: number) =>
      Option.filter(
        Arr.head(
          codesIn(
            asking(
              `DELETE FROM dotfiles_code WHERE digest = ? RETURNING set_id AS 'set', n, by, login, expires_at AS expiresAt`,
              urlDigest(code)
            )
          )
        ),
        ({ expiresAt }) => expiresAt > now
      ),
    heard: (machines: readonly Listed[], key: string | null, now: number) => {
      const before = machinesIn(asking(MACHINES));
      const listed = new Set(machines.map(({ name }) => name.toLowerCase()));

      const gone = before.filter(
        ({ machine }) => !listed.has(machine.toLowerCase())
      );

      const said = machines.flatMap(({ dotfiles, name }) =>
        dotfiles === undefined
          ? []
          : [{ name, has: dotfiles?.hub === key ? dotfiles : null }]
      );

      const lost = said.filter(
        ({ has, name }) =>
          has === null && before.some(({ machine }) => isMachine(machine, name))
      );

      for (const name of [
        ...gone.map(({ machine }) => machine),
        ...lost.map((machine) => machine.name),
      ]) {
        asking("DELETE FROM dotfiles_machine WHERE machine = ?", name);
      }

      for (const { has, name } of said) {
        const last = before.find(({ machine }) => isMachine(machine, name));

        if (has !== null && (last?.set !== has.set || last.hash !== has.hash)) {
          asking(
            "INSERT INTO dotfiles_machine (machine, set_id, hash, at) VALUES (?, ?, ?, ?) ON CONFLICT (machine) DO UPDATE SET set_id = excluded.set_id, hash = excluded.hash, at = excluded.at",
            name,
            has.set,
            has.hash,
            now
          );
        }
      }
    },
    machines: () => machinesIn(asking(MACHINES)),
  } satisfies Dotfiles;
};
