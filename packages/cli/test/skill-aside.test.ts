import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { beginRun } from "@devbox/daemon/runs.ts";
import { setupMarker } from "@devbox/machine/setting-up.ts";
import { ALREADY_RUNNING, WORKSPACE_READS } from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import {
  ASIDE_REFUSED,
  ASIDE_TAKEN,
  asideAskOf,
  asideFields,
} from "@devbox/machine/skill-aside.ts";
import {
  SKILLS_CHANGED,
  SKILLS_PAGE_BYTES,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import {
  installedSkillsFile,
  skillLinksFile,
  skillsAddedFile,
  skillsFile,
} from "@devbox/machine/skills.ts";
import { Result, Schema } from "effect";

import type { AsideRecord } from "../src/machine/aside-store.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { foundBy } from "./search/search.ts";
import { skillAsides } from "./search/skill-asides.ts";
import {
  askedLog,
  makeCleanMachine,
  withCleanAgent,
} from "./support/clean-agent.ts";
import { clockAt } from "./support/clock.ts";
import { dyingDisk, fullDisk } from "./support/dying-disk.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { runWith } from "./support/run.ts";
import {
  linkTo,
  sharedSkills,
  withClaudeHomes,
  writeLock,
  writeSkill,
} from "./support/skill-homes.ts";
import { listFrom } from "./support/skill-lists.ts";
import { press } from "./support/skill-presses.ts";
import {
  asideAsk,
  asideDir,
  asideIds,
  askedAside,
  listNow,
  move,
  settle,
  treeOf,
  twoDisks,
} from "./support/skills-aside.ts";
import type { Under } from "./support/skills-aside.ts";

const REV = "0123456789ab";

const DAY = 24 * 60 * 60 * 1000;

const STOPS = (["one disk", "two disks"] as const).flatMap((disks) =>
  (["full", "killed"] as const).flatMap((kind) =>
    (["off", "back"] as const).map((act) => ({ act, disks, kind }))
  )
);

const START = Date.parse("2026-12-01T09:00:00.000Z");

const inHome = (m: FakeMachine, home: string, name = "") =>
  path.join(m.home, home, "skills", name);

const machine = () => {
  const m = makeMachine();

  withClaudeHomes(m, {
    claudeAgent: path.join(m.home, ".claude"),
    claudeAgent_client: path.join(m.home, ".claude-client"),
    claudeAgent_work: path.join(m.home, ".claude-work"),
  });

  writeSkill(sharedSkills(m), "tea");
  writeSkill(sharedSkills(m), "kettle");
  linkTo(inHome(m, ".claude", "tea"), "../../.agents/skills/tea");
  linkTo(inHome(m, ".claude-work", "tea"), path.join(sharedSkills(m), "tea"));
  writeSkill(inHome(m, ".claude-client"), "harbour");

  return m;
};

const homesOf = (m: FakeMachine) =>
  new Map(
    [".agents", ".claude", ".claude-client", ".claude-work"].flatMap((dir) => [
      ...treeOf(path.join(m.home, dir)),
    ])
  );

const namesIn = async (m: FakeMachine) => {
  const { skills } = await listNow(m);

  return skills.map(({ name }) => name);
};

const asideIn = async (m: FakeMachine, how: Under = {}) => {
  const { aside } = await listNow(m, how);

  return aside;
};

const Listed = Schema.Struct({
  dropped: Schema.optionalKey(Schema.Array(Schema.String)),
  repos: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  skills: Schema.Array(Schema.String),
});

const Lock = Schema.Struct({
  skills: Schema.Record(Schema.String, Schema.Unknown),
});

const listedAt = (file: string) =>
  readJson(Listed, readFileSync(file, "utf-8"));

const idIn = (m: FakeMachine) => asideIds(m).at(0) ?? "";

describe("a request to take a skill off", () => {
  test("holds an act, the list and one place, and comes back as it was asked", () => {
    const asked = { act: "off", at: 12, rev: REV } as const;

    expect(asideFields(asked)).toEqual({ act: "off", lines: "12", list: REV });
    expect(asideAskOf(asideFields(asked))).toEqual(Result.succeed(asked));
  });

  test("is refused when it is not exactly one", () => {
    const good = { act: "off", lines: "0", list: REV };

    const wrong: readonly Fields[] = [
      {},
      { ...good, act: "delete" },
      { ...good, lines: "all" },
      { ...good, lines: "0,1" },
      { ...good, lines: "01" },
      { ...good, lines: "1000" },
      { ...good, list: "012" },
      { ...good, accounts: "0" },
      { ...good, name: "tea" },
    ];

    for (const fields of wrong) {
      expect(asideAskOf(fields)).toEqual(Result.fail(ASIDE_REFUSED));
    }
  });

  test("is no read, since it moves folders", () => {
    expect(WORKSPACE_READS.some((read: string) => read === "aside")).toBe(
      false
    );
  });

  test("on another list, or for a place past its end, does nothing", async () => {
    const m = machine();
    const before = homesOf(m);
    const { list } = await listFrom(m);

    const old = await askedAside(m, { act: "off", lines: "0", list: REV });
    expect(old.status).toBe(409);
    expect(old.body).toContain(SKILLS_CHANGED);

    const past = await Array.fromAsync(
      ["off", "back"] as const,
      async (act) =>
        await askedAside(m, asideFields({ act, at: 90, rev: list.rev }))
    );

    for (const { body, status } of past) {
      expect(status).toBe(400);
      expect(body).toContain(ASIDE_REFUSED);
    }

    expect(homesOf(m)).toEqual(before);
    expect(existsSync(asideDir(m))).toBe(false);
  });

  test("waits for a run of devbox up, and for a machine that is being set up", async () => {
    const m = machine();
    const { list } = await listFrom(m);
    const asked = asideFields(asideAsk(list, "off", "tea"));

    const setup = { argv: ["bun", "devbox", "up"], pid: 4343 };
    m.processes.push(setup);
    write(setupMarker(m.home), JSON.stringify(setup));
    const settingUp = await askedAside(m, asked);
    m.processes.length = 0;

    const { value: run } = await runWith(m, beginRun(m.home, "apply"));
    m.processes.push({ argv: ["sh", "-c", `> ${run.exit}`], pid: 4242 });
    const running = await askedAside(m, asked);

    for (const { body, status } of [settingUp, running]) {
      expect(status).toBe(409);
      expect(body).toContain(ALREADY_RUNNING);
    }
  });
});

describe("a skill that is taken off", () => {
  test("goes with every link to it, and comes back exactly as it was", async () => {
    const m = machine();
    const before = homesOf(m);
    const { list } = await listFrom(m);

    const off = await askedAside(m, asideFields(asideAsk(list, "off", "tea")));
    expect(off).toEqual({
      status: 200,
      body: JSON.stringify({ act: "off", links: 2, left: 0 }),
    });

    expect(await namesIn(m)).toEqual(["harbour", "kettle"]);

    const { value: summary } = await runWith(m, newSkillsReader().now(m.home));
    expect(summary).toMatchObject({ aside: 1, count: 2 });

    expect([...homesOf(m).keys()].filter((at) => at.includes("tea"))).toEqual(
      []
    );

    const { list: now } = await listFrom(m);
    expect(now.aside?.map(({ name, source }) => ({ name, source }))).toEqual([
      { name: "tea", source: null },
    ]);

    const back = await askedAside(m, asideFields(asideAsk(now, "back", "tea")));
    expect(back).toEqual({
      status: 200,
      body: JSON.stringify({ act: "back", links: 2, left: 0 }),
    });

    expect(homesOf(m)).toEqual(before);
    expect(await asideIn(m)).toEqual([]);
  });

  test("waits in a place only this user can open, and no name is in a path there", async () => {
    const m = machine();
    await move(m, "off", "tea");

    expect(statSync(asideDir(m)).mode % 0o1000).toBe(0o700);

    const id = idIn(m);

    expect(
      statSync(path.join(asideDir(m), id, "record.json")).mode % 0o1000
    ).toBe(0o600);
    expect(readdirSync(path.join(asideDir(m), id)).toSorted()).toEqual([
      "0",
      "record.json",
    ]);
  });

  test("leaves a folder of the same name that another account has of its own, and the list says so", async () => {
    const m = machine();
    writeSkill(inHome(m, ".claude-client"), "tea", "The client's own.");
    const { list } = await listFrom(m);
    const row = list.skills.find(({ name }) => name === "tea");
    expect(row?.keptBy).toEqual([1]);
    expect(row?.ownOf).toBeUndefined();

    expect(await move(m, "off", "tea")).toBeNull();
    expect(
      readFileSync(inHome(m, ".claude-client", "tea/SKILL.md"), "utf-8")
    ).toContain("The client's own.");
    expect(await namesIn(m)).toContain("tea");
  });

  test("goes from the own folder of one account, and the list says whose", async () => {
    const m = machine();
    const { list } = await listFrom(m);
    expect(list.skills.find(({ name }) => name === "harbour")?.ownOf).toBe(1);

    expect(await move(m, "off", "harbour")).toBeNull();
    expect(existsSync(inHome(m, ".claude-client", "harbour"))).toBe(false);
    expect(await move(m, "back", "harbour")).toBeNull();
    expect(existsSync(inHome(m, ".claude-client", "harbour/SKILL.md"))).toBe(
      true
    );
  });

  test("that is itself a link loses only links, and what they lead to is not touched", async () => {
    const m = machine();
    const own = path.join(m.home, "dotfiles", "whistle");
    writeSkill(path.dirname(own), "whistle");
    linkTo(path.join(sharedSkills(m), "whistle"), "../../dotfiles/whistle");
    linkTo(inHome(m, ".claude", "whistle"), own);
    const before = [homesOf(m), treeOf(own)] as const;

    const { list } = await listFrom(m);
    expect(list.skills.find(({ name }) => name === "whistle")?.isLink).toBe(
      true
    );
    expect(await move(m, "off", "whistle")).toBeNull();
    expect(await namesIn(m)).not.toContain("whistle");
    expect(treeOf(own)).toEqual(before[1]);

    expect(await move(m, "back", "whistle")).toBeNull();
    expect([homesOf(m), treeOf(own)]).toEqual([...before]);
  });

  test("may be one no agent can read: a folder without SKILL.md, or a link to nothing", async () => {
    const m = machine();
    write(path.join(sharedSkills(m), "notes", "README.md"), "mine\n");
    linkTo(inHome(m, ".claude", "ghost"), path.join(m.base, "nowhere"));
    const before = homesOf(m);

    expect(await move(m, "off", "notes")).toBeNull();
    expect(await move(m, "off", "ghost")).toBeNull();
    expect(await namesIn(m)).toEqual(["harbour", "kettle", "tea"]);

    expect(await move(m, "back", "notes")).toBeNull();
    expect(await move(m, "back", "ghost")).toBeNull();
    expect(homesOf(m)).toEqual(before);
  });

  test("takes its links by a press with it, and they are such links again after", async () => {
    const m = machine();
    await press(m, "link", {
      accounts: ["claudeAgent_client"],
      skills: ["kettle"],
    });
    const linked = readFileSync(skillLinksFile(m.home), "utf-8");
    const before = homesOf(m);

    expect(await move(m, "off", "kettle")).toBeNull();
    expect(readFileSync(skillLinksFile(m.home), "utf-8")).not.toContain(
      "kettle"
    );
    expect(await move(m, "back", "kettle")).toBeNull();
    expect(readFileSync(skillLinksFile(m.home), "utf-8")).toBe(linked);
    expect(homesOf(m)).toEqual(before);
  });

  test("does not come back over something that has its name now", async () => {
    const m = machine();
    await move(m, "off", "tea");
    writeSkill(sharedSkills(m), "tea", "Another one.");
    const before = homesOf(m);
    const { list } = await listFrom(m);

    const back = await askedAside(
      m,
      asideFields(asideAsk(list, "back", "tea"))
    );

    expect(back.status).toBe(409);
    expect(back.body).toContain(ASIDE_TAKEN);
    expect(homesOf(m)).toEqual(before);
    expect(await asideIn(m)).toHaveLength(1);
  });

  test("comes back without a link whose place something else has, and says so", async () => {
    const m = machine();
    await move(m, "off", "tea");
    writeSkill(inHome(m, ".claude-work"), "tea", "Mine.");
    const { list } = await listFrom(m);

    const { body } = await askedAside(
      m,
      asideFields(asideAsk(list, "back", "tea"))
    );

    expect(body).toBe(JSON.stringify({ act: "back", links: 1, left: 1 }));
    expect(
      readFileSync(inHome(m, ".claude-work", "tea/SKILL.md"), "utf-8")
    ).toContain("Mine.");
  });

  test("stays where the place for it is a link, since that leads out of devbox's own folder", async () => {
    const m = machine();
    mkdirSync(path.join(m.base, "elsewhere"));
    linkTo(asideDir(m), path.join(m.base, "elsewhere"));
    const before = homesOf(m);

    expect(await move(m, "off", "tea")).toBe("failed");
    expect(homesOf(m)).toEqual(before);
    expect(readdirSync(path.join(m.base, "elsewhere"))).toEqual([]);
  });
});

const chosen = (m: FakeMachine, refs: readonly string[], repos = {}) => {
  write(skillsFile(m.home), JSON.stringify({ dropped: [], skills: refs }));
  write(installedSkillsFile(m.home), JSON.stringify({ repos, skills: refs }));
  write(skillsAddedFile(m.home), `agents claude-code\n${refs.join("\n")}\n`);
};

describe("a skill chosen through devbox", () => {
  test("leaves every list of devbox when it is taken off, and is offered again", async () => {
    const m = machine();
    chosen(m, ["acme/skills@tea", "acme/skills@kettle"]);
    expect(await move(m, "off", "tea")).toBeNull();

    expect(listedAt(skillsFile(m.home))).toEqual({
      dropped: ["acme/skills@tea"],
      skills: ["acme/skills@kettle"],
    });

    expect(listedAt(installedSkillsFile(m.home)).skills).toEqual([
      "acme/skills@kettle",
    ]);
    expect(readFileSync(skillsAddedFile(m.home), "utf-8")).toBe(
      "agents claude-code\nacme/skills@kettle\n"
    );
  });

  test("as a whole repo becomes the other skills of it that devbox put there", async () => {
    const m = machine();
    writeLock(m, {
      kettle: "acme/skills",
      mine: "acme/skills",
      tea: "acme/skills",
    });
    chosen(m, ["acme/skills"], {
      "acme/skills": {
        added: ["kettle", "tea"],
        before: ["mine"],
        isAdding: false,
      },
    });

    expect(await move(m, "off", "tea")).toBeNull();
    expect(listedAt(skillsFile(m.home)).skills).toEqual(["acme/skills@kettle"]);
    expect(listedAt(installedSkillsFile(m.home))).toEqual({
      skills: ["acme/skills@kettle"],
    });
  });

  test("stays chosen as a whole repo where nothing says which skills it has", async () => {
    const m = machine();
    chosen(m, ["acme/skills"]);
    expect(await move(m, "off", "tea")).toBeNull();
    expect(listedAt(skillsFile(m.home)).skills).toEqual(["acme/skills"]);
  });
});

const forget = async (m: FakeMachine) => {
  const { value } = await runWith(m, newSkillsReader().forget(m.home));

  return value;
};

const locked = (m: FakeMachine) => {
  const file = path.join(m.home, ".agents", ".skill-lock.json");

  return Object.keys(readJson(Lock, readFileSync(file, "utf-8")).skills);
};

describe("the lock of npx skills", () => {
  test("forgets what was taken off, in a home that is not this one", async () => {
    const m = machine();
    writeLock(m, { kettle: "acme/skills", tea: "acme/skills" });
    await move(m, "off", "tea");
    expect(locked(m)).toEqual(["kettle", "tea"]);

    const before = homesOf(m);
    expect(await forget(m)).toBe(true);
    expect(locked(m)).toEqual(["kettle"]);
    before.delete(path.join(m.home, ".agents", ".skill-lock.json"));

    for (const [at, says] of before) {
      expect(homesOf(m).get(at)).toBe(says);
    }

    const calls = m.calls.length;
    expect(await forget(m)).toBe(true);
    expect(m.calls).toHaveLength(calls);
  });

  test("keeps one that was put back before it was forgotten, and one a person added again", async () => {
    const m = machine();
    writeLock(m, { kettle: "acme/skills", tea: "acme/skills" });
    await move(m, "off", "tea");
    await move(m, "back", "tea");
    await move(m, "off", "kettle");
    writeSkill(sharedSkills(m), "kettle", "Added again.");

    expect(await forget(m)).toBe(true);
    expect(locked(m)).toEqual(["kettle", "tea"]);
  });

  test("is asked again later where npx failed", async () => {
    const m = machine();
    writeLock(m, { tea: "acme/skills" });
    await move(m, "off", "tea");
    m.respond = (argv) =>
      argv[0] === "npx"
        ? { code: 1, stderr: "offline", stdout: "" }
        : undefined;
    expect(await forget(m)).toBe(false);
    m.respond = () => {};

    expect(await forget(m)).toBe(true);
    expect(locked(m)).toEqual([]);
  });
});

const nameOnly = ({ name }: { readonly name: string }) => name;

const stoppedAt = async (
  { act, disks, kind }: (typeof STOPS)[number],
  at: number
) => {
  const m = machine();
  const other = disks === "two disks" ? twoDisks(m) : undefined;
  const whole = homesOf(m);

  if (act === "back") {
    await move(m, "off", "tea");
  }

  const before = homesOf(m);

  const { disk, steps } =
    kind === "full" ? fullDisk(at, other) : dyingDisk(at, undefined, other);

  const why = await move(m, act, "tea", { disk }).catch(() => "killed");
  const isOver = steps() < at;
  await settle(m, other === undefined ? {} : { disk: other });

  const now = homesOf(m);
  const isWhole = Bun.deepEquals(now, whole);
  const aside = await asideIn(m);
  rmSync(m.base, { force: true, recursive: true });

  return {
    isOver,
    said: {
      isWhole,
      aside: aside.map(nameOnly),
      isDone: why === null ? isWhole === (act === "back") : null,
      isUndone:
        why === "failed" && kind === "full"
          ? Bun.deepEquals(now, before)
          : null,
      left: isWhole
        ? []
        : [...now.keys()].filter((each) => /tea|\.devbox-/u.test(each)),
    },
  };
};

type Said = Awaited<ReturnType<typeof stoppedAt>>["said"];

const stoppedAnywhere: (
  how: (typeof STOPS)[number],
  at?: number
) => Promise<readonly Said[]> = async (how, at = 0) => {
  const { isOver, said } = await stoppedAt(how, at);

  return isOver ? [said] : [said, ...(await stoppedAnywhere(how, at + 1))];
};

const isRight = ({ aside, isDone, isUndone, isWhole, left }: Said) =>
  Bun.deepEquals(aside, isWhole ? [] : ["tea"]) &&
  ![isDone, isUndone].includes(false) &&
  left.length === 0;

describe("a disk", () => {
  test("that is another one than the folder's gets a copy, with the same files, links and modes", async () => {
    const m = machine();
    const tea = path.join(sharedSkills(m), "tea");
    write(path.join(tea, "scripts/pour.sh"), "#!/bin/sh\n");
    chmodSync(path.join(tea, "scripts/pour.sh"), 0o755);
    symlinkSync("scripts/pour.sh", path.join(tea, "pour"));
    const before = homesOf(m);
    const disk = twoDisks(m);

    expect(await move(m, "off", "tea", { disk })).toBeNull();
    expect(readdirSync(sharedSkills(m))).toEqual(["kettle"]);
    expect(await move(m, "back", "tea", { disk })).toBeNull();
    expect(homesOf(m)).toEqual(before);
    expect(statSync(path.join(tea, "scripts/pour.sh")).mode % 0o1000).toBe(
      0o755
    );
    expect(readdirSync(sharedSkills(m)).toSorted()).toEqual(["kettle", "tea"]);
  });

  test.each(STOPS)(
    "that is $kind at any step of $act loses nothing, on $disks",
    async (how) => {
      const said = await stoppedAnywhere(how);

      expect(said.length).toBeGreaterThan(5);
      expect(said.filter((each) => !isRight(each))).toEqual([]);
    }
  );
});

const daysOn = (m: FakeMachine) => {
  const time = clockAt(START);
  let boot = "one";
  let started = START;

  const how = () => ({
    clock: time.clock,
    up: { boot, ms: time.steady() - started },
  });

  return {
    how,
    time,
    isAside: async () => {
      const aside = await asideIn(m, how());

      return aside.length > 0;
    },
    reboot: () => {
      boot = `${boot}+`;
      started = time.steady();
    },
    live: async (days: number) => {
      await Array.fromAsync({ length: days }, async () => {
        time.skip(DAY);
        await settle(m, how());
      });
    },
  };
};

describe("the 30 days", () => {
  test("end with the folder deleted, and nothing else", async () => {
    const m = machine();
    const { how, isAside, live } = daysOn(m);
    await move(m, "off", "tea", how());
    const before = homesOf(m);

    const [taken] = await asideIn(m, how());
    expect(taken?.goes).toBe("2026-12-31T09:00:00.000Z");
    await live(29);
    expect(await isAside()).toBe(true);
    await live(1);
    expect(await isAside()).toBe(false);
    expect(readdirSync(asideDir(m))).toEqual(["days.json"]);
    expect(homesOf(m)).toEqual(before);
  });

  test("are not over because the clock jumped ahead, once or at every start", async () => {
    const m = machine();
    const { how, isAside, live, reboot, time } = daysOn(m);
    await move(m, "off", "tea", how());

    time.setTo(START + 400 * DAY);
    await settle(m, how());
    await settle(m, how());
    expect(await isAside()).toBe(true);

    await Array.fromAsync({ length: 10 }, async (_, start) => {
      reboot();
      time.setTo(START + (800 + 400 * start) * DAY);
      await settle(m, how());
    });

    expect(await isAside()).toBe(true);
    await live(20);
    expect(await isAside()).toBe(false);
  });

  test("still end where the clock was ahead when it was taken off, and went back since", async () => {
    const m = machine();
    const { how, isAside, live, time } = daysOn(m);
    time.setTo(START + 4000 * DAY);
    await move(m, "off", "tea", how());
    time.setTo(START);
    await live(29);
    expect(await isAside()).toBe(true);
    await live(1);
    expect(await isAside()).toBe(false);
  });

  test("last longer on a machine that was off meanwhile, and the list says until when", async () => {
    const m = machine();
    const { how, isAside, live, reboot, time } = daysOn(m);
    await move(m, "off", "tea", how());
    await live(10);
    time.skip(60 * DAY);
    reboot();
    await settle(m, how());
    expect(await isAside()).toBe(true);

    const [taken] = await asideIn(m, how());

    expect(taken?.goes).toBe(
      new Date(START + (10 + 60 + 19) * DAY).toISOString()
    );

    await live(19);
    expect(await isAside()).toBe(false);
  });

  test("never delete a folder that is not the one that was moved there", async () => {
    const m = machine();
    const { how, live } = daysOn(m);
    await move(m, "off", "tea", how());
    const id = idIn(m);

    const held = path.join(asideDir(m), id, "0");
    renameSync(held, `${m.base}/moved`);
    symlinkSync(path.join(m.home, ".claude-client"), held);
    const before = homesOf(m);

    await live(40);
    expect(readlinkSync(held)).toBe(path.join(m.home, ".claude-client"));
    expect(homesOf(m)).toEqual(before);
  });
});

const heldBefore = (m: FakeMachine, count: number) => {
  for (let nth = 0; nth < count; nth += 1) {
    const id = nth.toString(16).padStart(16, "0");

    const record = {
      at: START + nth,
      day: 0,
      folders: [],
      links: [],
      name: `${"n".repeat(200)}-${nth}`,
      owes: [],
      pressed: [],
      source: null,
      state: "aside",
    } satisfies AsideRecord;

    write(path.join(asideDir(m), id, "record.json"), JSON.stringify(record));
  }

  chmodSync(asideDir(m), 0o700);
};

describe("a list with more that was taken off than a page holds", () => {
  test("comes whole beside many skills, the newest first, in pages that fit", async () => {
    const m = machine();
    heldBefore(m, 60);

    for (let nth = 0; nth < 300; nth += 1) {
      writeSkill(sharedSkills(m), `${"s".repeat(100)}-${nth}`);
    }

    const { asked, list } = await listFrom(m);

    expect(list.skills).toHaveLength(303);
    expect(list.aside?.map(nameOnly)).toEqual(
      Array.from({ length: 60 }, (_, nth) => `${"n".repeat(200)}-${59 - nth}`)
    );
    expect(list.asideLeft).toBeUndefined();

    for (const { body } of asked) {
      expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(
        SKILLS_PAGE_BYTES + 100
      );
    }
  });

  test("says how many more there are beside few skills", async () => {
    const m = machine();
    heldBefore(m, 60);
    const { asked, list } = await listFrom(m);
    const { aside = [], asideLeft = 0 } = list;

    expect(asked).toHaveLength(1);
    expect(aside.length).toBeGreaterThan(20);
    expect(aside.length + asideLeft).toBe(60);
  });
});

describe("a machine a hub reaches through devboxd", () => {
  test("takes a skill off and puts it back, and devboxd writes no name down", async () => {
    const machineOf = makeCleanMachine();
    writeSkill(sharedSkills(machineOf.m), "tea");

    const answered = await withCleanAgent(machineOf, async ({ ask }) => {
      const pressed = async (act: "off" | "back") => {
        const { body } = await ask({ from: "0" }, "skills");
        const { rev } = readJson(SkillsPage, body);

        return await ask(asideFields({ act, rev, at: 0 }), "aside");
      };

      return [await pressed("off"), await pressed("back")];
    });

    expect(answered.map(({ body }) => body)).toEqual([
      JSON.stringify({ act: "off", links: 0, left: 0 }),
      JSON.stringify({ act: "back", links: 0, left: 0 }),
    ]);
    expect(askedLog(machineOf)).toContain('"op":"aside"');
    expect(askedLog(machineOf)).not.toContain("tea");
  });

  test("keeps every skill where it lets a hub only read", async () => {
    const machineOf = makeCleanMachine();
    writeSkill(sharedSkills(machineOf.m), "tea");

    const { status } = await withCleanAgent(
      machineOf,
      async ({ ask }) =>
        await ask(asideFields({ act: "off", at: 0, rev: REV }), "aside"),
      { allowed: false }
    );

    expect(status).toBe(403);
    expect(readdirSync(sharedSkills(machineOf.m))).toEqual(["tea"]);
  });
});

test.each([28, 3012, 5006, 5033, 5212])(
  "whatever happens in between, nothing a person made is lost, as in seed %i",
  async (seed) => {
    expect(await foundBy(skillAsides, [seed])).toEqual([]);
  }
);
