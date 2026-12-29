import {
  hashOf,
  manifestOf,
  MAX_VERSIONS,
} from "../../../packages/machine/src/dotfiles";
import type { DotLists, DotSet } from "../../../packages/machine/src/dotfiles";
import type { Dataset } from "./datasets";

const SHELL = new URL("../../../packages/cli/shell/", import.meta.url);

const shellFile = async (name: string) =>
  await Bun.file(new URL(name, SHELL)).text();

const [STARSHIP, ZPROFILE, ZSHENV, ZSHRC] = await Promise.all(
  ["starship.toml", "zprofile", "zshenv", "zshrc"].map(shellFile)
);

/** What a save says of a version, beside what the version holds. */
interface Said {
  readonly at: string | null;
  readonly by: string | null;
  readonly n: number;
  readonly what: string;
}

export interface Version extends Said {
  readonly bytes: number;
  readonly hash: string;
  readonly set: DotSet;
}

export interface Named {
  readonly id: string;
  /** The agents, skills and tools beside the files, or those of the newest version where nobody saved since. */
  readonly lists?: DotLists;
  readonly name: string;
  /** The newest first. */
  readonly versions: readonly Version[];
}

/** What a machine says of the dotfiles it has. */
export interface Has {
  readonly at: string;
  readonly changed: readonly string[];
  /** The hash of what it was given, where that is not the hash of the version. */
  readonly given?: string;
  readonly hash: string;
  readonly later: boolean;
  readonly more: number;
  readonly own: readonly { readonly lines: number; readonly path: string }[];
  readonly set: string;
  readonly version: number;
}

export interface Shelf {
  /** By the name of the machine, as the dataset has it. */
  readonly machines: ReadonlyMap<string, Has>;
  readonly sets: readonly Named[];
}

export const versionOf = async (set: DotSet, said: Said) => {
  const manifest = await manifestOf(set);

  return {
    ...said,
    set,
    bytes: manifest.files.reduce((sum, { bytes }) => sum + bytes, 0),
    hash: await hashOf(manifest),
  } satisfies Version;
};

const EMPTY: DotSet = { agents: [], files: [], skills: [], tools: [] };

const writing =
  (path: string, text: string, runs = false) =>
  (set: DotSet) =>
    ({
      ...set,
      files: [
        ...set.files.filter((file) => file.path !== path),
        { path, runs, text },
      ].toSorted((a, b) => a.path.localeCompare(b.path)),
    }) satisfies DotSet;

const editing = (path: string, from: string, to: string) => (set: DotSet) =>
  ({
    ...set,
    files: set.files.map((file) =>
      file.path === path ? { ...file, text: file.text.replace(from, to) } : file
    ),
  }) satisfies DotSet;

const adding = (lists: Partial<Omit<DotSet, "files">>) => (set: DotSet) =>
  ({
    ...set,
    agents: [...set.agents, ...(lists.agents ?? [])],
    skills: [...set.skills, ...(lists.skills ?? [])],
    tools: [...set.tools, ...(lists.tools ?? [])],
  }) satisfies DotSet;

type Change = (set: DotSet) => DotSet;

const HOUR = 60;
const DAY = 24 * HOUR;

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const JO = "made-up-user";
const MINT = "example-dev";

type Step = readonly [
  what: string,
  minutes: number,
  change: Change,
  by?: string,
];

const historyOf = async (first: number, steps: readonly Step[]) => {
  let set = EMPTY;

  const made = steps.map(([what, minutes, change, by = JO], index) => {
    set = change(set);

    return {
      set,
      said: { by, what, at: minutesAgo(minutes), n: first + index },
    };
  });

  const versions = await Promise.all(
    made.map(async ({ said, set: held }) => await versionOf(held, said))
  );

  return versions.toReversed();
};

const all =
  (...changes: readonly Change[]) =>
  (set: DotSet) => {
    let changed = set;

    for (const change of changes) {
      changed = change(changed);
    }

    return changed;
  };

const LAST_LINE = "true\n";

const ALIASES = `alias gs='git status -sb'
alias gd='git diff'
alias ll='ls -lah'
alias dev='cd ~/Developments'
`;

const RULES = `# Rules for every agent

- Read the project's own AGENTS.md before you change anything.
- Run the tests you touched, and say which you ran.
- Ask before you delete, push or deploy.
- Write commits like a person: one change, one line that says why.
`;

const GIT = `[user]
	name = Jo Example
	email = jo@example.com
[init]
	defaultBranch = main
[pull]
	rebase = true
[push]
	autoSetupRemote = true
[alias]
	undo = reset --soft HEAD~1
`;

const TMUX = `set -g mouse on
set -g history-limit 50000
set -g base-index 1
`;

const MAIN = `#!/bin/sh
# Goes to main and takes what is new.
git switch main && git pull --ff-only
`;

