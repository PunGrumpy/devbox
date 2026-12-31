import { expect, test } from "bun:test";

import { ranked, ranker } from "@/lib/word-rank";

const THINGS = [
  { about: "Runs a go program again", names: ["again"] },
  { about: "Packs executables", names: ["cargo-pack"] },
  { about: null, names: ["fogofs"] },
  { about: null, names: ["gopass"] },
  { about: null, names: ["golang", "go"] },
  { about: "The Go toolchain", names: ["Go", "gofmt"] },
  { about: "Tables of tides", names: ["tide"] },
];

const found = (query: string) =>
  ranked(THINGS, ranker(query)).map(({ names: [first] }) => first);

test("a name comes before a part of one, and the sentence comes last", () => {
  expect(found("GO")).toEqual([
    "Go",
    "golang",
    "gopass",
    "cargo-pack",
    "fogofs",
    "again",
  ]);
  expect(found("gof")).toEqual(["Go", "fogofs"]);
});

test("the sentence answers to where a word of it begins, not to its middle", () => {
  expect(found("tables")).toEqual(["tide"]);
  expect(found("tab")).toEqual(["tide"]);
  expect(found("exec")).toEqual(["cargo-pack"]);
});

test("every typed word has to be there", () => {
  expect(found("go tool")).toEqual(["Go"]);
  expect(found("go nowhere")).toEqual([]);
  expect(found(" ")).toHaveLength(THINGS.length);
});
