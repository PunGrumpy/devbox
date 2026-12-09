import { describe, expect, test } from "bun:test";

import {
  covers,
  normalizeRefs,
  ownerOf,
  refsOf,
  refWords,
  repoOf,
  sameRef,
  sameRefs,
  skillGroups,
  skillOf,
  skillRefOf,
  toggledRef,
} from "@/lib/skills";

const refOf = (text: string) => {
  const ref = skillRefOf(text);

  if (ref === null) {
    throw new Error(`${text} is no ref`);
  }

  return ref;
};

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

describe("the Skills section's rows", () => {
  test("go by repo, each repo where it first appears: the form's refs, then the fleet's, then those found", () => {
    const groups = skillGroups(
      refsOf(["vercel/turborepo@turborepo"]),
      [
        refOf("acme/skills@one"),
        refOf("Vercel/Turborepo@turborepo"),
        refOf("vercel/turborepo"),
        refOf("acme/skills@one"),
      ],
      refsOf(["zed/tools@lint", "acme/skills@two"])
    );

    expect(groups).toEqual([
      {
        owner: "vercel",
        repo: "vercel/turborepo",
        refs: [refOf("vercel/turborepo"), refOf("vercel/turborepo@turborepo")],
      },
      {
        owner: "acme",
        repo: "acme/skills",
        refs: refsOf(["acme/skills@one", "acme/skills@two"]),
      },
      { owner: "zed", repo: "zed/tools", refs: refsOf(["zed/tools@lint"]) },
    ]);
  });

  test("are none with no ref anywhere", () => {
    expect(skillGroups([], [], [])).toEqual([]);
  });
});
