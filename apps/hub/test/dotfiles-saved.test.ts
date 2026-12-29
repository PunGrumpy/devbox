import { describe, expect, test } from "bun:test";

import type { SetRow, Shelf } from "@/lib/dotfiles";
import { createSaves, withSaved } from "@/lib/dotfiles-saved";

const versionOf = (n: number, what = "") => ({
  what,
  n,
  at: "2026-12-02T10:00:00Z",
  by: "octocat",
  bytes: 10,
  files: 1,
  hash: `hash-${n}`,
});

const SET = {
  id: "4a1f0c9e27b3",
  kind: "own",
  name: "Work",
  versions: [versionOf(2), versionOf(1)],
} satisfies SetRow;

const SHELF = { canSave: true, machines: [], sets: [SET] } satisfies Shelf;

const ids = (shelf: Shelf | undefined) =>
  shelf?.sets.map(({ name, versions }) => [name, versions.map(({ n }) => n)]);

describe("a version that was just saved", () => {
  test("is the newest of its set at once, under the name it was saved with", () => {
    const saved = { id: SET.id, name: "Works", version: versionOf(3, "New") };

    expect(ids(withSaved(SHELF, saved))).toEqual([["Works", [3, 2, 1]]]);
    expect(ids(withSaved(withSaved(SHELF, saved), saved))).toEqual([
      ["Works", [3, 2, 1]],
    ]);
  });

  test("makes a set the hub did not have", () => {
    expect(
      ids(
        withSaved(SHELF, {
          id: "c07d5be18f42",
          name: "Servers",
          version: versionOf(1),
        })
      )
    ).toEqual([
      ["Work", [2, 1]],
      ["Servers", [1]],
    ]);
  });

  test("goes on top of the one before it, until the hub says what it has", () => {
    const saves = createSaves();
    let told = 0;

    const stop = saves.subscribe(() => {
      told += 1;
    });

    const { id, name } = SET;
    saves.add(null, { id, name, version: versionOf(3) });
    expect(saves.getState()).toBeNull();

    saves.add(SHELF, { id, name, version: versionOf(3) });
    saves.add(SHELF, { id, name, version: versionOf(4) });
    expect(ids(saves.getState()?.shelf)).toEqual([["Work", [4, 3, 2, 1]]]);

    const next = { ...SHELF };
    saves.add(next, { id, name, version: versionOf(5) });
    expect(ids(saves.getState()?.shelf)).toEqual([["Work", [5, 2, 1]]]);
    expect(saves.getState()?.over).toBe(next);

    stop();
    saves.add(next, { id, name, version: versionOf(6) });
    expect(told).toBe(3);
  });
});
