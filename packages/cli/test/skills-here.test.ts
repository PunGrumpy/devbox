import { describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";

import { newSkillsReader } from "../src/machine/skills-here.ts";
import { firstBroken, seeded } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import { dataOf, recordUp, write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import {
  linkTo,
  sharedSkills,
  withClaudeHomes,
  writeLock,
  writeSkill,
} from "./support/skill-homes.ts";
import { writeT3 } from "./support/t3.ts";

const read = async (m: FakeMachine, reader = newSkillsReader()) => {
  const { err, value } = await runWith(m, reader.now(m.home));
  expect(err).toBe("");

  return value;
};

const NOTHING = {
  count: 0,
  unsourced: 0,
  repos: 0,
  broken: 0,
  unread: 0,
  unseen: {},
  unlisted: 0,
};

const countsOf = async (m: FakeMachine) => {
  const { readAt: _at, rev: _rev, ...counts } = await read(m);

  return counts;
};

const homeOf = (m: FakeMachine, name: string) => path.join(m.home, name);

const skillsOf = (m: FakeMachine, home: string) =>
  path.join(homeOf(m, home), "skills");

const isRoot = process.getuid?.() === 0;

describe("the skills a machine has", () => {
  test("are none where no folder of skills is", async () => {
    expect(await read(makeMachine())).toMatchObject(NOTHING);
  });

  test("are none where the folder is empty", async () => {
    const m = makeMachine();
    mkdirSync(sharedSkills(m), { recursive: true });

    expect(await countsOf(m)).toEqual(NOTHING);
  });

  test("are counted with the repos they came from and the ones without a source", async () => {
    const m = makeMachine();

    for (const name of ["boil-tea", "fold-paper", "water-plants", "whistle"]) {
      writeSkill(sharedSkills(m), name);
    }

    writeLock(m, {
      "boil-tea": "acme/kitchen",
      "fold-paper": "Acme/Kitchen",
      "water-plants": "acme/garden",
      "long-gone": "acme/attic",
    });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      count: 4,
      unsourced: 1,
      repos: 2,
    });
  });

  test("take their source by the folder the skills command makes of a name", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    writeLock(m, { "Boil Tea!": "acme/kitchen" });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      count: 1,
      unsourced: 0,
      repos: 1,
    });
  });

  test("have no source where the lock names a folder of the machine itself", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    writeLock(
      m,
      {},
      {
        skills: { "boil-tea": { source: "./mine", sourceType: "local" } },
      }
    );

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      count: 1,
      unsourced: 1,
      repos: 0,
    });
  });

  test("leave out hidden names, loose files and the folder of what claude.ai sends", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), ".hidden");
    write(path.join(sharedSkills(m), "README.md"), "Read me");
    writeSkill(path.join(skillsOf(m, ".claude"), "synced", "0f1e"), "whistle");

    expect(await countsOf(m)).toEqual(NOTHING);
  });

  test("are 1,000 where 1,000 are", async () => {
    const m = makeMachine();

    for (let i = 0; i < 1000; i += 1) {
      writeSkill(sharedSkills(m), `skill-${i}`);
    }

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      count: 1000,
      unsourced: 1000,
    });
  });
});

