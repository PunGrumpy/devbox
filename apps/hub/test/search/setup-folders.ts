import type { Machine } from "@/lib/machines";
import { asksFor } from "@/lib/setups-give";
import { canUpdate, lineOf, lineWords } from "@/lib/setups-lines";
import { requestLists, withFolders } from "@/lib/setups-lists";
import type { HeldLists } from "@/lib/setups-lists";
import { tell } from "@/lib/setups-takers";
import { notesOn, viewOf } from "@/lib/setups-view";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import {
  item,
  keep,
  setupOf,
} from "../../../../packages/cli/test/support/setups";
import { machine } from "../support/machine";

const NAMES = ["desk-1", "laptop", "mini"] as const;

type Name = (typeof NAMES)[number];

const REFS = [
  "acme-tools/agent-skills@review",
  "acme-tools/agent-skills@plan",
  "studio-kit/skills",
  "Studio-Kit/skills@tidy-css",
] as const;

type Ref = (typeof REFS)[number];

const SKILLS = ["garden", "motion", "plan", "review", "tidy-css"] as const;

const SOURCES = [
  null,
  "acme-tools/agent-skills",
  "studio-kit/skills",
  "another-kit/skills",
] as const;

const WHOLE = new Map([
  ["acme-tools/agent-skills", ["plan", "review"]],
  ["studio-kit/skills", ["motion", "tidy-css"]],
]);

const MOST_LISTED = 3;
const NOW = Date.parse("2026-12-02T10:00:00Z");

interface Kept {
  readonly broken: string | null;
  readonly name: string;
  readonly source: string | null;
  readonly text: string;
}

type Trouble = "cut" | "mute" | "unread";

interface Folder {
  readonly skills: readonly Kept[];
  readonly trouble: Trouble | null;
}

type FoldersStep =
  | {
      readonly do: "put";
      readonly on: Name;
      readonly skill: Kept;
    }
  | { readonly do: "lose"; readonly name: string; readonly on: Name }
  | {
      readonly do: "trouble";
      readonly on: Name;
      readonly trouble: Trouble | null;
    }
  | { readonly do: "turn"; readonly on: Name }
  | { readonly do: "swap-devbox"; readonly on: Name }
  | { readonly do: "come-or-go"; readonly on: Name }
  | { readonly do: "report"; readonly on: Name }
  | { readonly do: "hub-reads"; readonly on: Name; readonly works: boolean }
  | { readonly do: "all-hear" }
  | { readonly do: "page-hears-machines" }
  | { readonly do: "page-hears-lists"; readonly works: boolean }
  | { readonly do: "list"; readonly ref: Ref }
  | { readonly do: "keep-off"; readonly on: Name; readonly ref: Ref }
  | { readonly do: "update"; readonly on: Name };

const hears = () => ({ do: "page-hears-machines" }) satisfies FoldersStep;

const step = (random: Random) => {
  const on = random.pick(NAMES);

  const put = () =>
    ({
      on,
      do: "put",
      skill: {
        broken: random.chance(0.1) ? "no-file" : null,
        name: random.pick(SKILLS),
        source: random.pick(SOURCES),
        text: random.pick(["a", "b"]),
      },
    }) satisfies FoldersStep;

  const report = () => ({ do: "report", on }) satisfies FoldersStep;

  const reads = () =>
    ({
      on,
      do: "hub-reads",
      works: random.chance(0.85),
    }) satisfies FoldersStep;

  const hearsLists = () =>
    ({
      do: "page-hears-lists",
      works: random.chance(0.9),
    }) satisfies FoldersStep;

  return random.pick<() => FoldersStep>([
    put,
    put,
    put,
    () => ({ do: "lose", name: random.pick(SKILLS), on }),
    () => ({
      on,
      do: "trouble",
      trouble: random.pick([null, null, "cut", "mute", "unread"]),
    }),
    () => ({ do: "all-hear" }),
    () => ({ do: "all-hear" }),
    () => ({ do: "all-hear" }),
    () => ({ do: "turn", on }),
    () => ({ do: "swap-devbox", on }),
    () => ({ do: "come-or-go", on }),
    report,
    report,
    report,
    reads,
    reads,
    reads,
    hears,
    hears,
    hears,
    hearsLists,
    hearsLists,
    hearsLists,
    () => ({ do: "list", ref: random.pick(REFS) }),
    () => ({ on, do: "keep-off", ref: random.pick(REFS) }),
    () => ({ do: "update", on }),
    () => ({ do: "update", on }),
  ])();
};

