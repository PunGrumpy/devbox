import { valueIn } from "@/lib/toml";
import type { Toml, TomlValue } from "@/lib/toml";

/** The moment a prompt is drawn at, in the made-up folder of the picture. */
export interface Session {
  readonly ahead: number;
  readonly branch: string;
  /** What the last command ended with. */
  readonly code: number;
  readonly host: string;
  readonly modified: number;
  /** The folder, from `~` on. Its last part is the root of the repo. */
  readonly path: string;
  /** How long the last command took, in seconds. */
  readonly took: number;
  readonly untracked: number;
}

/** What the file says of one part of the prompt, or what Starship takes where it says nothing. */
export interface Reads {
  readonly count: (key: string, or: number) => number;
  readonly flag: (key: string, or: boolean) => boolean;
  readonly text: (key: string, or: string) => string;
}

const orElse = <Value extends TomlValue>(
  value: TomlValue | undefined,
  or: Value,
  read: (value: TomlValue) => Value | null
) => (value === undefined ? or : (read(value) ?? or));

export const readsOf = (toml: Toml, part: string) =>
  ({
    count: (key, or) =>
      orElse(valueIn(toml, part, key), or, (value) =>
        Number.isInteger(value) ? Number(value) : null
      ),
    flag: (key, or) =>
      orElse(valueIn(toml, part, key), or, (value) => value === true),
    text: (key, or) => orElse(valueIn(toml, part, key), or, String),
  }) satisfies Reads;

/**
 * What a name in a format stands for: text as it is, or another format to draw. One with `isLoose` is
 * not enough by itself to show the group it is in.
 */
export type Said =
  | string
  | { readonly format: string; readonly isLoose?: true };

interface Module {
  readonly format: string;
  /** Set for one that Starship leaves out until the file says `disabled = false`. */
  readonly isOff?: true;
  /** What each name stands for now, or null where the part has nothing to say. */
  readonly names: (
    reads: Reads,
    session: Session
  ) => Readonly<Record<string, Said>> | null;
  readonly styles: Readonly<Record<string, string>>;
  /** The key that wins over `style` after such a command, where the file has it. */
  readonly wins?: (code: number) => string;
}

const lastOf = (path: string, most: number) => {
  const parts = path.split("/");

  return most <= 0 || parts.length <= most
    ? path
    : parts.slice(-most).join("/");
};

const folderOf = ({ count, flag, text }: Reads, { branch, path }: Session) => {
  const home = path.replace(/^~/u, () => text("home_symbol", "~"));

  const whole =
    branch !== "" && flag("truncate_to_repo", true) ? lastOf(home, 1) : home;

  const says = lastOf(whole, count("truncation_length", 3));

  return says === home ? says : `${text("truncation_symbol", "")}${says}`;
};

const cut = (word: string, most: number, end: string) =>
  most <= 0 || word.length <= most ? word : `${word.slice(0, most)}${end}`;

const statusOf = ({ text }: Reads, session: Session) => {
  const counted = (key: string, or: string, count: number) =>
    count === 0
      ? ""
      : text(key, or).replaceAll(/\$(?:count\b|\{count\})/gu, String(count));

  return {
    ahead_behind: {
      format:
        counted("ahead", "⇡", session.ahead) ||
        text("up_to_date", "").replaceAll(/\$(?:count\b|\{count\})/gu, ""),
    },
    all_status: { format: "$modified$untracked", isLoose: true },
    modified: { format: counted("modified", "!", session.modified) },
    untracked: { format: counted("untracked", "?", session.untracked) },
  } satisfies Readonly<Record<string, Said>>;
};

const MS = 1000;

const CLOCK: ReadonlyMap<string, string> = new Map([
  ["%", "%"],
  ["H", "14"],
  ["I", "02"],
  ["M", "02"],
  ["P", "pm"],
  ["R", "14:02"],
  ["S", "31"],
  ["T", "14:02:31"],
  ["X", "14:02:31"],
  ["p", "PM"],
  ["r", "02:02:31 PM"],
]);

const clockOf = ({ flag, text }: Reads) =>
  text("time_format", flag("use_12hr", false) ? "%r" : "%T").replaceAll(
    /%[-_0]?(?<what>.)/gu,
    (_, what: string) => CLOCK.get(what) ?? ""
  );

