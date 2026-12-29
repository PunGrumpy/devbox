import { describe, expect, test } from "bun:test";

import type { Shelf } from "@/lib/dotfiles";
import { arrivedIn, holdersOf, reachOf, takenIn } from "@/lib/dotfiles-taking";
import type { Change } from "@/lib/record";

import { change } from "./support/record";

const ASKED = { n: 12, name: "Work", since: 40 };
const ABOUT = { dotfiles: "Work", version: "12" };

const made = (id: number, over: Partial<Change> = {}) =>
  change(id, { about: ABOUT, action: "code-for-dotfiles", ...over });

const took = (id: number, about: Change["about"] = {}) =>
  change(id, { about: { ...ABOUT, ...about }, action: "take-dotfiles" });

describe("whether a machine took the code", () => {
  test("is no while the record has only that it was made", () => {
    expect(takenIn([], ASKED)).toBeNull();
    expect(takenIn([made(41), change(40)], ASKED)).toBeNull();
  });

  test("is yes once it did, with its name where it said one", () => {
    expect(takenIn([took(42), made(41), change(40)], ASKED)).toEqual({
      on: null,
    });
    expect(
      takenIn([change(43), took(42, { on: "laptop" }), made(41)], ASKED)
    ).toEqual({ on: "laptop" });
  });

  test("is no for a code of before, of another version or of another set", () => {
    expect(takenIn([made(41), took(40), made(39)], ASKED)).toBeNull();
    expect(takenIn([took(42, { version: "11" }), made(41)], ASKED)).toBeNull();
    expect(takenIn([took(42, { dotfiles: "Home" })], ASKED)).toBeNull();
  });

  test("is no again once another code was made", () => {
    expect(takenIn([made(43), took(42), made(41)], ASKED)).toBeNull();
  });
});

const has = (name: string, hash = "hash-12", set = "4a1f0c9e27b3") => ({
  hash,
  name,
  set,
  at: "2026-12-02T10:00:00Z",
});

describe("which machine has it since", () => {
  const shelf = {
    canSave: true,
    machines: [
      has("cloud-2", "hash-8"),
      has("box-1"),
      has("laptop"),
      has("desktop", "hash-12", "c07d5be18f42"),
    ],
    sets: [
      {
        id: "4a1f0c9e27b3",
        kind: "own",
        name: "Work",
        versions: [
          {
            at: null,
            by: null,
            bytes: 1,
            files: 1,
            hash: "hash-12",
            n: 12,
            what: "",
          },
        ],
      },
    ],
  } satisfies Shelf;

  const holders = holdersOf(shelf, "4a1f0c9e27b3", { hash: "hash-12" });

  test("holds the same version of the same set", () => {
    expect(holders.map(({ name }) => name)).toEqual(["box-1", "laptop"]);
  });

  test("is the one that did not have it before", () => {
    expect(arrivedIn(holders, [has("box-1")], null)).toBe("laptop");
    expect(arrivedIn(holders, holders, null)).toBeNull();
    expect(arrivedIn(holders, [has("box-1")], { on: null })).toBe("laptop");
  });

  test("is the one that took the code, even where it had it before", () => {
    expect(arrivedIn(holders, holders, { on: "BOX-1" })).toBe("box-1");
    expect(arrivedIn(holders, [has("box-1")], { on: "edge-7" })).toBeNull();
  });
});

const PLAIN = "http:";

test.each([
  [`${PLAIN}//127.0.0.1:3780`, "here"],
  [`${PLAIN}//localhost:3780`, "here"],
  [`${PLAIN}//hub.localhost`, "here"],
  [`${PLAIN}//[::1]:3780`, "here"],
  [`${PLAIN}//127.0.0.1.example.com`, "tailnet"],
  [`${PLAIN}//box-1.tail1234.ts.net`, "tailnet"],
  ["https://hub.example.com", "anywhere"],
  ["", "anywhere"],
])("a hub at %j is reached from %s", (origin, from) => {
  expect(reachOf(origin)).toBe(from);
});