describe("what an agent cannot use", () => {
  const brokenOnes = {
    "a folder without SKILL.md": (dir: string) => {
      write(path.join(dir, "boil-tea", "notes.md"), "Boil water.");
    },
    "a link to nothing": (dir: string) => {
      linkTo(path.join(dir, "boil-tea"), path.join(dir, "moved-away"));
    },
    "a link to itself": (dir: string) => {
      linkTo(path.join(dir, "boil-tea"), path.join(dir, "boil-tea"));
    },
    "a SKILL.md without a head": (dir: string) => {
      write(path.join(dir, "boil-tea", "SKILL.md"), "Boil water.\n");
    },
    "a head that starts too late": (dir: string) => {
      write(path.join(dir, "boil-tea", "SKILL.md"), "Boil\nname: tea\n---\n");
    },
    "a head that never ends": (dir: string) => {
      write(path.join(dir, "boil-tea", "SKILL.md"), "---\nname: boil-tea\n");
    },
    "a head with no field": (dir: string) => {
      write(path.join(dir, "boil-tea", "SKILL.md"), "---\nboil\n---\n");
    },
    "a SKILL.md that is a folder": (dir: string) => {
      mkdirSync(path.join(dir, "boil-tea", "SKILL.md"), { recursive: true });
    },
  };

  for (const [what, make] of Object.entries(brokenOnes)) {
    test(`is broken: ${what}`, async () => {
      const m = makeMachine();
      make(sharedSkills(m));
      writeSkill(sharedSkills(m), "whistle");

      expect(await countsOf(m)).toEqual({
        ...NOTHING,
        count: 1,
        unsourced: 1,
        broken: 1,
      });
    });
  }

  test("is not broken while another copy of that name works", async () => {
    const m = makeMachine();
    withClaudeHomes(m, { claudeAgent: homeOf(m, ".claude") });
    writeSkill(sharedSkills(m), "boil-tea");
    linkTo(
      path.join(skillsOf(m, ".claude"), "boil-tea"),
      path.join(m.home, "moved-away")
    );

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      unsourced: 1,
      count: 1,
      broken: 0,
      unseen: { claudeAgent: 1 },
    });
  });

  test.skipIf(isRoot)("is told apart where devbox may not look", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "whistle");
    writeSkill(sharedSkills(m), "boil-tea");
    const closed = path.join(sharedSkills(m), "boil-tea");
    chmodSync(closed, 0o000);

    try {
      expect(await countsOf(m)).toEqual({
        ...NOTHING,
        unsourced: 1,
        count: 1,
        broken: 0,
        unread: 1,
      });
    } finally {
      chmodSync(closed, 0o700);
    }
  });

  test.skipIf(isRoot)("is one folder where all of it is closed", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "whistle");
    chmodSync(sharedSkills(m), 0o000);

    try {
      expect(await countsOf(m)).toEqual({
        ...NOTHING,
        count: 0,
        broken: 0,
        unread: 1,
      });
    } finally {
      chmodSync(sharedSkills(m), 0o700);
    }
  });
});

describe("a lock file", () => {
  const withLock = (text: string) => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    write(path.join(m.home, ".agents", ".skill-lock.json"), text);

    return m;
  };

  test("of a newer version is read for what devbox knows", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    writeLock(m, { "boil-tea": "acme/kitchen" }, { version: 9, trees: [1] });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      count: 1,
      unsourced: 0,
      repos: 1,
    });
  });

  for (const [what, text] of [
    ["is not JSON", '{"version": 3, "skills": {'],
    ["is empty", ""],
    ["has another shape", '{"version": 9, "skills": ["boil-tea"]}'],
  ] as const) {
    test(`that ${what} says nothing of a source`, async () => {
      expect(await countsOf(withLock(text))).toEqual({
        ...NOTHING,
        count: 1,
        unsourced: null,
        repos: null,
      });
    });
  }

  test.skipIf(isRoot)("that may not be read says nothing either", async () => {
    const m = withLock("{}");
    chmodSync(path.join(m.home, ".agents", ".skill-lock.json"), 0o000);

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      count: 1,
      unsourced: null,
      repos: null,
    });
  });
});