const NOTHING = () => null;

const QUIET = { format: "", names: NOTHING, styles: {} } satisfies Module;

const styled = (style: string) => ({ style });

/**
 * The parts of a prompt the page draws, as Starship words them where a file says nothing. A part with
 * nothing to say in the folder of the picture, such as the state of a rebase, is here too, so the
 * page does not call it unknown.
 */
export const MODULES: ReadonlyMap<string, Module> = new Map<string, Module>([
  [
    "username",
    {
      format: "[$user]($style) in ",
      names: () => ({ user: "dev" }),
      styles: { style: "yellow bold" },
    },
  ],
  [
    "hostname",
    {
      format: "[$ssh_symbol$hostname]($style) in ",
      names: ({ text }, { host }) => ({
        hostname: host,
        ssh_symbol: text("ssh_symbol", "🌐 "),
      }),
      styles: styled("green dimmed bold"),
    },
  ],
  [
    "directory",
    {
      format: "[$path]($style)[$read_only]($read_only_style) ",
      names: (reads, session) => ({ path: folderOf(reads, session) }),
      styles: { read_only_style: "red", style: "cyan bold" },
    },
  ],
  [
    "git_branch",
    {
      format: "on [$symbol$branch(:$remote_branch)]($style) ",
      names: ({ count, text }, { branch }) =>
        branch === ""
          ? null
          : {
              branch: cut(
                branch,
                count("truncation_length", 0),
                text("truncation_symbol", "…")
              ),
              symbol: { format: text("symbol", "\uE0A0 "), isLoose: true },
            },
      styles: styled("bold purple"),
    },
  ],
  ["git_commit", QUIET],
  ["git_state", QUIET],
  [
    "git_metrics",
    {
      format: "([+$added]($added_style) )([-$deleted]($deleted_style) )",
      isOff: true,
      names: (_, { modified }) =>
        modified === 0 ? null : { added: "12", deleted: "3" },
      styles: { added_style: "bold green", deleted_style: "bold red" },
    },
  ],
  [
    "git_status",
    {
      format: String.raw`([\[$all_status$ahead_behind\]]($style) )`,
      names: (reads, session) =>
        session.branch === "" ? null : statusOf(reads, session),
      styles: styled("red bold"),
    },
  ],
  [
    "cmd_duration",
    {
      format: "took [$duration]($style) ",
      names: ({ count, flag }, { took }) =>
        took === 0 || took * MS < count("min_time", 2000)
          ? null
          : {
              duration: flag("show_milliseconds", false)
                ? `${took}s0ms`
                : `${took}s`,
            },
      styles: styled("yellow bold"),
    },
  ],
  ["line_break", { format: "\n", names: () => ({}), styles: {} }],
  ["jobs", QUIET],
  ["battery", QUIET],
  [
    "time",
    {
      format: "at [$time]($style) ",
      isOff: true,
      names: (reads) => ({ time: clockOf(reads) }),
      styles: styled("bold yellow"),
    },
  ],
  [
    "status",
    {
      format: "[$symbol$status]($style) ",
      isOff: true,
      names: ({ text }, { code }) => {
        const symbol =
          code === 0 ? text("success_symbol", "") : text("symbol", "❌");

        return code === 0 && symbol === ""
          ? null
          : {
              common_meaning: code === 0 ? "" : "ERROR",
              int: String(code),
              status: String(code),
              symbol: { format: symbol },
            };
      },
      styles: styled("bold red"),
      wins: (code) => (code === 0 ? "success_style" : "failure_style"),
    },
  ],
  [
    "shell",
    {
      format: "[$indicator]($style) ",
      isOff: true,
      names: ({ text }) => ({
        indicator: { format: text("zsh_indicator", "zsh") },
      }),
      styles: styled("white bold"),
    },
  ],
  [
    "character",
    {
      format: "$symbol ",
      names: ({ text }, { code }) => ({
        symbol: {
          format:
            code === 0
              ? text("success_symbol", "[❯](bold green)")
              : text("error_symbol", "[❯](bold red)"),
        },
      }),
      styles: {},
    },
  ],
]);
