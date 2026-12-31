import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  openSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import path from "node:path";

import { openSafely, unless } from "@devbox/machine/safe-folder.ts";
import type { DiskCalls, SafeFolder } from "@devbox/machine/safe-folder.ts";
import { Option, Schema } from "effect";

import { itself, orNull } from "../clean/folder.ts";
import { Counted } from "./aside-days.ts";
import { copyTree, isSameTree } from "./copy-tree.ts";
import { linkAt } from "./pressed-links.ts";

const PARTS = [".config", "devbox", "skills-aside"];

const RECORD = "record.json";

const DAYS = "days.json";

const GONE = ".gone";

const ID = /^[0-9a-f]{16}$/u;

const ID_BYTES = 8;

const Absolute = Schema.String.check(
  Schema.makeFilter((text) => path.isAbsolute(text) && !text.includes("\0"))
);

const Folder = Schema.Struct({
  slot: Schema.String.check(Schema.isPattern(/^\d{1,4}$/u)),
  from: Absolute,
  ino: Schema.Number,
});

type Folder = typeof Folder.Type;

const Link = Schema.Struct({
  at: Absolute,
  to: Schema.String,
  home: Schema.NullOr(Absolute),
});

/**
 * A skill that was taken off, and all it takes to put it back. Each folder is in its `slot` beside the
 * record, and has the inode `ino` there, so that what is deleted in the end is what was moved. A link's
 * `home` is the Claude home it is in, by its real path, or null in the folder that all agents share.
 */
export const AsideRecord = Schema.Struct({
  name: Schema.String,
  source: Schema.NullOr(Schema.String),
  at: Schema.Number,
  day: Schema.Int,
  /** `taking` is undone where a run ended in it, and `backing` is finished. */
  state: Schema.Literals(["taking", "aside", "backing"]),
  folders: Schema.Array(Folder),
  links: Schema.Array(Link),
  /** What `skill-links.json` said of it. */
  pressed: Schema.Array(
    Schema.Struct({ home: Absolute, name: Schema.String, to: Absolute })
  ),
  /** What has yet to forget it: the lists of devbox, and the lock of `npx skills`. */
  owes: Schema.Array(Schema.Literals(["lists", "lock"])),
});

export type AsideRecord = typeof AsideRecord.Type;

const RecordFile = Schema.fromJsonString(AsideRecord);

const DaysFile = Schema.fromJsonString(Counted);

/** The place of devbox's own that skills are moved to, held open, and the disk it is on. */
export interface Store {
  readonly disk: DiskCalls;
  readonly folder: SafeFolder;
}

/** Whether this machine ever took a skill off. */
export const hasStore = (data: string) =>
  itself(path.join(data, ...PARTS)) !== null;

/** Runs `use` with the store of `data`, or gives null where devbox may not write there or `use` fails. */
export const inStore = <A>(
  data: string,
  disk: DiskCalls,
  make: boolean,
  use: (store: Store) => A
) =>
  orNull(() => {
    const opened = openSafely(data, PARTS, { disk, make });

    if (opened.folder === null) {
      return null;
    }

    try {
      return use({ disk, folder: opened.folder });
    } finally {
      opened.folder.close();
    }
  });

const placeOf = ({ folder }: Store, id: string, name: string) =>
  `${folder.at(id)}/${name}`;

const isThere = (at: string) => itself(at) !== null;

const loosened = (at: string) => {
  if (itself(at)?.isDirectory() === true) {
    chmodSync(at, 0o700);

    for (const name of readdirSync(at)) {
      loosened(path.join(at, name));
    }
  }
};

const isDone = (act: () => void) =>
  orNull(() => {
    act();

    return true;
  }) ?? false;

const drop = (disk: DiskCalls, at: string) => {
  const remove = () => {
    disk.removeFolder(at);
  };

  if (isThere(at) && !isDone(remove)) {
    loosened(at);
    remove();
  }
};

const syncFolder = (disk: DiskCalls, at: string) => {
  const fd = openSync(at, constants.O_RDONLY);

  try {
    disk.sync(fd);
  } finally {
    closeSync(fd);
  }
};

const writeIn = (store: Store, name: string, text: string) => {
  const { disk, folder } = store;
  const [to, part] = [folder.at(name), folder.at(`${name}.part`)];

  if (isThere(part)) {
    disk.unlink(part);
  }

  const fd = disk.create(part, 0o600);

  try {
    disk.write(fd, Buffer.from(text));
    disk.sync(fd);
  } finally {
    closeSync(fd);
  }

  disk.rename(part, to);
  isDone(() => {
    syncFolder(disk, path.dirname(to));
  });
};