describe("the accounts", () => {
  test("that do not see every skill are named with how many they miss", async () => {
    const m = makeMachine();

    withClaudeHomes(m, {
      claudeAgent: homeOf(m, ".claude"),
      claudeAgent_team: homeOf(m, ".claude-team"),
      claudeAgent_new: homeOf(m, "elsewhere/new"),
    });

    for (const name of ["boil-tea", "fold-paper", "whistle"]) {
      writeSkill(sharedSkills(m), name);
    }

    linkTo(skillsOf(m, ".claude"), sharedSkills(m));
    linkTo(
      path.join(skillsOf(m, ".claude-team"), "whistle"),
      path.join(sharedSkills(m), "whistle")
    );

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      unsourced: 3,
      count: 3,
      unseen: { claudeAgent_team: 2, claudeAgent_new: 3 },
    });
  });

  test("whose home is a link see what is at its end", async () => {
    const m = makeMachine();
    const moved = path.join(m.base, "moved", "team");
    writeSkill(path.join(moved, "skills"), "boil-tea");
    linkTo(homeOf(m, ".claude-team"), moved);
    withClaudeHomes(m, { claudeAgent_team: homeOf(m, ".claude-team") });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      unsourced: 1,
      count: 1,
      unseen: {},
    });
  });

  test("are one for one home, by the name T3 Code has for it", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    write(path.join(homeOf(m, ".claude-team"), ".claude.json"), "{}");
    withClaudeHomes(m, { claudeAgent_team: homeOf(m, ".claude-team") });

    const { unseen } = await read(m);
    expect(unseen).toEqual({ claudeAgent_team: 1 });
  });

  test("beside T3 Code's are the usual home and each ~/.claude-<name> somebody used", async () => {
    const m = makeMachine();
    recordUp(m);
    writeSkill(sharedSkills(m), "boil-tea");
    mkdirSync(path.join(dataOf(m), ".claude"), { recursive: true });
    write(path.join(homeOf(m, ".claude-side"), ".claude.json"), "{}");
    write(path.join(homeOf(m, ".claude-backup"), "notes.md"), "old");

    const { unseen } = await read(m);
    expect(unseen).toEqual({ claudeAgent: 1, side: 1 });
  });

  test("that are off in T3 Code are left out, though their home stands", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    write(path.join(homeOf(m, ".claude-team"), ".claude.json"), "{}");
    writeT3(path.join(m.home, ".t3"), {
      settings: {
        providerInstances: {
          claudeAgent_team: {
            config: { homePath: homeOf(m, ".claude-team") },
            driver: "claudeAgent",
            enabled: false,
          },
        },
      },
    });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      unsourced: 1,
      count: 1,
      unseen: {},
    });
  });
});

describe("one skill", () => {
  test("in two real copies is one, whatever each holds", async () => {
    const m = makeMachine();
    withClaudeHomes(m, { claudeAgent_team: homeOf(m, ".claude-team") });
    writeSkill(sharedSkills(m), "boil-tea");
    writeSkill(skillsOf(m, ".claude-team"), "boil-tea", "Boil milk.");

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      unsourced: 1,
      count: 1,
      unseen: {},
    });
  });

  test("goes by its own folder when a home links it by another name", async () => {
    const m = makeMachine();
    withClaudeHomes(m, { claudeAgent_team: homeOf(m, ".claude-team") });
    writeSkill(sharedSkills(m), "boil-tea");
    linkTo(
      path.join(skillsOf(m, ".claude-team"), "a-brew"),
      path.join(sharedSkills(m), "boil-tea")
    );
    writeLock(m, { "boil-tea": "acme/kitchen" });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      repos: 1,
      count: 1,
      unsourced: 0,
      unseen: {},
    });
  });

  test("goes by its link when its folder is elsewhere", async () => {
    const m = makeMachine();
    writeSkill(path.join(m.base, "repo"), "source");
    linkTo(
      path.join(sharedSkills(m), "boil-tea"),
      path.join(m.base, "repo", "source")
    );
    writeLock(m, { "boil-tea": "acme/kitchen" });

    expect(await countsOf(m)).toEqual({
      ...NOTHING,
      repos: 1,
      count: 1,
      unsourced: 0,
    });
  });
});

