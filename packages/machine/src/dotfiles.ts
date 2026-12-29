// WARNING: the hub's page bundles this file, and the packages of the CLI are not installed there, so it imports nothing. What it refuses, the page, the hub and the machine refuse alike.

const KB = 1024;
const MB = 1024 * KB;

/** The most of one file, in bytes of UTF-8. */
export const MAX_FILE_BYTES = 256 * KB;

/** The most of all files of a set, in bytes of UTF-8. */
export const MAX_SET_BYTES = MB;

export const MAX_FILES = 200;

export const MAX_SKILLS = 100;

/** How many versions of a set the hub keeps, beside those a machine has. */
export const MAX_VERSIONS = 50;

export const MAX_SETS = 20;

/** The most of the files of all sets on a hub, in bytes of UTF-8. */
export const MAX_HUB_BYTES = 64 * MB;

/**
 * The most bytes of one save. JSON writes a line end, a quote and a backslash as two bytes, so a set
 * of nothing else is twice its size there.
 */
export const MAX_SAVE_BYTES = 2 * MAX_SET_BYTES + 256 * KB;

const MAX_NAME = 60;
const MAX_WHAT = 200;
const MAX_PATH_BYTES = 512;
const MAX_PART_BYTES = 255;
const MAX_AGENTS = 50;

/** A file of a set: where it goes under home, whether it is one to run, and what it says. */
export interface DotFile {
  readonly path: string;
  readonly runs: boolean;
  readonly text: string;
}

/** The agents, skills and tools a set adds to a machine. */
export interface DotLists {
  readonly agents: readonly string[];
  readonly skills: readonly string[];
  readonly tools: readonly string[];
}

export interface DotSet extends DotLists {
  readonly files: readonly DotFile[];
}

/** A file as a version names it, by the SHA-256 of what it says. */
export interface FileRow {
  readonly path: string;
  readonly runs: boolean;
  readonly sha256: string;
  readonly bytes: number;
}

/** What a version holds, without what its files say. */
export interface Manifest extends DotLists {
  readonly files: readonly FileRow[];
}

/** Why a set is refused, and the file and line that is about. It never holds what the line says. */
export interface Trouble {
  readonly path: string | null;
  readonly line: number | null;
  readonly why: string;
}

/**
 * The files that programs add lines to. A machine keeps its own, whose first lines read the set's, so
 * what a program or a person adds below stays there and wins.
 */
export const LOADED: readonly string[] = [
  ".zshenv",
  ".zprofile",
  ".zshrc",
  ".zlogin",
  ".bashrc",
  ".bash_profile",
  ".profile",
  ".gitconfig",
  ".config/git/config",
];

/** The rules for every agent on a machine, which devbox keeps outside home and links to. */
export const RULES_FILE = "AGENTS.md";

const SIGN_IN = "it holds a sign-in. Rules for agents go in AGENTS.md";
const STARTS = "it starts programs by itself";
const SETS = "it sets what every program starts with";
const DEVBOX = "it is devbox's";

const REFUSED: readonly (readonly [name: string, why: string])[] = [
  [".ssh", "SSH keys stay on each machine"],
  [".claude", SIGN_IN],
  [".claude.json", SIGN_IN],
  [".codex", SIGN_IN],
  [".config/gh", SIGN_IN],
  [".netrc", SIGN_IN],
  [".npmrc", SIGN_IN],
  [".aws", SIGN_IN],
  [".docker/config.json", SIGN_IN],
  [".kube", SIGN_IN],
  [".gnupg", SIGN_IN],
  [".git-credentials", SIGN_IN],
  [".config/git/credentials", SIGN_IN],
  [".agent-accounts", SIGN_IN],
  [".gemini", SIGN_IN],
  [".local/share/opencode", SIGN_IN],
  [".config/gcloud", SIGN_IN],
  [".azure", SIGN_IN],
  [".pypirc", SIGN_IN],
  [".pgpass", SIGN_IN],
  [".vault-token", SIGN_IN],
  [".cargo/credentials", SIGN_IN],
  [".cargo/credentials.toml", SIGN_IN],
  [".terraform.d", SIGN_IN],
  [".config/op", SIGN_IN],
  [".config/rclone", SIGN_IN],
  [".config/systemd", STARTS],
  [".local/share/systemd", STARTS],
  [".config/autostart", STARTS],
  ["Library/LaunchAgents", STARTS],
  [".config/environment.d", SETS],
  [".pam_environment", SETS],
  [".t3", "it is T3 Code's"],
  [".config/devbox", DEVBOX],
  [".local/state/devbox", DEVBOX],
  [".local/bin/devbox", DEVBOX],
];