/** Writes the record of `id` whole. */
export const writeRecord = (store: Store, id: string, record: AsideRecord) => {
  writeIn(
    store,
    `${id}/${RECORD}`,
    `${Schema.encodeSync(RecordFile)(record)}\n`
  );
};

const recordOf = (store: Store, id: string) =>
  Option.flatMap(
    Option.fromNullOr(
      orNull(() => readFileSync(placeOf(store, id, RECORD), "utf-8"))
    ),
    Schema.decodeUnknownOption(RecordFile)
  );

/** Every record of the store that can be read, the newest first. */
export const recordsIn = (store: Store) =>
  readdirSync(store.folder.at("."))
    .filter((id) => ID.test(id))
    .flatMap((id) =>
      Option.match(recordOf(store, id), {
        onNone: () => [],
        onSome: (record) => [{ id, record }],
      })
    )
    .toSorted((a, b) => b.record.at - a.record.at || (a.id < b.id ? -1 : 1));

/** The days this machine counted, or null where it has counted none or they cannot be read. */
export const daysIn = ({ folder }: Store) =>
  Option.getOrNull(
    Option.flatMap(
      Option.fromNullOr(orNull(() => readFileSync(folder.at(DAYS), "utf-8"))),
      Schema.decodeUnknownOption(DaysFile)
    )
  );

export const writeDays = (store: Store, counted: Counted) => {
  writeIn(store, DAYS, `${Schema.encodeSync(DaysFile)(counted)}\n`);
};

const besideOf = (id: string, { from, slot }: Folder) =>
  path.join(path.dirname(from), `.devbox-${id}-${slot}`);

const isOtherDisk = (rename: () => void) =>
  unless(["EXDEV"], () => {
    rename();

    return true;
  }) === null;

const copied = (disk: DiskCalls, from: string, to: string) => {
  const part = `${to}.part`;
  drop(disk, part);
  copyTree(disk, from, part);

  if (!isSameTree(from, part)) {
    throw new Error("a copy is not what it was made from");
  }

  disk.rename(part, to);
};

const ensureFolder: (disk: DiskCalls, dir: string) => void = (disk, dir) => {
  if (orNull(() => readdirSync(dir)) === null) {
    ensureFolder(disk, path.dirname(dir));
    unless(["EEXIST"], () => {
      disk.makeFolder(dir);
    });
  }
};

const takeFolder = (store: Store, id: string, folder: Folder) => {
  const { disk } = store;
  const held = placeOf(store, id, folder.slot);

  if (itself(folder.from)?.ino !== folder.ino) {
    throw new Error("the folder of a skill changed");
  }

  const isApart = isOtherDisk(() => {
    disk.rename(folder.from, held);
  });

  if (isApart) {
    const beside = besideOf(id, folder);
    disk.rename(folder.from, beside);
    copied(disk, beside, held);
  }
};

const giveBack = (
  store: Store,
  id: string,
  folder: Folder,
  state: AsideRecord["state"]
) => {
  const { disk } = store;
  const { from } = folder;
  const held = placeOf(store, id, folder.slot);
  const beside = besideOf(id, folder);
  const isFree = !isThere(from);

  const letGo = () => {
    if (isThere(held)) {
      disk.rename(held, `${held}${GONE}`);
    }
  };

  if (state === "taking" && isThere(beside)) {
    if (isFree) {
      letGo();
      disk.rename(beside, from);
    } else {
      if (!isThere(held)) {
        copied(disk, beside, held);
      }

      drop(disk, beside);
    }

    return isFree;
  }

  if (!isThere(held)) {
    return true;
  }

  if (!isFree) {
    const isBack = state === "backing" && isSameTree(from, held);

    if (isBack) {
      letGo();
    }

    return isBack;
  }

  ensureFolder(disk, path.dirname(from));

  if (
    isOtherDisk(() => {
      disk.rename(held, from);
    })
  ) {
    drop(disk, beside);
    copied(disk, held, beside);
    disk.rename(beside, from);
    letGo();
  }

  return true;
};

const discard = (store: Store, id: string) => {
  const { disk, folder } = store;
  const gone = folder.at(`${id}${GONE}`);
  disk.rename(folder.at(id), gone);
  drop(disk, gone);
};

const NOT_HERE = [
  "EACCES",
  "EEXIST",
  "ELOOP",
  "ENOENT",
  "ENOTDIR",
  "EPERM",
  "EROFS",
];

