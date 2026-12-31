import { describe, expect, test } from "bun:test";

import {
  coveredBy,
  covers,
  normalizeRefs,
  ownerOf,
  refsOf,
  refWords,
  repoOf,
  sameRef,
  sameRefs,
  skillOf,
  skillRefOf,
  toggledRef,
} from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

import { refOf } from "./support/skills";

describe("a skill ref", () => {
  test("is owner/repo for every skill in a repo, or owner/repo@skill for one", () => {
    const whole = refOf("vercel/turborepo");
    const one = refOf("vercel/turborepo@turborepo");

    expect([repoOf(whole), ownerOf(whole), skillOf(whole)]).toEqual([
      "vercel/turborepo",
      "vercel",
      null,
    ]);
    expect([repoOf(one), ownerOf(one), skillOf(one)]).toEqual([
      "vercel/turborepo",
      "vercel",
      "turborepo",
    ]);
  });

  test.each([
    "",
    "turborepo",
    "vercel/",
    "/turborepo",
    "vercel/turborepo@",
    "vercel/turborepo@Turbo",
    "vercel/turborepo@one@two",
    "acme/.",
    "acme/..",
    "acme/skills.git",
    "-acme/skills",
    "acme/-rf",
    "acme/skills@-rf",
    " vercel/turborepo",
    "acme/sk ills",
    "acme/$(id)",
    "acme/skills;id",
  ])("refuses %j", (text) => {
    expect(skillRefOf(text)).toBeNull();
  });

  test("names the same skills as another when the repos match without case and the skills match exactly", () => {
    expect(
      sameRef(refOf("Vercel/TurboRepo@one"), refOf("vercel/turborepo@one"))
    ).toBe(true);
    expect(sameRef(refOf("acme/skills@one"), refOf("acme/skills@two"))).toBe(
      false
    );
    expect(sameRef(refOf("acme/skills"), refOf("acme/skills@one"))).toBe(false);
  });

  test("reads in a sentence as a skill from a repo, or every skill in it", () => {
    expect(refWords(refOf("vercel/turborepo@turborepo"))).toBe(
      "turborepo from vercel/turborepo"
    );
    expect(refWords(refOf("vercel/turborepo"))).toBe(
      "every skill in vercel/turborepo"
    );
  });
});

describe("a list of refs", () => {
  test("keeps each ref once, as first spelled, and drops a skill its whole repo covers", () => {
    expect(
      normalizeRefs([
        refOf("acme/skills@one"),
        refOf("vercel/turborepo@turborepo"),
        refOf("Acme/Skills"),
        refOf("vercel/turborepo@turborepo"),
        refOf("acme/skills@two"),
      ])
    ).toEqual(refsOf(["vercel/turborepo@turborepo", "Acme/Skills"]));
  });

  test("drops text that is no ref", () => {
    expect(refsOf(["tstack", "acme/skills@one", "acme/$(id)"])).toEqual([
      refOf("acme/skills@one"),
    ]);
  });

  test("ticks the same skills as another in any order", () => {
    expect(
      sameRefs(refsOf(["a/b", "c/d@e"]), refsOf(["C/D@e", "a/b", "a/b@x"]))
    ).toBe(true);
    expect(sameRefs(refsOf(["a/b"]), refsOf(["a/b@x"]))).toBe(false);
  });

  test("ticking adds a ref at the end, and ticking it again takes it off", () => {
    const ticked = toggledRef(refsOf(["a/b@x"]), refOf("c/d"));

    expect(ticked).toEqual(refsOf(["a/b@x", "c/d"]));
    expect(toggledRef(ticked, refOf("A/B@x"))).toEqual(refsOf(["c/d"]));
  });

  test("ticking every skill in a repo covers its single skills, and those stay as they are while it does", () => {
    const whole = toggledRef(refsOf(["a/b@x", "c/d"]), refOf("a/b"));

    expect(whole).toEqual(refsOf(["c/d", "a/b"]));
    expect(covers(whole, refOf("a/b@y"))).toBe(true);
    expect(toggledRef(whole, refOf("a/b@y"))).toEqual(whole);
    expect(toggledRef(whole, refOf("a/b"))).toEqual(refsOf(["c/d"]));
  });
});

const REPOS = ["acme/kit", "Acme/Kit", "acme/tools", "other/kit"];
const NAMES = [null, "one", "two", "kit"];

const everyRef = REPOS.flatMap((repo) =>
  NAMES.map((name) => refOf(name === null ? repo : `${repo}@${name}`))
);

const lists = Array.from({ length: 400 }, (_, seed) =>
  Array.from({ length: seed % 9 }, (_each, i) => {
    const at = (seed * 7919 + i * 104_729 + seed * i * 31) % everyRef.length;

    return everyRef[at] ?? refOf("acme/kit");
  })
);

const isSame = (a: SkillRef, b: SkillRef) =>
  repoOf(a).toLowerCase() === repoOf(b).toLowerCase() &&
  skillOf(a) === skillOf(b);

const isOf = (whole: SkillRef, ref: SkillRef) =>
  skillOf(whole) === null &&
  repoOf(whole).toLowerCase() === repoOf(ref).toLowerCase();

describe("each ref compared with every other", () => {
  test("says the same of what a list covers", () => {
    for (const list of lists) {
      const isCovered = coveredBy(list);

      for (const ref of everyRef) {
        const is = list.some((other) => isSame(other, ref) || isOf(other, ref));

        expect([list, ref, isCovered(ref)]).toEqual([list, ref, is]);
        expect(covers(list, ref)).toBe(is);
      }
    }
  });

  test("leaves the same refs, in the same order and spelling", () => {
    for (const list of lists) {
      const left = list.filter(
        (ref, i) =>
          list.findIndex((other) => isSame(other, ref)) === i &&
          (skillOf(ref) === null || !list.some((other) => isOf(other, ref)))
      );

      expect([list, normalizeRefs(list)]).toEqual([list, left]);
    }
  });

  test("finds the same two lists alike", () => {
    for (const [i, a] of lists.entries()) {
      for (const b of [a.toReversed(), lists[(i + 9) % lists.length] ?? []]) {
        const [left, right] = [normalizeRefs(a), normalizeRefs(b)];

        const isAlike =
          left.length === right.length &&
          left.every((ref) => right.some((other) => isSame(other, ref)));

        expect([a, b, sameRefs(a, b)]).toEqual([a, b, isAlike]);
      }
    }
  });
});