const revOf = (folder: Folder) =>
  Bun.hash(JSON.stringify(folder)).toString(16).padStart(12, "0").slice(0, 12);

const summaryOf = (folder: Folder) => ({
  broken: folder.skills.filter(({ broken }) => broken !== null).length,
  count: folder.skills.length,
  repos: 0,
  rev: revOf(folder),
  unlisted: 0,
  unread: folder.trouble === "unread" ? 1 : 0,
  unseen: {},
  unsourced: 0,
});

const listOf = ({ skills, trouble }: Folder) => {
  const all = skills.toSorted((a, b) => (a.name < b.name ? -1 : 1));
  const read = trouble === "unread" ? all.slice(1) : all;
  const listed = trouble === "cut" ? all.slice(0, MOST_LISTED) : read;

  return {
    knowsSources: trouble !== "mute",
    left: trouble === "cut" ? all.length - listed.length : 0,
    readAt: "2026-12-02T09:58:00Z",
    skills: listed.map(({ text, ...skill }) => ({
      ...skill,
      hashes: [text],
      source: trouble === "mute" ? null : skill.source,
    })),
  };
};

const partsOf = (ref: string) => {
  const [repo = "", name] = ref.toLowerCase().split("@");

  return { name, repo };
};

const holds = ({ skills }: Folder, ref: string) => {
  const { name, repo } = partsOf(ref);

  return skills.some(
    (skill) =>
      skill.broken === null &&
      skill.source === repo &&
      (name === undefined || skill.name === name)
  );
};

const isTaken = ({ skills }: Folder, ref: string) => {
  const { name, repo } = partsOf(ref);

  return skills.some((skill) => skill.name === name && skill.source !== repo);
};

const withSkill = (folder: Folder, skill: Kept) =>
  ({
    ...folder,
    skills: [
      ...folder.skills.filter(({ name }) => name !== skill.name),
      skill,
    ].toSorted((a, b) => (a.name < b.name ? -1 : 1)),
  }) satisfies Folder;

const fetched = (folder: Folder, ref: string) => {
  const { name, repo } = partsOf(ref);
  let now = folder;

  for (const each of name === undefined ? (WHOLE.get(repo) ?? []) : [name]) {
    now = withSkill(now, { broken: null, name: each, source: repo, text: "a" });
  }

  return now;
};

interface There {
  folder: Folder;
  isListed: boolean;
  isOld: boolean;
  isOn: boolean;
  told: Folder;
}

type HubState = "changing" | "current" | "no-answer" | "untold";

interface Held {
  readonly folder: Folder | null;
  readonly state: HubState;
}

const EMPTY: Folder = { skills: [], trouble: null };

