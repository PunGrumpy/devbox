import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import {
  backOn,
  filesIn,
  givenBy,
  hubGives,
  keptOn,
  loadingOn,
  putOn,
  statusOn,
} from "../support/dotfiles-machine.ts";
import { dotFile } from "../support/dotfiles.ts";
import { dyingDisk } from "../support/dying-disk.ts";
import { write } from "../support/files.ts";
import { makeMachine } from "../support/host.ts";
import type { FakeMachine } from "../support/host.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const FILES = [
  ".zshrc",
  ".tmux.conf",
  ".made-up/one",
  ".made-up/two",
  ".config/made-up",
] as const;

const FOLDERS = [".made-up", ".config"] as const;

const VERSIONS = 3;

type Meddling =
  | { readonly by: "saves" | "links" | "removes"; readonly file: number }
  | { readonly by: "swaps"; readonly folder: number; readonly steps: number };

interface Meanwhile {
  readonly at: number;
  readonly what: Meddling;
}

interface Runs {
  readonly do: "back" | "look" | "use";
  /** The version a use puts. */
  readonly n: number;
  readonly ticks: readonly number[];
  readonly dies: number | null;
  readonly meanwhile: readonly Meanwhile[];
}

interface Meddles {
  readonly do: "links" | "removes" | "saves";
  readonly file: number;
}

type Step = Meddles | Runs;

const fileOf = (random: Random) => random.int(FILES.length);

const meddlingOf: (random: Random) => Meddling = (random) =>
  random.chance(0.3)
    ? {
        by: "swaps",
        folder: random.int(FOLDERS.length),
        steps: 1 + random.int(20),
      }
    : {
        by: random.pick(["saves", "saves", "links", "removes"]),
        file: fileOf(random),
      };

const runOf = (random: Random, what: Runs["do"]) =>
  ({
    do: what,
    n: 1 + random.int(VERSIONS),
    ticks: FILES.flatMap((_, i) => (random.chance(0.5) ? [i] : [])),
    dies: random.chance(0.3) ? random.int(90) : null,
    meanwhile: Array.from({ length: random.pick([0, 0, 1, 1, 2, 6]) }, () => ({
      at: 1 + random.int(80),
      what: meddlingOf(random),
    })),
  }) satisfies Runs;

const stepOf: (random: Random) => Step = (random) =>
  random.chance(0.6)
    ? runOf(random, random.pick(["use", "use", "use", "back", "back", "look"]))
    : {
        do: random.pick(["saves", "saves", "links", "removes"]),
        file: fileOf(random),
      };

const setOf = (n: number) =>
  FILES.flatMap((file, i) =>
    i === 0 || (i + n) % VERSIONS !== 0
      ? [dotFile(file, `the set's ${file} of version ${n}\n`)]
      : []
  );

const isLink = (at: string) =>
  lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink() === true;

const everyText = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      readFileSync(path.join(entry.parentPath, entry.name), "utf-8")
    )
    .join("\n");

const DEVBOXS = /(?:^|\/)\.devbox-[^/]+$/u;

interface World {
  readonly m: FakeMachine;
  readonly away: string;
  readonly mine: Map<string, string>;
  writes: number;
  before: {
    readonly files: ReturnType<typeof filesIn>;
    readonly kept: string;
  }[];
}

const swapBack = ({ m }: World, folder: string) => {
  const there = path.join(m.home, folder);

  if (isLink(there)) {
    rmSync(there);
    renameSync(`${there}-away`, there);
  }
};

const swapOut = ({ away, m }: World, folder: string) => {
  const there = path.join(m.home, folder);

  if (lstatSync(there, { throwIfNoEntry: false })?.isDirectory() === true) {
    renameSync(there, `${there}-away`);
    symlinkSync(path.join(away, folder), there);
  }
};

const isReached = ({ m }: World, file: string) =>
  !isLink(path.join(m.home, path.dirname(file)));

const meddle = (world: World, by: Meddles["do"], at: number) => {
  const file = FILES[at] ?? FILES[0];
  const there = path.join(world.m.home, file);

  if (!isReached(world, file)) {
    return;
  }

  world.before = [];
  world.writes += 1;
  world.mine.delete(file);
  mkdirSync(path.dirname(there), { mode: 0o700, recursive: true });

  if (by === "saves") {
    const text = `my own ${file}, written as number ${world.writes};\n`;
    write(`${there}.save`, text);
    renameSync(`${there}.save`, there);
    world.mine.set(file, text);

    return;
  }

  rmSync(there, { force: true });

  if (by === "links") {
    symlinkSync(path.join(world.away, "far"), there);
  }
};

