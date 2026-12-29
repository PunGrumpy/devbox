import type { Machine, Storage } from "@/lib/machines";
import type { Line } from "@/lib/storage";

import { machine } from "./machine";

export const LIST = "0123456789abcdef01234567";
export const NEWER = "89abcdef0123456789abcdef";
export const LOOKED_AT = "2026-12-29T10:00:00Z";

/** What a machine reports of what it can clear: 3 worktrees and two caches, changed by `over`. */
export const storage = (over: Partial<Storage> = {}) =>
  ({
    at: LOOKED_AT,
    back: 10e9,
    goes: [
      { back: 6e9, count: 3, kind: "worktrees" },
      { back: 3e9, count: 1, kind: "bun" },
      { back: 1e9, count: 1, kind: "npm" },
    ],
    last: null,
    list: LIST,
    partial: false,
    state: "ready",
    stays: [
      {
        count: 2,
        kind: "worktrees",
        reasons: [{ count: 2, why: "unmerged" }],
        size: null,
      },
    ],
    ...over,
  }) satisfies Storage;

/** A machine online that said `held` of its storage, on a disk of 100 GB that is half full. */
export const storing = (
  name: string,
  held: Partial<Storage> = {},
  over: Partial<Machine> = {}
) =>
  machine(name, {
    storage: storage(held),
    vitals: {
      cpu: null,
      disk: { total: 100e9, used: 50e9 },
      load: 0,
      memory: { total: 16e9, used: 4e9 },
      network: null,
    },
    ...over,
  });

/** One line of a list, by its number, changed by `over`. */
export const line = (number: number, over: Partial<Line> = {}) =>
  ({
    back: 2e9,
    kind: "worktrees",
    line: number,
    merged: "squashed",
    name: `Thread ${number}`,
    pull: 400 + number,
    repo: "shop",
    thread: null,
    ...over,
  }) satisfies Line;

/** The lines of the list {@link storage} sums up. */
export const LINES = [
  line(0),
  line(1),
  line(2),
  line(3, {
    kind: "bun",
    back: 3e9,
    merged: null,
    name: "bun",
    pull: null,
    repo: null,
  }),
  line(4, {
    kind: "npm",
    back: 1e9,
    merged: null,
    name: "npm",
    pull: null,
    repo: null,
  }),
];

interface File {
  readonly owners: ReadonlySet<number>;
  readonly size: number;
}

/** A disk where some files have a link in more than one thing that can go. */
export interface Linked {
  readonly files: readonly File[];
  /** What each thing is, by its number: a kind and a name. */
  readonly things: readonly Pick<Line, "kind" | "name">[];
}

/** The bytes that come back when the things of `gone` go, and nothing else does. */
export const truthOf = ({ files }: Linked, gone: ReadonlySet<number>) => {
  let bytes = 0;

  for (const { owners, size } of files) {
    bytes += [...owners].every((owner) => gone.has(owner)) ? size : 0;
  }

  return bytes;
};

/** What a machine with this disk reports, and its whole list. */
export const reportOf = (linked: Linked, list: string) => {
  const all = new Set(linked.things.keys());
  const back = truthOf(linked, all);

  const lostOf = (gone: (number: number) => boolean) =>
    back - truthOf(linked, new Set([...all].filter((each) => !gone(each))));

  const kinds = [...new Set(linked.things.map(({ kind }) => kind))];

  return {
    lines: linked.things.map((thing, number) =>
      line(number, { ...thing, back: lostOf((each) => each === number) })
    ),
    storage: storage({
      back,
      list,
      goes: kinds.map((kind) => {
        const isOfKind = (number: number) =>
          linked.things[number]?.kind === kind;

        return {
          kind,
          back: lostOf(isOfKind),
          count: linked.things.filter((_, number) => isOfKind(number)).length,
        };
      }),
    }),
  };
};