const createWorld = () => {
  const there = new Map<Name, There>(
    NAMES.map((name) => [
      name,
      {
        folder: EMPTY,
        isListed: true,
        isOld: false,
        isOn: true,
        told: EMPTY,
      },
    ])
  );

  const held = new Map<string, Held>();
  const refs = new Set<Ref>([REFS[0], REFS[2]]);
  const offs = new Map<string, readonly [Name, Ref]>();
  let shown: readonly Machine[] = [];
  let shownTold = new Map<string, Folder>();
  let lists: HeldLists | null = null;
  let shownHeld = new Map<string, Folder | null>();
  let isFailed = false;

  const at = (name: Name) => {
    const found = there.get(name);

    if (found === undefined) {
      throw new Error(`no machine ${name}`);
    }

    return found;
  };

  const setup = () =>
    setupOf(
      NAMES,
      [...refs].map((ref) => item("skill", ref)),
      {
        keeps: [...offs.values()].map(([name, ref]) =>
          keep(name, { id: ref, kind: "skill" }, "not")
        ),
      }
    );

  const reported = (name: Name) => {
    const { isOld, isOn, told } = at(name);

    const it = machine(name, {
      chosen: { agents: ["claude"], apps: [], skills: [], tools: [] },
      copying: { off: [], signsIn: true, unlisted: 0 },
      installed: { agents: ["claude"], tools: [] },
      runs: [],
      state: isOn ? "online" : "offline",
    });

    return (isOld ? it : { ...it, skills: summaryOf(told) }) satisfies Machine;
  };

  const hearMachines = () => {
    const names = NAMES.filter((name) => at(name).isListed);

    shown = names.map(reported);
    shownTold = new Map(names.map((name) => [name, at(name).told]));
  };

  const hearLists = async (works: boolean) => {
    const answers = NAMES.map((name) => {
      const { folder = null, state = "untold" } = held.get(name) ?? {};

      return {
        list:
          folder === null ? null : { ...listOf(folder), rev: revOf(folder) },
        machine: name,
        state,
      };
    });

    const [first, ...others] = answers;

    const answer = await requestLists(shown, async () => {
      await Promise.resolve();

      return Response.json({ ...first, others }, { status: works ? 200 : 502 });
    });

    isFailed = !answer.ok;

    if (answer.ok) {
      lists = answer.value;
      shownHeld = new Map(
        shown.length === 0
          ? []
          : NAMES.map((name) => [name, held.get(name)?.folder ?? null])
      );
    }
  };

  hearMachines();

  return {
    at,
    hearLists,
    hearMachines,
    hubReads: (name: Name, works: boolean) => {
      const { folder, told } = at(name);
      const before = held.get(name)?.folder ?? null;
      const isSame = revOf(folder) === revOf(told);

      if (!works) {
        held.set(name, { folder: before, state: "no-answer" });
      } else if (isSame) {
        held.set(name, { folder, state: "current" });
      } else {
        held.set(name, { folder, state: "changing" });
      }
    },
    keepOff: (name: Name, ref: Ref) => {
      const key = `${name} ${ref}`;

      if (!offs.delete(key)) {
        offs.set(key, [name, ref]);
      }
    },
    list: (ref: Ref) => {
      if (!refs.delete(ref)) {
        refs.add(ref);
      }
    },
    page: () => ({
      knows: (name: Name) => {
        const it = shown.find((each) => each.name === name);
        const list = shownHeld.get(name) ?? null;

        return (
          it?.state === "online" &&
          list?.trouble === null &&
          it.skills?.rev === revOf(list)
        );
      },
      setup: setup(),
      machines: withFolders(shown, lists, isFailed),
      told: shownTold,
      wants: (name: Name) =>
        [...refs].filter((ref) => !offs.has(`${name} ${ref}`)),
    }),
  };
};

type World = ReturnType<typeof createWorld>;

type Page = ReturnType<World["page"]>;

const sentTo = ({ machines, setup }: Page, name: Name) => {
  const { now } = tell(setup, machines, { on: [name] }, new Map());

  return now.flatMap(({ things }) =>
    asksFor(things, false).flatMap(({ skills }) => [...skills])
  );
};

interface Truth {
  readonly free: readonly string[];
  readonly isKnown: boolean;
  readonly lacks: readonly string[];
}

const truthOf = ({ knows, told, wants }: Page, name: Name) => {
  const folder = told.get(name);

  if (folder === undefined) {
    return null;
  }

  const lacks = wants(name).filter((ref) => !holds(folder, ref));

  return {
    free: lacks.filter((ref) => !isTaken(folder, ref)),
    isKnown: knows(name),
    lacks,
  } satisfies Truth;
};

const lineOn = ({ machines, setup }: Page, name: Name) => {
  const view = viewOf(setup, machines);
  const standings = view.standings.find((each) => each.machine === name);

  if (standings === undefined) {
    throw new Error(`${name} shares the setup and has no line`);
  }

  return lineOf({
    copying: null,
    machine: machines.find((each) => each.name === name) ?? null,
    notes: notesOn(view, name),
    now: NOW,
    standings,
  });
};

const ALL_THERE = new Set(["all", "fewer"]);

const wrongLine = (
  line: ReturnType<typeof lineOf>,
  { free, isKnown, lacks }: Truth
) => {
  const saysAll = lineWords(line, null).startsWith("Has it all");
  const counted = line.kind === "behind" ? line.things.length : 0;

  if (saysAll && lacks.length > 0) {
    return "a line says that a machine has it all, and its folder lacks a skill";
  }

  if (line.kind === "in-the-way" && lacks.length === free.length) {
    return "a line says that another skill is in the way, and none is";
  }

  if (counted > free.length) {
    return "a line counts more behind than the folder lacks";
  }

  if (isKnown && counted < free.length) {
    return "a line does not count all that the folder lacks";
  }

  return isKnown && lacks.length === 0 && !ALL_THERE.has(line.kind)
    ? "a line does not say that a machine has it all, and it does"
    : null;
};