const SHELL_FILES = all(
  writing(".config/starship.toml", STARSHIP ?? ""),
  writing(
    ".zprofile",
    (ZPROFILE ?? "").replace(
      /^source (?<beside>"[^"]+\/)zshenv"$/mu,
      'if [[ -r $1.zshenv" ]]; then source $1.zshenv"; elif [[ -r ~/.zshenv ]]; then source ~/.zshenv; fi'
    )
  ),
  writing(".zshenv", ZSHENV ?? ""),
  writing(".zshrc", ZSHRC ?? "")
);

const DEVBOX = {
  id: "devbox",
  name: "devbox",
  versions: [
    await versionOf(SHELL_FILES(EMPTY), {
      at: null,
      by: null,
      n: 1,
      what: "Comes with devbox",
    }),
  ],
} satisfies Named;

/** The set that comes with the hub, which every dataset has and nobody changes. */
export const DEVBOX_SET = DEVBOX;

const WORK_FIRST = all(
  SHELL_FILES,
  editing(".zshrc", LAST_LINE, `\n${ALIASES}${LAST_LINE}`),
  writing(".config/git/ignore", ".DS_Store\n.env.local\n*.log\n"),
  writing(".gitconfig", GIT),
  writing(".tmux.conf", TMUX),
  writing(".local/bin/to-main", MAIN, true),
  adding({
    agents: ["claude", "codex"],
    skills: ["acme-tools/agent-skills@write-tests"],
    tools: ["node", "uv", "go", "pnpm"],
  })
);

const WORK_STEPS: readonly Step[] = [
  ["Added pnpm", 11 * DAY, WORK_FIRST],
  ["Rules for agents", 9 * DAY, writing("AGENTS.md", RULES)],
  [
    "Added review-ui and break-ui",
    2 * DAY,
    adding({
      skills: ["studio-kit/skills@review-ui", "studio-kit/skills@break-ui"],
    }),
    MINT,
  ],
  [
    "New short command gl",
    DAY,
    editing(
      ".zshrc",
      "alias ll=",
      "alias gl='git log --oneline --graph -20'\nalias ll="
    ),
  ],
  [
    "The branch is purple",
    2 * HOUR,
    editing(
      ".config/starship.toml",
      `format = "[$branch]($style) "\nstyle = "bright-black"`,
      `format = "[$branch]($style) "\nstyle = "purple"`
    ),
  ],
];

const work = async (name: string) =>
  ({
    name,
    id: "4a1f0c9e27b3",
    versions: await historyOf(8, WORK_STEPS),
  }) satisfies Named;

const SERVER_PROMPT = `format = "$hostname$directory$character"

[hostname]
ssh_only = false
format = "[$hostname]($style) "
style = "bold red"
`;

const servers = async () =>
  ({
    id: "c07d5be18f42",
    name: "Servers",
    versions: await historyOf(1, [
      ["", 40 * DAY, all(SHELL_FILES, adding({ tools: ["kubectl"] }))],
      [
        "A red name, to look twice",
        17 * DAY,
        writing(".config/starship.toml", SERVER_PROMPT),
      ],
    ]),
  }) satisfies Named;

const has = (
  { id, versions }: Named,
  n: number,
  given: Partial<Omit<Has, "hash" | "set" | "version">> = {}
) =>
  ({
    at: minutesAgo(90),
    changed: [],
    hash: versions.find((version) => version.n === n)?.hash ?? "",
    later: false,
    more: 0,
    own: [
      { lines: 0, path: ".gitconfig" },
      { lines: 0, path: ".zprofile" },
      { lines: 0, path: ".zshenv" },
      { lines: 3, path: ".zshrc" },
    ],
    set: id,
    version: n,
    ...given,
  }) satisfies Has;

const newestOf = ({ versions }: Named) => versions[0]?.n ?? 0;

const yours = async () => {
  const [mine, other] = await Promise.all([work("Work"), servers()]);

  return {
    machines: new Map([
      [
        "box-1",
        has(mine, newestOf(mine), { changed: [".config/starship.toml"] }),
      ],
      ["cloud-2", has(mine, 8)],
      ["desktop", has(other, newestOf(other), { at: minutesAgo(3 * DAY) })],
    ]),
    sets: [mine, other],
  } satisfies Shelf;
};

const demo = async () => {
  const [mine, other] = await Promise.all([work("Everyday"), servers()]);

  return {
    machines: new Map([
      ["build-2", has(mine, 9, { later: true })],
      [
        "edge-7",
        has(mine, newestOf(mine), { changed: [".config/starship.toml"] }),
      ],
      ["lab-3", has(DEVBOX, 1, { at: minutesAgo(6 * DAY) })],
      ["mini-5", has(other, newestOf(other))],
    ]),
    sets: [mine, other],
  } satisfies Shelf;
};

const LONG_WHAT =
  "Diagnostics and formatting on save for every language, the lock file that goes with it, and a prompt that says which cluster, which branch and how long the last command took, on one line and not two.";

const FOLDERS = [
  [".config/ghostty/themes", ".conf"],
  [".config/nvim/lua/config", ".lua"],
  [".config/nvim/lua/plugins", ".lua"],
  [".config/zellij/layouts", ".kdl"],
  [".local/bin", ""],
] as const;