describe("the hash of the list", () => {
  const changes = {
    "a file of a skill": (m: FakeMachine) => {
      appendFileSync(path.join(sharedSkills(m), "boil-tea", "SKILL.md"), "!");
    },
    "a new file in a folder of a skill": (m: FakeMachine) => {
      write(path.join(sharedSkills(m), "boil-tea", "docs", "milk.md"), "Milk");
    },
    "a skill that goes": (m: FakeMachine) => {
      rmSync(path.join(sharedSkills(m), "boil-tea"), { recursive: true });
    },
    "a source": (m: FakeMachine) => {
      writeLock(m, { "boil-tea": "acme/pantry" });
    },
    "who sees a skill": (m: FakeMachine) => {
      linkTo(skillsOf(m, ".claude"), sharedSkills(m));
    },
  };

  const machine = () => {
    const m = makeMachine();
    withClaudeHomes(m, { claudeAgent: homeOf(m, ".claude") });
    writeSkill(sharedSkills(m), "boil-tea");
    writeSkill(sharedSkills(m), "whistle");
    writeLock(m, { "boil-tea": "acme/kitchen" });

    return m;
  };

  for (const [what, change] of Object.entries(changes)) {
    test(`changes with ${what}, for a reader that read before too`, async () => {
      const m = machine();
      const reader = newSkillsReader();
      const before = await read(m, reader);
      change(m);
      const after = await read(m, reader);

      expect(after.rev).not.toBe(before.rev);
      expect((await read(m)).rev).toBe(after.rev);
    });
  }

  test("changes when the lock stops being one, though no skill had a source", async () => {
    const m = machine();
    writeLock(m, {});
    const { rev } = await read(m);
    write(path.join(m.home, ".agents", ".skill-lock.json"), "{");

    expect((await read(m)).rev).not.toBe(rev);
  });

  test("stays with what npm, Python and Git make again", async () => {
    const m = machine();
    const { rev } = await read(m);
    const own = path.join(sharedSkills(m), "boil-tea");
    write(path.join(own, "node_modules", "kettle", "index.js"), "0");
    write(path.join(own, "__pycache__", "kettle.pyc"), "0");

    expect((await read(m)).rev).toBe(rev);
  });
});