const hiccup = (world: World, { meanwhile }: Runs) => {
  const swapped = new Map<number, string>();

  return (step: number) => {
    const back = swapped.get(step);

    if (back !== undefined) {
      swapBack(world, back);
    }

    for (const { at, what } of meanwhile) {
      if (at !== step) {
        continue;
      }

      if (what.by === "swaps") {
        const folder = FOLDERS[what.folder] ?? FOLDERS[0];
        swapOut(world, folder);
        swapped.set(step + what.steps, folder);
      } else {
        meddle(world, what.by, what.file);
      }
    }
  };
};

const titles = (ticks: readonly number[]) => ticks.map((i) => `~/${FILES[i]}`);

const goOn = async (world: World, step: Runs) => {
  const { m } = world;
  const { disk } = dyingDisk(step.dies ?? undefined, hiccup(world, step));
  const ticked = titles(step.ticks);
  const told = { disk, pick: [ticked, ticked, ticked, ticked] };

  if (step.do === "look") {
    return await statusOn(m, { disk });
  }

  if (step.do === "back") {
    return await backOn(m, told);
  }

  hubGives(m, await givenBy(setOf(step.n), { n: step.n }));

  return await putOn(m, told);
};

const lost = ({ m, mine }: World) => {
  const all = everyText(m.home);

  return [...mine.entries()].find(([, text]) => !all.includes(text.trim()));
};

const unreadable = ({ m }: World) => {
  const zshrc = path.join(m.home, ".zshrc");

  const isLoading =
    !isLink(zshrc) &&
    filesIn(m.home)[".zshrc"]?.includes(loadingOn(m, ".zshrc")) === true;

  if (!isLoading) {
    return false;
  }

  try {
    return !readFileSync(keptOn(m, "current", ".zshrc"), "utf-8").startsWith(
      "the set's"
    );
  } catch {
    return true;
  }
};

const versionOn = ({ m }: World) => {
  try {
    return readFileSync(keptOn(m, "current", ".zshrc"), "utf-8");
  } catch {
    return "none";
  }
};

const settle = async (world: World) => {
  const { m } = world;

  for (const folder of FOLDERS) {
    swapBack(world, folder);
  }

  const { code, err } = await statusOn(m);

  if (code !== 0) {
    return `the next command failed: ${err.split("\n")[0]}`;
  }

  const left = Object.keys(filesIn(m.home)).filter((file) =>
    DEVBOXS.test(file)
  );

  if (left.length > 0) {
    return "a finished run left its own files beside a person's";
  }

  return unreadable(world) ? "a shell loads a file that is not there" : null;
};

const play = async (world: World, step: Runs) => {
  const { m } = world;
  const files = filesIn(m.home);
  const kept = versionOn(world);
  const undone = step.do === "back" ? world.before.pop() : undefined;
  const isQuiet = step.meanwhile.length === 0;
  const isWhole = isQuiet && step.dies === null;
  const { code } = await goOn(world, step);

  if (undone !== undefined && isWhole && code !== 0) {
    return "a way back failed";
  }

  const why = await settle(world);

  if (step.do === "use" && isWhole) {
    world.before.push({ files, kept });
  } else if (step.do !== "look" && !isWhole) {
    world.before = [];
  }

  if (why !== null || undone === undefined || !isWhole) {
    return why;
  }

  return Bun.deepEquals(filesIn(m.home), undone.files) &&
    versionOn(world) === undone.kept
    ? null
    : "a way back did not give each file back as it was";
};

/**
 * Nothing devbox puts on a machine leaves home or goes through a link, and no text a person or their
 * editor wrote is lost, whatever they or another program do between any two steps on the disk and
 * wherever the run is killed. The next command finishes a run that was cut off, no shell loads a file
 * that is not there, and a way back gives each file back byte for byte when nobody touched them since.
 */
export const dotfiles: Search<Step> = {
  steps: (random) => [
    ...FILES.flatMap((_, file) =>
      random.chance(0.5) ? [{ do: "saves", file } as const] : []
    ),
    ...Array.from({ length: 2 + random.int(5) }, () => stepOf(random)),
  ],

  broken: async (steps) => {
    const m = makeMachine();
    const away = path.join(m.base, "away");
    write(path.join(away, "far"), "far away\n");
    write(path.join(away, ".made-up/one"), "far away too\n");
    write(path.join(away, ".config/made-up"), "far away as well\n");
    const outside = filesIn(away);
    const world: World = { away, m, before: [], mine: new Map(), writes: 0 };

    try {
      return await firstBroken(steps, async (step) => {
        if ("file" in step) {
          meddle(world, step.do, step.file);
        }

        const why = "file" in step ? null : await play(world, step);

        if (!Bun.deepEquals(filesIn(away), outside)) {
          return "something outside home changed";
        }

        const gone = lost(world);

        return gone === undefined ? why : `a person's ${gone[0]} is lost`;
      });
    } finally {
      rmSync(m.base, { force: true, recursive: true });
    }
  },
};