const FILES = [
  "autocomplete",
  "colorscheme",
  "diagnostics-and-formatting-on-save-for-every-language",
  "explorer",
  "git",
  "keymaps",
  "lsp",
  "options",
  "statusline",
  "treesitter",
];

const LOCKED = 2350;

const LOCK_FILE = `{\n${Array.from(
  { length: LOCKED },
  (_, index) =>
    `  "plugin-${String(index).padStart(4, "0")}.nvim": { "branch": "main", "commit": "${index.toString(16).padStart(40, "0")}" }`
).join(",\n")}\n}\n`;

const REPOS = [
  "acme-tools/agent-skills",
  "studio-kit/skills",
  "example-labs/a-repository-with-a-very-long-name-indeed",
  "jo-example/skills",
];

const SKILLS = Array.from(
  { length: 40 },
  (_, index) =>
    `${REPOS[index % REPOS.length]}@${index % 7 === 0 ? "find-duplicate-functions-before-writing-new-ones" : "review"}-${index + 1}`
);

const ALL_LISTS = {
  agents: ["claude", "codex", "opencode", "grok", "agy", "devin"],
  skills: SKILLS,
  tools: [
    "node",
    "python",
    "uv",
    "go",
    "rust",
    "deno",
    "pnpm",
    "java",
    "zig",
    "terraform",
    "kubectl",
  ],
};

const EVERYTHING = all(
  WORK_FIRST,
  writing("AGENTS.md", RULES),
  writing(".config/nvim/lazy-lock.json", LOCK_FILE),
  ...FOLDERS.flatMap(([folder, end]) =>
    FILES.map((name) =>
      writing(`${folder}/${name}${end}`, `made up ${name}\n`, end === "")
    )
  ),
  (set) => ({ ...set, ...ALL_LISTS })
);

const NEWEST = 148;

const worst = async () => {
  const everything = {
    id: "9e63a7d0b581",
    name: "Aleksandra’s everyday terminal for the shop and docs repos 2",
    versions: await historyOf(
      NEWEST - MAX_VERSIONS,
      Array.from({ length: MAX_VERSIONS + 1 }, (_, index) => {
        const theme = writing(".config/bat/config", `--theme=${index}\n`);

        return [
          index % 5 === 0 ? LONG_WHAT : "x",
          (MAX_VERSIONS - index) * 7 * HOUR + 2,
          index === 0 ? all(EVERYTHING, theme) : theme,
          "aleksandra-wisniewska-kowalczyk-dev-ops",
        ] satisfies Step;
      })
    ),
  } satisfies Named;

  const x = {
    id: "0b7c21fd94ea",
    name: "x",
    versions: await historyOf(1, [["", 400 * DAY, (set) => set]]),
  } satisfies Named;

  const thai = {
    id: "5d18e2b6c03f",
    name: "เทอร์มินัลสำหรับงาน customer-onboarding 🚚",
    versions: await historyOf(1, [["เริ่มใหม่", 3, SHELL_FILES]]),
  } satisfies Named;

  const files = everything.versions[0]?.set.files ?? [];
  const names = files.map(({ path }) => path);

  return {
    machines: new Map([
      [
        "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-0001.corp",
        has(everything, NEWEST - MAX_VERSIONS, {
          changed: names.slice(0, 20),
          later: true,
          more: names.length - 20,
          own: [
            { lines: 1284, path: ".gitconfig" },
            { lines: 0, path: ".zprofile" },
            { lines: 1, path: ".zshenv" },
            { lines: 128_400, path: ".zshrc" },
          ],
        }),
      ],
      ["j", has({ ...x, id: "f00000000000" }, 1)],
      ["mini-5", has(thai, 1, { at: minutesAgo(500 * DAY) })],
    ]),
    sets: [everything, x, thai],
  } satisfies Shelf;
};

const many = async () => {
  const { versions } = await servers();

  return {
    machines: new Map(),
    sets: Array.from({ length: 20 }, (_, index) => ({
      versions,
      id: (index + 1).toString(16).padStart(12, "0"),
      name: `Servers ${index + 1}`,
    })),
  } satisfies Shelf;
};

const together = async () => {
  const everyday = await work("Everyday");
  const newest = newestOf(everyday);

  return {
    machines: new Map([
      ["desk-1", has(everyday, newest)],
      ["laptop", has(everyday, newest)],
      ["mini", has(everyday, newest - 1, { at: minutesAgo(4 * DAY) })],
    ]),
    sets: [everyday],
  } satisfies Shelf;
};

const NOTHING: Shelf = { machines: new Map(), sets: [] };

const SHELVES = new Map<Dataset, Shelf>(
  await Promise.all([
    many().then((shelf) => ["many", shelf] as const),
    together().then((shelf) => ["together", shelf] as const),
    together().then((shelf) => ["odd", shelf] as const),
    demo().then((shelf) => ["demo", shelf] as const),
    worst().then((shelf) => ["worst", shelf] as const),
    yours().then((shelf) => ["yours", shelf] as const),
  ])
);

/** What the hub of `dataset` keeps when the fake hub starts. */
export const shelfOf = (dataset: Dataset) => SHELVES.get(dataset) ?? NOTHING;
