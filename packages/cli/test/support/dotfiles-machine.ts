import {
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import path from "node:path";

import { SOURCED_BY_DEVBOX } from "@devbox/machine/dotfiles-here.ts";
import { hashOf, manifestOf } from "@devbox/machine/dotfiles.ts";
import type { DotFile, DotSet } from "@devbox/machine/dotfiles.ts";

import { dotSet } from "./dotfiles.ts";
import type { FakeMachine } from "./host.ts";
import { devbox } from "./run.ts";

export const HUB = "https://hub.example.com";

/** What a hub answers to a code: a set, its version, and the words that say which. */
export const givenBy = async (
  files: readonly DotFile[],
  given: Partial<DotSet> & {
    readonly hub?: string | null;
    readonly n?: number;
    readonly name?: string;
  } = {}
) => {
  const { hub = null, n = 1, name = "Everyday", ...lists } = given;
  const set = dotSet(files, lists);

  return {
    ...set,
    hub,
    n,
    name,
    hash: await hashOf(await manifestOf(set)),
    id: "0123456789ab",
  };
};

type Given = Awaited<ReturnType<typeof givenBy>>;

/** Has the hub at `hub` answer every code with `given` from now on. */
export const hubGives = (
  m: FakeMachine,
  given: Given | { readonly error: string },
  { hub = HUB, status = 200 } = {}
) => {
  m.answer = (url) =>
    url === `${hub}/api/dotfiles/take`
      ? { status, body: JSON.stringify(given) }
      : undefined;
};

/** Where the machine keeps what it has from a hub, for one that no `devbox up` has set up. */
export const keptOn = (m: FakeMachine, ...parts: readonly string[]) =>
  path.join(m.home, ".config", "devbox", "dotfiles", ...parts);

type Told = Pick<
  NonNullable<Parameters<typeof devbox>[2]>,
  "answers" | "disk" | "pick"
> & { readonly hub?: string };

/** Pastes the line of the hub's page on `m`, says yes, and ticks nothing unless told otherwise. */
export const putOn = async (
  m: FakeMachine,
  { answers = ["y"], hub = HUB, ...told }: Told = {}
) =>
  await devbox(
    { HOME: m.home, DEVBOX_DOTFILES: "made-up-code" },
    ["dotfiles", "use", hub],
    { ...told, answers, machine: m }
  );

/** Runs `devbox dotfiles use` for `files`, as the hub gives them. */
export const putFiles = async (
  m: FakeMachine,
  files: readonly DotFile[],
  told: Told = {},
  given: Parameters<typeof givenBy>[1] = {}
) => {
  hubGives(m, await givenBy(files, given));

  return await putOn(m, told);
};

export const backOn = async (
  m: FakeMachine,
  { answers = ["y"], ...told }: Omit<Told, "hub"> = {}
) =>
  await devbox({ HOME: m.home }, ["dotfiles", "back"], {
    ...told,
    answers,
    machine: m,
  });

export const statusOn = async (
  m: FakeMachine,
  told: Omit<Told, "hub" | "pick"> = {}
) => await devbox({ HOME: m.home }, ["dotfiles"], { ...told, machine: m });

/** The two lines devbox keeps on top of a shell file of home that loads the set's. */
export const loadingOn = (m: FakeMachine, file: string) =>
  `${SOURCED_BY_DEVBOX}\n${file.startsWith(".z") ? "source" : "."} "${keptOn(m, "current", file)}"\n`;

const DEVBOXS =
  /(?:^|\/)(?:\.config\/devbox\/dotfiles|\.local\/state\/devbox|\.devbox-logs)\//u;

const stateAt = (file: string) => {
  const stat = lstatSync(file);

  if (stat.isSymbolicLink()) {
    return `-> ${readlinkSync(file)}`;
  }

  return `${(stat.mode % 0o1000).toString(8)} ${readFileSync(file, "utf-8")}`;
};

/**
 * Every file and link below `root` by its path: its mode and text, or where it leads. What devbox keeps
 * for itself is left out, so two of these tell whether a person's own files changed.
 */
export const filesIn = (root: string) =>
  Object.fromEntries(
    readdirSync(realpathSync(root), { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        path.relative(
          realpathSync(root),
          path.join(entry.parentPath, entry.name)
        )
      )
      .filter((file) => !DEVBOXS.test(file))
      .toSorted()
      .map((file) => [file, stateAt(path.join(root, file))])
  );

/** What a real program of this computer says in the home of `m`. */
export const saysOn = (m: FakeMachine, ...argv: readonly string[]) => {
  const { stderr, stdout } = Bun.spawnSync([...argv], {
    cwd: m.home,
    env: { HOME: m.home, PATH: process.env.PATH, TERM: "dumb" },
    stdin: "ignore",
  });

  return `${stdout.toString()}${stderr.toString()}`;
};
