import type { DotFile } from "../../../packages/machine/src/dotfiles";

/** What draws the prompt of a set: Starship from a file, or something else that only its own code draws. */
export type Prompt =
  | {
      /** Whether the file comes with devbox, since the set has none of its own. */
      readonly isDevbox: boolean;
      readonly kind: "starship";
      readonly path: string;
      /** What the file says, or null where the set's shell names one the set does not hold. */
      readonly text: string | null;
    }
  | { readonly by: string; readonly kind: "other" };

type Files = readonly DotFile[];

const SHELL_FILES = [".zshenv", ".zprofile", ".zshrc", ".zlogin"] as const;

/** Where Starship keeps its settings, the place it looks at first in front. */
export const STARSHIP_FILES = [
  ".config/starship/config.toml",
  ".config/starship.toml",
] as const;

const DRAWS: readonly { readonly by: string; readonly looks: RegExp }[] = [
  { by: "Starship", looks: /\bstarship\s+init\b/u },
  { by: "Powerlevel10k", looks: /powerlevel10k|\bp10k\b/iu },
  { by: "Oh My Posh", looks: /\boh-my-posh\b/iu },
  { by: "Oh My Zsh", looks: /\boh-my-zsh\b/iu },
  {
    by: "A line of its own",
    looks: /^\s*(?:export\s+)?(?:PROMPT|PS1)=/u,
  },
];

const CONFIG =
  /^\s*(?:export\s+)?STARSHIP_CONFIG=["']?(?:~|\$HOME|\$\{HOME\})\/(?<path>[^\s"'$;]+)/u;

const COMMENT = /^\s*#/u;

const textAt = (files: Files, path: string) =>
  files.find((file) => file.path === path)?.text;

const starshipOf = (files: Files, devbox: Files, lines: readonly string[]) => {
  const named = lines
    .map((line) => CONFIG.exec(line)?.groups?.path)
    .findLast((path) => path !== undefined);

  const places = named === undefined ? STARSHIP_FILES : [named];
  const path = places.find((each) => textAt(files, each) !== undefined);

  if (path !== undefined) {
    return {
      path,
      isDevbox: false,
      kind: "starship",
      text: textAt(files, path) ?? null,
    } satisfies Prompt;
  }

  const [, usual] = STARSHIP_FILES;

  return {
    isDevbox: named === undefined,
    kind: "starship",
    path: named ?? usual,
    text: named === undefined ? (textAt(devbox, usual) ?? null) : null,
  } satisfies Prompt;
};

/**
 * What draws the prompt, by the last line of the set's shell files that starts something that does. A
 * machine keeps devbox's file where a set has none, so `devbox` stands in for each of those.
 */
export const promptOf = (files: Files, devbox: Files) => {
  const lines = SHELL_FILES.flatMap((path) =>
    (textAt(files, path) ?? textAt(devbox, path) ?? "")
      .split("\n")
      .filter((line) => !COMMENT.test(line))
  );

  const by = lines
    .map((line) => DRAWS.find(({ looks }) => looks.test(line))?.by)
    .findLast((each) => each !== undefined);

  return by === "Starship"
    ? starshipOf(files, devbox, lines)
    : ({ by: by ?? "zsh", kind: "other" } satisfies Prompt);
};
