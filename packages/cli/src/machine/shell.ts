import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  heldByDotfiles,
  SOURCED_BY_DEVBOX,
} from "@devbox/machine/dotfiles-here.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Data, Effect, FileSystem, Option } from "effect";

import { instructionsLink, textThere } from "./instructions.ts";

const ZSH = "/usr/bin/zsh";
export const SHELL_DIR = fileURLToPath(new URL("../../shell", import.meta.url));

const FILES = [
  { source: "zshenv", target: ".zshenv", how: "source" },
  { source: "zprofile", target: ".zprofile", how: "source" },
  { source: "zshrc", target: ".zshrc", how: "source" },
  {
    source: "starship.toml",
    target: path.join(".config", "starship.toml"),
    how: "link",
  },
] as const;

type ShellFile = (typeof FILES)[number];

/** Devbox's own file for `target` in home, or null where it has none. */
export const shellSource = (target: string) => {
  const file = FILES.find((each) => each.target === target);

  return file === undefined ? null : path.join(SHELL_DIR, file.source);
};

type Sourcing = Data.TaggedEnum<{
  Write: { readonly text: string };
  Keep: {};
  NotOurs: {};
}>;

const Sourcing = Data.taggedEnum<Sourcing>();

const sourceLine = (sourcePath: string) => `source "${sourcePath}"`;

const sourcingText = (
  now: {
    readonly target: Option.Option<string>;
    readonly text: Option.Option<string>;
  },
  source: { readonly path: string; readonly text: string }
) => {
  const fresh = `${SOURCED_BY_DEVBOX}\n${sourceLine(source.path)}\n`;

  if (Option.isSome(now.target)) {
    return now.target.value === source.path || Option.isNone(now.text)
      ? Sourcing.Write({ text: fresh })
      : Sourcing.NotOurs();
  }

  if (Option.isNone(now.text) || now.text.value === source.text) {
    return Sourcing.Write({ text: fresh });
  }

  const [first, second, ...rest] = now.text.value.split("\n");

  if (first !== SOURCED_BY_DEVBOX) {
    return Sourcing.NotOurs();
  }

  return second === sourceLine(source.path)
    ? Sourcing.Keep()
    : Sourcing.Write({
        text: [first, sourceLine(source.path), ...rest].join("\n"),
      });
};

const placeFile = (home: string, file: ShellFile) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const homePath = path.join(home, file.target);
    const sourcePath = path.join(SHELL_DIR, file.source);
    const text = yield* fs.readFileString(sourcePath).pipe(Effect.option);

    if (Option.isNone(text)) {
      yield* out.warn(`shell: no ${sourcePath}`);

      return true;
    }

    const now = {
      target: yield* fs.readLink(homePath).pipe(Effect.option),
      text: yield* textThere(homePath),
    };

    const source = { path: sourcePath, text: text.value };

    if (file.how === "source") {
      const next = sourcingText(now, source);

      if (next._tag === "NotOurs") {
        yield* out.warn(`shell: left ${homePath} alone, it is not ours`);
      }

      if (next._tag !== "Write") {
        return true;
      }

      const unlinked = Option.isSome(now.target)
        ? fs.remove(homePath, { force: true })
        : Effect.void;

      const written = yield* unlinked.pipe(
        Effect.andThen(writeWhole(homePath, next.text)),
        Effect.as(true),
        Effect.orElseSucceed(() => false)
      );

      yield* written
        ? out.log(`shell: ${homePath} sources ${sourcePath}`)
        : out.warn(`shell: cannot write ${homePath}`);

      return written;
    }

    const link = instructionsLink(now, source);

    if (link._tag === "NotOurs") {
      yield* out.warn(`shell: left ${homePath} alone, it is not ours`);
    }

    if (link._tag !== "Link") {
      return true;
    }

    const linked = yield* fs
      .makeDirectory(path.dirname(homePath), { recursive: true })
      .pipe(
        Effect.andThen(fs.remove(homePath, { force: true })),
        Effect.andThen(fs.symlink(sourcePath, homePath)),
        Effect.as(true),
        Effect.orElseSucceed(() => false)
      );

    yield* linked
      ? out.log(`shell: linked ${homePath}`)
      : out.warn(`shell: cannot link ${homePath}`);

    return linked;
  });

const linkFiles = (home: string, isHeld: (target: string) => boolean) =>
  Effect.map(
    Effect.forEach(
      FILES.filter(({ target }) => !isHeld(target)),
      (file) => placeFile(home, file)
    ),
    (placed) => !placed.includes(false)
  );

const installZsh = Effect.gen(function* () {
  const host = yield* Host;
  const out = yield* Output;

  if (yield* host.which("zsh")) {
    return true;
  }

  const apt = [
    "apt-get",
    "install",
    "-y",
    "-qq",
    "--no-install-recommends",
    "zsh",
  ];

  const updated = yield* host.run(["sudo", "-n", "apt-get", "update", "-qq"], {
    inherit: true,
  });

  const installed =
    updated.code === 0 &&
    (yield* host.run(
      ["sudo", "-n", "env", "DEBIAN_FRONTEND=noninteractive", ...apt],
      {
        inherit: true,
      }
    )).code === 0;

  if (!installed) {
    yield* out.warn(
      "shell: no zsh, an admin can run: sudo apt-get install -y zsh"
    );
  }

  return installed;
});

const loginShell = Effect.gen(function* () {
  const host = yield* Host;
  const out = yield* Output;
  const entry = yield* host.run(["getent", "passwd", host.user]);

  if (entry.code !== 0) {
    return yield* out.warn(`shell: no passwd entry for ${host.user}`);
  }

  if (entry.stdout.trim().split(":").at(-1) === ZSH) {
    return yield* out.log("shell: zsh ready");
  }

  const changed = yield* host.run(["sudo", "-n", "chsh", "-s", ZSH, host.user]);
  yield* changed.code === 0
    ? out.log("shell: login shell is now zsh")
    : out.warn(`shell: an admin can run: sudo chsh -s ${ZSH} ${host.user}`);
});

/**
 * The files come first, so zsh never starts without the PATH that zshenv sets. Whether each file it
 * had to write is written. A file that is in the set of dotfiles this machine has stays as that set
 * and its user left it.
 */
export const setupShell = (home: string, data: string) =>
  Effect.gen(function* () {
    const placed = yield* linkFiles(home, yield* heldByDotfiles(data));

    if (yield* installZsh) {
      yield* loginShell;
    }

    return placed;
  });