const linkBack = (disk: DiskCalls, at: string, to: string) => {
  const dir = path.dirname(at);

  const made = unless(NOT_HERE, () => {
    if (!isThere(dir) && isThere(path.dirname(dir))) {
      disk.makeFolder(dir);
    }

    disk.symlink(to, at);

    return true;
  });

  return made ?? false;
};

/**
 * Puts everything of `record` back where it was, and says how many links came back and how many did
 * not. A folder whose place something else has stays aside, with the links that led to it. It fails
 * where the disk is full, and then the next `settle` does the rest.
 * `textOf` says what a link is to say.
 */
export const putBack = (
  store: Store,
  id: string,
  record: AsideRecord,
  textOf: (link: AsideRecord["links"][number]) => string = ({ to }) => to
) => {
  const { disk } = store;

  const kept = record.folders.filter(
    (folder) => !giveBack(store, id, folder, record.state)
  );

  const waits = (link: AsideRecord["links"][number]) =>
    kept.length > 0 && !isThere(path.resolve(path.dirname(link.at), link.to));

  const free = record.links.filter((link) => !waits(link));
  const made = free.filter((link) => linkBack(disk, link.at, textOf(link)));

  if (kept.length === 0) {
    discard(store, id);
  } else {
    writeRecord(store, id, {
      ...record,
      folders: kept.map((folder) => ({
        ...folder,
        ino: itself(placeOf(store, id, folder.slot))?.ino ?? folder.ino,
      })),
      links: record.links.filter(waits),
      owes: [],
      state: "aside",
    });
  }

  return {
    links: made.length,
    left: record.links.length - made.length,
    isWhole: kept.length === 0,
  };
};

/** Deletes the copies that a move from one disk to another left beside the place of a folder. */
export const dropBeside = (
  { disk }: Store,
  id: string,
  { folders }: AsideRecord
) => {
  for (const folder of folders) {
    drop(disk, besideOf(id, folder));
  }
};

/**
 * Moves the folders and links of `record` aside. It is all of them or none: `id` says where they are
 * now, `undone` that everything is as it was, and `halfway` that the disk did not even let it undo that,
 * which the next `settle` does.
 */
export const takeAside = (store: Store, record: AsideRecord) => {
  const { disk, folder } = store;
  const id = randomBytes(ID_BYTES).toString("hex");

  const taken = orNull(() => {
    disk.makeFolder(folder.at(id));
    writeRecord(store, id, record);

    for (const each of record.folders) {
      takeFolder(store, id, each);
    }

    for (const { at, to } of record.links) {
      if (linkAt(at) !== to) {
        throw new Error("a link to a skill changed");
      }

      disk.unlink(at);
    }

    const aside = {
      ...record,
      state: "aside",
      folders: record.folders.map((each) => ({
        ...each,
        ino: itself(placeOf(store, id, each.slot))?.ino ?? each.ino,
      })),
    } satisfies AsideRecord;

    writeRecord(store, id, aside);

    return aside;
  });

  if (taken !== null) {
    isDone(() => {
      dropBeside(store, id, taken);
    });

    return { id, kind: "aside", record: taken } as const;
  }

  const isUndone = isDone(() => {
    if (isThere(folder.at(id))) {
      putBack(store, id, record);
    }
  });

  return isUndone
    ? ({ kind: "undone" } as const)
    : ({ kind: "halfway" } as const);
};

/** Deletes what `id` holds for good, but only while each folder in it is the one that was moved there. */
export const expire = (store: Store, id: string, record: AsideRecord) => {
  const isOurs =
    store.folder.isThere() &&
    record.state === "aside" &&
    record.folders.every(({ ino, slot }) => {
      const held = itself(placeOf(store, id, slot));

      return held?.isDirectory() === true && held.ino === ino;
    });

  if (isOurs) {
    discard(store, id);
  }

  return isOurs;
};

/** Deletes what was given up already, and what a run left that ended before it wrote a record. */
export const dropGone = (store: Store) => {
  const { disk, folder } = store;

  const isEmpty = (id: string) =>
    ID.test(id) &&
    readdirSync(folder.at(id)).every((name) => name.startsWith(`${RECORD}.`));

  for (const name of readdirSync(folder.at("."))) {
    const isGivenUp =
      name.endsWith(GONE) && ID.test(name.slice(0, -GONE.length));

    if (isGivenUp || isEmpty(name)) {
      drop(disk, folder.at(name));
    }
  }
};