// WARNING: a Mac's disk takes `.ſsh` and `.SSH` for `.ssh`, so a path is compared by this and never as it is written.
const folded = (text: string) =>
  text.normalize("NFKC").toLowerCase().toUpperCase();

const REFUSED_FOLDED = REFUSED.map(
  ([name, why]) => [folded(name), why] as const
);

const DEVBOX_PREFIX = folded(".devbox");

const KNOWN_FOLDED: ReadonlyMap<string, string> = new Map(
  [...LOADED, RULES_FILE].map((name) => [folded(name), name])
);

const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Cn}\p{Zl}\p{Zp}]/u;

const bytesOf = (text: string) => new TextEncoder().encode(text);

const sizeOf = (text: string) => bytesOf(text).byteLength;

const isAtOrUnder = (path: string, name: string) =>
  path === name || path.startsWith(`${name}/`);

/** Why no set may hold a file at `path`, or null where one may. */
export const pathTrouble = (path: string) => {
  if (HIDDEN.test(path)) {
    return "its name holds a character that does not show";
  }

  const parts = path.split("/");

  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    return "it is not a path under home";
  }

  if (
    sizeOf(path) > MAX_PATH_BYTES ||
    parts.some((part) => sizeOf(part) > MAX_PART_BYTES)
  ) {
    return "its name is too long";
  }

  const at = folded(path);
  const known = KNOWN_FOLDED.get(at);

  if (known !== undefined && known !== path) {
    return `write it as ${known}`;
  }

  if (at.startsWith(DEVBOX_PREFIX)) {
    return DEVBOX;
  }

  return REFUSED_FOLDED.find(([name]) => isAtOrUnder(at, name))?.[1] ?? null;
};