describe("a reader that read before", () => {
  const opened = async (act: () => Promise<unknown>) => {
    const spies = [spyOn(fs, "readFileSync"), spyOn(fs, "openSync")];

    try {
      await act();

      return spies.flatMap((spy) =>
        spy.mock.calls.flatMap(([file]) =>
          String(file).endsWith("SKILL.md") ? [String(file)] : []
        )
      );
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  };

  test("opens no skill while nothing changed, and then the one that did", async () => {
    const m = makeMachine();
    const reader = newSkillsReader();

    for (const name of ["boil-tea", "fold-paper", "whistle"]) {
      writeSkill(sharedSkills(m), name);
    }

    const all = await opened(async () => await read(m, reader));
    expect(new Set(all).size).toBe(3);

    expect(await opened(async () => await read(m, reader))).toEqual([]);

    const changed = path.join(sharedSkills(m), "whistle", "SKILL.md");
    appendFileSync(changed, "Then stop.\n");

    const some = await opened(async () => await read(m, reader));
    expect([...new Set(some)]).toEqual([changed]);
  });

  test("changes nothing on the machine", async () => {
    const m = makeMachine();
    withClaudeHomes(m, { claudeAgent: homeOf(m, ".claude") });
    writeSkill(sharedSkills(m), "boil-tea");
    writeLock(m, { "boil-tea": "acme/kitchen" });
    linkTo(skillsOf(m, ".claude"), path.join(m.home, "moved-away"));

    const standing = () =>
      readdirSync(m.home, { recursive: true, encoding: "utf-8" })
        .toSorted()
        .map((name) => {
          const at = statSync(path.join(m.home, name), {
            throwIfNoEntry: false,
          });

          return [name, at?.mtimeMs, at?.ctimeMs, at?.size, at?.mode];
        });

    const before = standing();
    await read(m);
    expect(standing()).toEqual(before);
  });
});

const PLACES = ["none", "copy", "link", "dead", "empty"] as const;

interface Row {
  readonly name: string;
  readonly shared: "none" | "copy" | "empty";
  readonly source: string | null;
  readonly homes: readonly (typeof PLACES)[number][];
}

const HOMES = ["claudeAgent", "claudeAgent_team", "claudeAgent_new"];

const rowsFrom = (random: Random) =>
  Array.from(
    { length: random.int(9) },
    (_, i) =>
      ({
        name: `skill-${i}`,
        shared: random.pick(["none", "copy", "copy", "empty"]),
        source: random.pick([null, null, "acme/kitchen", "acme/garden"]),
        homes: HOMES.map(() => random.pick(PLACES)),
      }) satisfies Row
  );

const put = (at: string, name: string, how: Row["homes"][number]) => {
  if (how === "copy") {
    writeSkill(at, name, `Copy in ${path.basename(path.dirname(at))}.`);
  } else if (how === "empty") {
    mkdirSync(path.join(at, name), { recursive: true });
  } else if (how === "dead") {
    linkTo(path.join(at, name), path.join(at, `${name}-gone`));
  }
};

const homeWith = (rows: readonly Row[]) => {
  const m = makeMachine();
  const homes = HOMES.map(
    (id) => [id, path.join(m.home, "homes", id)] as const
  );
  withClaudeHomes(m, Object.fromEntries(homes));

  for (const row of rows) {
    put(sharedSkills(m), row.name, row.shared);

    for (const [i, [, home]] of homes.entries()) {
      const at = path.join(home, "skills");
      const how = row.homes[i] ?? "none";

      if (how === "link") {
        linkTo(path.join(at, row.name), path.join(sharedSkills(m), row.name));
      } else {
        put(at, row.name, how);
      }
    }
  }

  writeLock(
    m,
    Object.fromEntries(
      rows.flatMap(({ name, source }) =>
        source === null ? [] : [[name, source] as const]
      )
    )
  );

  return m;
};

const countedByHand = (rows: readonly Row[]) => {
  const sees = (row: Row, home: number) =>
    row.homes[home] === "copy" ||
    (row.homes[home] === "link" && row.shared === "copy");

  const works = rows.filter(
    (row) => row.shared === "copy" || HOMES.some((_, i) => sees(row, i))
  );

  const stands = rows.filter(
    (row) => row.shared !== "none" || row.homes.some((how) => how !== "none")
  );

  const unseen = HOMES.flatMap((id, i) => {
    const missed = works.filter((row) => !sees(row, i)).length;

    return missed === 0 ? [] : [[id, missed] as const];
  });

  return {
    count: works.length,
    unsourced: works.filter(({ source }) => source === null).length,
    repos: new Set(works.flatMap(({ source }) => source ?? [])).size,
    broken: stands.length - works.length,
    unread: 0,
    unseen: Object.fromEntries(unseen),
    unlisted: 0,
  };
};

const RANDOM_HOMES = Number(process.env.SKILL_HOMES ?? 60);

test(`counts ${RANDOM_HOMES} random homes as a plain count does, with one hash for one folder`, async () => {
  const seeds = Array.from({ length: RANDOM_HOMES }, (_, seed) => seed);

  const broken = await firstBroken(seeds, async (seed) => {
    const rows = rowsFrom(seeded(seed));
    const m = homeWith(rows);
    const reader = newSkillsReader();
    const { readAt: _at, rev, ...counts } = await read(m, reader);
    const again = await read(m, reader);
    const fresh = await read(m);
    rmSync(m.base, { recursive: true, force: true });

    if (!Bun.deepEquals(counts, countedByHand(rows))) {
      return `seed ${seed}: ${JSON.stringify({ rows, counts })}`;
    }

    return again.rev === rev && fresh.rev === rev
      ? null
      : `seed ${seed}: another hash`;
  });

  expect(broken).toBeNull();
});