const wrongUpdate = (
  line: ReturnType<typeof lineOf>,
  sent: readonly string[],
  { free }: Truth
) => {
  const counted = line.kind === "behind" ? line.things.length : 0;
  const can = new Set(free.map((ref) => ref.toLowerCase()));

  if (sent.length !== counted || canUpdate(line) !== sent.length > 0) {
    return "an update brings another number than the line says";
  }

  return sent.every((ref) => can.has(ref.toLowerCase()))
    ? null
    : "an update names a skill that is there, or that another one is in the way of";
};

const wrongOn = (page: Page, name: Name) => {
  const line = lineOn(page, name);
  const sent = sentTo(page, name);
  const truth = truthOf(page, name);
  const it = page.machines.find((each) => each.name === name);

  if (truth === null) {
    return line.kind === "gone" && sent.length === 0
      ? null
      : "a machine that is not on the hub any more has a line or gets something";
  }

  if (
    line.kind === "all" &&
    it?.folder === null &&
    page.wants(name).length > 0
  ) {
    return "a line says that a machine has it all, and nobody can tell its folder";
  }

  return wrongLine(line, truth) ?? wrongUpdate(line, sent, truth);
};

const report = (world: World, name: Name) => {
  const there = world.at(name);

  there.told = there.isOn ? there.folder : there.told;
};

const act = async (world: World, one: FoldersStep) => {
  switch (one.do) {
    case "put": {
      const there = world.at(one.on);

      there.folder = withSkill(there.folder, one.skill);
      break;
    }

    case "lose": {
      const there = world.at(one.on);

      there.folder = {
        ...there.folder,
        skills: there.folder.skills.filter(({ name }) => name !== one.name),
      };
      break;
    }

    case "trouble": {
      const there = world.at(one.on);

      there.folder = { ...there.folder, trouble: one.trouble };
      break;
    }

    case "turn": {
      world.at(one.on).isOn = !world.at(one.on).isOn;
      break;
    }

    case "swap-devbox": {
      world.at(one.on).isOld = !world.at(one.on).isOld;
      break;
    }

    case "come-or-go": {
      world.at(one.on).isListed = !world.at(one.on).isListed;
      break;
    }

    case "all-hear": {
      for (const name of NAMES) {
        report(world, name);
        world.hubReads(name, world.at(name).isOn);
      }

      world.hearMachines();
      await world.hearLists(true);
      break;
    }

    case "report": {
      report(world, one.on);
      break;
    }

    case "hub-reads": {
      world.hubReads(one.on, one.works && world.at(one.on).isOn);
      break;
    }

    case "page-hears-machines": {
      world.hearMachines();
      break;
    }

    case "page-hears-lists": {
      await world.hearLists(one.works);
      break;
    }

    case "list": {
      world.list(one.ref);
      break;
    }

    case "keep-off": {
      world.keepOff(one.on, one.ref);
      break;
    }

    case "update": {
      const there = world.at(one.on);

      for (const ref of sentTo(world.page(), one.on)) {
        there.folder = fetched(there.folder, ref);
      }

      break;
    }

    default: {
      one satisfies never;
    }
  }
};

/**
 * Three machines that share a setup of skills, whose folders change by hand and by updates while a
 * person looks. The machine reports, the hub reads the list and the page hears of both, each in its
 * own time and in any order. After every step, by the folder as each machine last told it to the
 * page: none has it all while its folder lacks a skill of the setup or nobody can tell the folder,
 * what a line counts as behind is what the folder lacks, and an update names just that, and nothing
 * that another skill by its name is in the way of.
 */
export const setupFolders: Search<FoldersStep> = {
  steps: (random) =>
    Array.from({ length: 6 + random.int(40) }, () => step(random)),
  broken: async (steps) => {
    const world = createWorld();

    return await firstBroken(steps, async (one) => {
      await act(world, one);

      const page = world.page();

      return (
        NAMES.map((name) => wrongOn(page, name)).find((why) => why !== null) ??
        null
      );
    });
  },
};