/** `text` with each character that does not show written as its number, so a terminal or a page draws what is there. */
export const visible = (text: string) =>
  text.replaceAll(
    /[^\P{Cc}\t]|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`
  );

/** Why no set may hold a file that says `text`, or null where one may. */
export const textTrouble = (text: string) => {
  if (sizeOf(text) > MAX_FILE_BYTES) {
    return "it is over 256 KB";
  }

  return text.includes("\0") || !text.isWellFormed() ? "it is not text" : null;
};

/** Something in a file that looks like a secret. It says which line and what kind, never the text. */
export interface Secret {
  readonly line: number;
  readonly kind: string;
  /** Whether it has the shape of a key, which stops a save. Otherwise a person says whether it is one. */
  readonly sure: boolean;
}

/** Where a secret belongs, in place of a set. */
export const SECRET_BELONGS =
  "Keep it on that machine, in a line of your own in ~/.zshrc, or have a command there ask your password manager";

// WARNING: the hub reads up to 1 MB of these for whoever may save, so each takes time linear in the line. dotfiles-rules.test.ts holds them to it.
const KEYS: readonly (readonly [kind: string, looks: RegExp])[] = [
  ["a private key", /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY/u],
  [
    "a GitHub token",
    /(?<![A-Za-z0-9])(?:gh[oprsu]_[A-Za-z0-9]{16}|github_pat_\w{16})/u,
  ],
  [
    "a GitLab token",
    /(?<![A-Za-z0-9])gl(?:agent|cbt|dt|ft|imt|oas|pat|ptt|rt|rtr|soat|wt)-[\w.-]{16}/u,
  ],
  [
    "an AWS access key",
    /(?<![A-Za-z0-9])A(?:KIA|SIA)[A-Z0-9]{16}(?![A-Za-z0-9])/u,
  ],
  [
    "a Slack token",
    /(?<![A-Za-z0-9])(?:xox[a-z]|xapp)-[\w-]{10}|hooks\.slack\.com\/(?:services|workflows)\/\w/u,
  ],
  [
    "an OpenAI or Anthropic key",
    /(?<![A-Za-z0-9])sk-(?=[\w-]{0,64}\d)[\w-]{16}/u,
  ],
  ["a Stripe key", /(?<![A-Za-z0-9])[rs]k_(?:live|test)_[A-Za-z0-9]{16}/u],
  ["a Google key", /(?<![A-Za-z0-9])AIza[\w-]{35}/u],
  ["an npm token", /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{16}/u],
  ["a Cloudflare token", /(?<![A-Za-z0-9])cf(?:ast|at|k|ut)_[A-Za-z0-9]{16}/u],
  ["a Tailscale key", /(?<![A-Za-z0-9])tskey-[\w-]{10}/u],
  ["a signed token", /(?<![A-Za-z0-9])eyJ[\w-]{16,512}\.[\w-]{16}/u],
  [
    "a password in an address",
    /:\/\/[^\s:/?#@"'<>]{0,256}:(?![$%{<*])[^\s:/?#@"'<>]{1,512}@/u,
  ],
];

const NAMES =
  /pass(?:word|wd|phrase)|(?:api|access|auth|private|secret)[ _-]?key(?:_base)?|secret|token|_(?:auth|pwd)/giu;

const NAME_ENDS = /^\d{0,3}(?![\w-])["'\]]{0,2}/u;

const SAYS = /^(?<says>\s{0,8}(?::?=(?![=>])|=>|:(?![-=?+]))|\s)\s{0,8}/u;

const IS_FLAG = /(?:^|\s)--?[\w-]*$/u;

const IS_SET =
  /(?:^|[\s;])(?:set(?:\s{1,4}-{1,2}[\w-]{1,16}){1,4}|setenv)\s{1,4}\w*$/u;

const LOOK_BACK = 80;

const BEARER = /\bbearer\s{1,8}(?=[\w.~+/-]{0,64}\d)[\w.~+/-]{16}/iu;

const NO_SECRET = [
  /^$/u,
  /^[$`~/<%{(*]/u,
  /^\.{1,2}\//u,
  /^(?:true|false|yes|no|on|off|null|none|nil|undefined|auto|default)$/iu,
  /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/u,
  /^(?:process\.)?env[.:[(]/iu,
  /^ssh-[a-z0-9]+\s/u,
] as const;

const EXPANDS = /\$[A-Za-z_{(]/u;

const QUOTES = new Set(['"', "'"]);

const valueAt = (rest: string) => {
  const [first = ""] = rest;

  if (!QUOTES.has(first)) {
    return { value: rest.split(/[\s,;#]/u, 1)[0] ?? "", isRaw: false };
  }

  const end = rest.indexOf(first, 1);

  return {
    value: rest.slice(1, end === -1 ? undefined : end),
    isRaw: first === "'",
  };
};

const isPlainValue = (rest: string) => {
  const { isRaw, value } = valueAt(rest);

  return (
    !NO_SECRET.some((looks) => looks.test(value)) &&
    (isRaw || !EXPANDS.test(value))
  );
};

const LOOK_AHEAD = 1024;

const isGivenAValue = (before: string, rest: string) => {
  const ends = NAME_ENDS.exec(rest);
  const after = rest.slice(ends?.[0].length);
  const says = SAYS.exec(after);

  if (ends === null || says === null) {
    return false;
  }

  const isNamed =
    says.groups?.says?.trim() !== "" ||
    IS_FLAG.test(before) ||
    IS_SET.test(before);

  return isNamed && isPlainValue(after.slice(says[0].length));
};

const namesASecret = (line: string) => {
  for (const { 0: name, index } of line.matchAll(NAMES)) {
    const before = line.slice(Math.max(0, index - LOOK_BACK), index);

    const at = index + name.length;

    if (isGivenAValue(before, line.slice(at, at + LOOK_AHEAD))) {
      return name.toLowerCase().replace(/^_/u, "");
    }
  }

  return null;
};

const secretOn = (text: string, line: number) => {
  const key = KEYS.find(([, looks]) => looks.test(text));

  if (key !== undefined) {
    return { line, kind: key[0], sure: true } satisfies Secret;
  }

  const name = namesASecret(text);

  if (name !== null) {
    return {
      line,
      kind: `a plain value beside the word ${name}`,
      sure: false,
    } satisfies Secret;
  }

  return BEARER.test(text)
    ? ({ line, kind: "a bearer token", sure: false } satisfies Secret)
    : null;
};

/**
 * The lines of `text` that look like a secret. No check finds every one: a long random word with no
 * name beside it passes. A line that is in `before` already was asked about then.
 */
export const secretsIn = (text: string, before = "") => {
  const asked = new Set(before.split("\n"));

  return text.split("\n").flatMap((line, i) => {
    const secret = secretOn(line, i + 1);

    return secret === null || (!secret.sure && asked.has(line)) ? [] : [secret];
  }) satisfies readonly Secret[];
};

const ID = /^[a-z][a-z0-9-]{0,39}$/u;

const SKILL = /^[A-Za-z0-9][\w./@-]{0,199}$/u;

const about = (
  why: string,
  path: string | null = null,
  line: number | null = null
) => ({ path, line, why }) satisfies Trouble;

const LISTS = [
  { key: "agents", one: "an agent", word: ID, most: MAX_AGENTS },
  { key: "skills", one: "a skill", word: SKILL, most: MAX_SKILLS },
  { key: "tools", one: "a tool", word: ID, most: MAX_AGENTS },
] as const;

const listTroubles = (lists: DotLists) =>
  LISTS.flatMap(({ key, most, one, word }) => {
    const words = lists[key];

    return [
      ...(words.length > most ? [about(`it has over ${most} ${key}`)] : []),
      ...(words.every((each) => word.test(each))
        ? []
        : [about(`one of its ${key} is not the name of ${one}`)]),
      ...(new Set(words).size === words.length
        ? []
        : [about(`it names ${one} twice`)]),
    ];
  });

const twice = (files: readonly { readonly path: string }[]) => {
  const all = files.map(({ path }) => folded(path)).toSorted();
  const taken = new Set(all);
  const seen = new Set<string>();

  return files.flatMap(({ path }) => {
    const at = folded(path);
    const parts = at.split("/");

    const isInAFile = parts.some(
      (_, i) => i > 0 && taken.has(parts.slice(0, i).join("/"))
    );

    const isThere = seen.has(at);
    seen.add(at);

    if (isInAFile) {
      return [about("a folder on its way is a file of the set", path)];
    }

    return isThere
      ? [about("it is in the set twice, and a Mac does not tell case", path)]
      : [];
  });
};

/** Why the hub and the machine refuse a version, whatever its files say. */
export const manifestTroubles = (
  manifest: DotLists & {
    readonly files: readonly {
      readonly path: string;
      readonly bytes: number;
    }[];
  }
) => {
  const { files } = manifest;
  const total = files.reduce((sum, { bytes }) => sum + bytes, 0);

  return [
    ...files.flatMap(({ bytes, path }) => {
      const why =
        pathTrouble(path) ??
        (bytes > MAX_FILE_BYTES ? "it is over 256 KB" : null);

      return why === null ? [] : [about(why, path)];
    }),
    ...twice(files),
    ...(files.length > MAX_FILES
      ? [about(`it has over ${MAX_FILES} files`)]
      : []),
    ...(total > MAX_SET_BYTES ? [about("its files are over 1 MB")] : []),
    ...listTroubles(manifest),
  ] satisfies readonly Trouble[];
};

/** Why the hub and the machine refuse what a file says. */
export const fileTroubles = ({ path, text }: Omit<DotFile, "runs">) => {
  const why = textTrouble(text);

  if (why !== null) {
    return [about(why, path)];
  }

  return secretsIn(text).flatMap(({ kind, line, sure }) =>
    sure ? [about(`it looks like ${kind}`, path, line)] : []
  );
};

/** Everything that stops a set, on the page, in the hub and on the machine. */
export const setTroubles = (set: DotSet) =>
  [
    ...manifestTroubles({
      ...set,
      files: set.files.map(({ path, text }) => ({ path, bytes: sizeOf(text) })),
    }),
    ...set.files.flatMap(fileTroubles),
  ] satisfies readonly Trouble[];

/** A trouble in words: the file, the line and the reason. */
export const troubleText = ({ line, path, why }: Trouble) => {
  if (path === null) {
    return why;
  }

  return line === null
    ? `${visible(path)}: ${why}`
    : `${visible(path)} line ${line}: ${why}`;
};

const lengthOf = (text: string) => text.match(/./gsu)?.length ?? 0;

/** Why a set may not have the name `name`, or null where it may. */
export const nameTrouble = (name: string) => {
  const length = lengthOf(name);

  if (length === 0 || length > MAX_NAME || name.trim() !== name) {
    return `a set has a name of 1 to ${MAX_NAME} characters, with no space around it`;
  }

  return HIDDEN.test(name)
    ? "the name holds a character that does not show"
    : null;
};

/** Whether two sets have one name, which no hub holds twice. */
export const isSameName = (a: string, b: string) => folded(a) === folded(b);

/** Why a version may not say `what` changed in it, or null where it may. */
export const whatTrouble = (what: string) =>
  lengthOf(what) > MAX_WHAT || HIDDEN.test(what)
    ? `what changed is one line of up to ${MAX_WHAT} characters`
    : null;

const HEX = 16;

/** The SHA-256 of `text` in hexadecimal. A page has it over https and on its own machine alone. */
export const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytesOf(text)))]
    .map((byte) => byte.toString(HEX).padStart(2, "0"))
    .join("");

/** `file` as a version names it. */
export const rowOf = async ({ path, runs, text }: DotFile) =>
  ({
    path,
    runs,
    sha256: await sha256(text),
    bytes: sizeOf(text),
  }) satisfies FileRow;

const byBytes = (a: string, b: string) => {
  const [left, right] = [bytesOf(a), bytesOf(b)];
  const at = left.findIndex((byte, i) => byte !== right[i]);

  return at === -1
    ? left.length - right.length
    : (left[at] ?? 0) - (right[at] ?? -1);
};

/**
 * What a version holds, one line for each thing, sorted by its bytes. Its SHA-256 is the version's
 * hash. It covers the skills a set names and not what their repos hold on the day they are added.
 */
export const manifestText = ({ agents, files, skills, tools }: Manifest) =>
  [
    ...agents.map((id) => `agent ${id}`),
    ...files.map(
      (file) =>
        `file ${file.runs ? "0700" : "0600"} ${file.sha256} ${file.bytes} ${file.path}`
    ),
    ...skills.map((ref) => `skill ${ref}`),
    ...tools.map((id) => `tool ${id}`),
  ]
    .toSorted(byBytes)
    .map((line) => `${line}\n`)
    .join("");

const FILE_LINE =
  /^file (?<mode>0[67]00) (?<sha256>[0-9a-f]{64}) (?<bytes>\d{1,9}) (?<path>.+)$/u;

const LIST_LINE = /^(?<kind>agent|skill|tool) (?<word>\S+)$/u;

const fileOnLine = (line: string) => {
  const groups = FILE_LINE.exec(line)?.groups;

  return groups === undefined
    ? []
    : [
        {
          path: groups.path ?? "",
          runs: groups.mode === "0700",
          sha256: groups.sha256 ?? "",
          bytes: Number(groups.bytes),
        } satisfies FileRow,
      ];
};

/** What `manifestText` wrote, or null when the text is not one. */
export const readManifest = (text: string) => {
  const lines = text.split("\n").slice(0, -1);
  const words = lines.map((line) => LIST_LINE.exec(line)?.groups);

  const named = (kind: string) =>
    words.flatMap((word) =>
      word?.kind === kind && word.word !== undefined ? [word.word] : []
    );

  const manifest = {
    agents: named("agent"),
    files: lines.flatMap(fileOnLine),
    skills: named("skill"),
    tools: named("tool"),
  } satisfies Manifest;

  return manifestText(manifest) === text ? manifest : null;
};

/** The manifest of `set`. */
export const manifestOf = async ({ files, ...lists }: DotSet) =>
  ({
    ...lists,
    files: await Promise.all(files.map(rowOf)),
  }) satisfies Manifest;

/** The hash that names a version: the SHA-256 of its manifest. */
export const hashOf = async (manifest: Manifest) =>
  await sha256(manifestText(manifest));
