import path from "node:path";

import {
  DOTFILES_PARTS,
  isAsPut,
  linesIn,
  loading,
  topOf,
} from "@devbox/machine/dotfiles-here.ts";
import type { State, StateFile } from "@devbox/machine/dotfiles-here.ts";
import { LOADED, RULES_FILE } from "@devbox/machine/dotfiles.ts";
import type { DotFile } from "@devbox/machine/dotfiles.ts";
import { digestOf } from "@devbox/machine/safe-folder.ts";
import type { There } from "@devbox/machine/safe-folder.ts";

import { inBefore, inVersion } from "./dotfiles-run.ts";
import type { RunMove, Was } from "./dotfiles-run.ts";
import { loads, placed, sawIn } from "./dotfiles-settle.ts";
import { isPut, lookAt, ownCopy } from "./dotfiles-writer.ts";
import type { Kit, Put } from "./dotfiles-writer.ts";
import { LINKED_TO_DATA } from "./home-links.ts";
import { instructionsPath } from "./instructions.ts";
import { shellSource } from "./shell.ts";

type Spot = Pick<StateFile, "at" | "how" | "path" | "root">;

type StepKind = "asks" | "barred" | "goes" | "same";

/**
 * What a run does with one file. `asks` is a file that is not what devbox put there, which stays unless
 * the person says otherwise: `move` is what happens then, and `taken` what happens when they do. `barred`
 * is one devbox does not touch, and why. `was` and `text` are what it says before and after.
 */
export interface Step {
  readonly spot: Spot;
  readonly kind: StepKind;
  readonly why: string;
  readonly move: RunMove | null;
  readonly taken: RunMove | null;
  readonly was: string | null;
  readonly text: string | null;
  readonly own: number;
}

const GIT = ".gitconfig";
const GIT_IN_CONFIG = ".config/git/config";

const linkedToData = (kit: Kit, at: string) =>
  LINKED_TO_DATA.some((name) => {
    if (!at.startsWith(`${name}/`)) {
      return false;
    }

    const there = lookAt(kit, { at: name, root: "home" });

    return there.kind === "link" && there.target === path.join(kit.data, name);
  });

const placeIn = (kit: Kit, at: string) =>
  ({ at, root: linkedToData(kit, at) ? "data" : "home" }) satisfies Pick<
    Spot,
    "at" | "root"
  >;

const isFileAt = (kit: Kit, at: string) =>
  lookAt(kit, placeIn(kit, at)).kind === "file";

const gitReads = (kit: Kit, paths: ReadonlySet<string>) =>
  !paths.has(GIT_IN_CONFIG) &&
  lookAt(kit, { at: GIT, root: "home" }).kind === "nothing" &&
  isFileAt(kit, GIT_IN_CONFIG)
    ? GIT_IN_CONFIG
    : GIT;

const spotOf = (kit: Kit, file: string, paths: ReadonlySet<string>) => {
  if (file === RULES_FILE) {
    return {
      path: file,
      root: "data",
      at: [...DOTFILES_PARTS.slice(0, -1), RULES_FILE].join("/"),
      how: "placed",
    } satisfies Spot;
  }

  return {
    ...placeIn(kit, file === GIT ? gitReads(kit, paths) : file),
    path: file,
    how: LOADED.includes(file) ? "loaded" : "placed",
  } satisfies Spot;
};

const textIn = (there: There) =>
  there.kind === "file" ? there.bytes.toString("utf-8") : null;

const versionText = (kit: Kit, state: State | null, file: string) => {
  const had = state?.files.find((each) => each.path === file);

  if (state === null || had?.put !== "set") {
    return null;
  }

  const bytes = ownCopy(kit, {
    from: inVersion(state.hash, file),
    sha256: had.sha256,
  });

  return bytes === null ? null : bytes.toString("utf-8");
};

const ownLines = (now: There) =>
  now.kind === "file" ? linesIn(topOf(now.bytes).own) : 0;

const stepOf = (spot: Spot, now: There, was: string | null) => {
  const moving = (put: Put) => ({ ...spot, put, saw: sawIn(now) });

  const base = {
    spot,
    was,
    move: null,
    taken: null,
    text: null,
    why: "",
    own: 0,
  } satisfies Partial<Step>;

  return {
    moving,
    barred: (why: string) => ({ ...base, why, kind: "barred" }) satisfies Step,
    step: (step: Pick<Step, "kind"> & Partial<Step>) =>
      ({ ...base, ...step }) satisfies Step,
  };
};

const CLAUDE_RULES = ".claude/CLAUDE.md";

const isDevboxsLink = (
  { data }: Pick<Kit, "data">,
  { at, target }: { readonly at: string; readonly target: string }
) =>
  target === shellSource(at) ||
  (at === CLAUDE_RULES && target === instructionsPath(data));

const linkText = (target: string) => `(a link to ${target})\n`;

const rulesSteps = (kit: Kit, goes: Step | undefined, isForClaude: boolean) => {
  const target = instructionsPath(kit.data);

  const spot = {
    root: "data",
    at: CLAUDE_RULES,
    path: CLAUDE_RULES,
    how: "placed",
  } satisfies Spot;

  const now = lookAt(kit, spot);
  const isLinked = now.kind === "link" && now.target === target;
  const says = linkText(target);

  const { barred, moving, step } = stepOf(spot, now, isLinked ? says : null);

  if (goes === undefined || goes.kind === "barred") {
    return [];
  }

  if (goes.text === null) {
    return isLinked
      ? [step({ kind: "goes", move: moving({ kind: "nothing" }) })]
      : [];
  }

  if (isLinked || !isForClaude) {
    return [];
  }

  return now.kind === "nothing"
    ? [
        step({
          kind: "goes",
          text: says,
          move: moving({ target, kind: "link" }),
        }),
      ]
    : [barred(`it is your own, so Claude Code does not read ${RULES_FILE}`)];
};

const LINKED = "it is a link, which devbox leaves to you";

const isDevboxs = (now: There, spot: Spot, shellText: string | null) => {
  const source = shellSource(spot.at);

  return now.kind === "link"
    ? now.target === source
    : shellText !== null && textIn(now) === shellText;
};

interface Comes {
  readonly file: DotFile;
  readonly hash: string;
  readonly shellText: string | null;
  readonly state: State | null;
}

const loadedStep = (kit: Kit, spot: Spot, now: There, comes: Comes) => {
  const { file, shellText, state } = comes;
  const devboxs = isDevboxs(now, spot, shellText);
  const text = textIn(now);
  const tops = now.kind === "file" && topOf(now.bytes).top.length > 0;
  const before = versionText(kit, state, spot.path);
  const was = before ?? (tops || devboxs ? shellText : null);
  const { barred, moving, step } = stepOf(spot, now, was);

  if (now.kind === "other" || (now.kind === "link" && !devboxs)) {
    return barred(now.kind === "other" ? now.why : LINKED);
  }

  const beside = moving(loads(kit.data, spot, false));
  const alone = moving(loads(kit.data, spot, true));
  const own = tops || !devboxs ? ownLines(now) : 0;

  if (isPut(kit, now, beside.put)) {
    return step({
      own,
      kind: was === file.text ? "same" : "goes",
      text: file.text,
    });
  }

  if (devboxs || text === file.text) {
    return step({ kind: "goes", move: alone, text: file.text });
  }

  const isTheirs = !tops && own > 0;

  return step({
    own,
    kind: isTheirs ? "asks" : "goes",
    move: beside,
    taken: isTheirs ? alone : null,
    text: file.text,
  });
};

const placedStep = (kit: Kit, spot: Spot, now: There, comes: Comes) => {
  const { file, hash, shellText, state } = comes;
  const devboxs = isDevboxs(now, spot, shellText);
  const had = state?.files.find((each) => each.path === spot.path);
  const { barred, moving, step } = stepOf(spot, now, textIn(now));

  if (now.kind === "other" || (now.kind === "link" && !devboxs)) {
    return barred(now.kind === "other" ? now.why : LINKED);
  }

  const sha256 = digestOf(file.text);
  const move = moving(placed(hash, { ...file, sha256 }));

  if (isPut(kit, now, move.put)) {
    return step({ kind: "same", text: file.text });
  }

  const isOurs =
    devboxs ||
    now.kind === "nothing" ||
    (had?.put === "set" && isAsPut(kit.data, had, now));

  return step(
    isOurs
      ? { move, kind: "goes", text: file.text }
      : { kind: "asks", taken: move, text: file.text }
  );
};

/** What devbox's own shell says for a file, or null where this machine has none of it. */
export type ShellText = (at: string) => string | null;

const shellTop = (at: string, shellText: ShellText) => {
  const source = shellSource(at);

  return source === null || shellText(at) === null ? "" : loading(at, source);
};

const droppedStep = (
  kit: Kit,
  { files: _, ...state }: State,
  file: StateFile,
  shellText: ShellText
) => {
  const now = lookAt(kit, file);
  const spot = { path: file.path, root: file.root, at: file.at, how: file.how };

  const { barred, moving, step } = stepOf(
    spot,
    now,
    versionText(kit, { ...state, files: [file] }, file.path)
  );

  if (now.kind === "nothing") {
    return [];
  }

  if (now.kind !== "file" || !isAsPut(kit.data, file, now)) {
    return [barred("it changed here, so it stays")];
  }

  if (file.how === "loaded") {
    const text = shellTop(file.at, shellText);

    return [
      step({
        kind: "goes",
        own: ownLines(now),
        text: text === "" ? null : shellText(file.at),
        move: moving({
          text,
          alone: false,
          kind: "top",
          orNothing: text === "",
        }),
      }),
    ];
  }

  const target = shellSource(file.at);
  const shell = shellText(file.at);

  return [
    step({
      kind: "goes",
      text: shell,
      move: moving(
        target === null || shell === null
          ? { kind: "nothing" }
          : { target, kind: "link" }
      ),
    }),
  ];
};

/** What a use of the version `hash` with `files` does, file by file, on a machine that has `state`. */
export const planUse = (
  kit: Kit,
  {
    files,
    hash,
    isForClaude,
    shellText,
    state,
  }: {
    readonly files: readonly DotFile[];
    readonly hash: string;
    readonly isForClaude: boolean;
    readonly shellText: ShellText;
    readonly state: State | null;
  }
) => {
  const paths = new Set(files.map((file) => file.path));

  const coming = files.map((file) => {
    const spot = spotOf(kit, file.path, paths);
    const now = lookAt(kit, spot);
    const comes = { file, hash, state, shellText: shellText(spot.at) };

    return spot.how === "loaded"
      ? loadedStep(kit, spot, now, comes)
      : placedStep(kit, spot, now, comes);
  });

  const taken = new Set(coming.map(({ spot }) => `${spot.root}/${spot.at}`));

  const isDropped = ({ at, path: file, put, root }: StateFile) =>
    put === "set" && !paths.has(file) && !taken.has(`${root}/${at}`);

  const dropped =
    state === null
      ? []
      : state.files
          .filter(isDropped)
          .flatMap((file) => droppedStep(kit, state, file, shellText));

  const steps: readonly Step[] = [...coming, ...dropped];
  const rules = steps.find(({ spot }) => spot.path === RULES_FILE);

  return [...steps, ...rulesSteps(kit, rules, isForClaude)];
};

type Old = Was["files"][number];

const oldTop = ({ at, was }: Old) =>
  ({
    alone: false,
    kind: "top",
    orNothing: was.kind === "nothing",
    text: was.kind === "link" ? loading(at, was.target) : "",
  }) satisfies Put;

const oldPut: (kit: Kit, n: number, file: Old) => Put | null = (
  kit,
  n,
  file
) => {
  const from = inBefore(n, file);

  if (file.was.kind !== "file") {
    return file.how === "placed" ? file.was : oldTop(file);
  }

  const copy = { from, sha256: file.was.sha256 };

  const old = lookAt(kit, {
    root: "data",
    at: [...DOTFILES_PARTS, from].join("/"),
  });

  if (old.kind !== "file" || old.sha256 !== copy.sha256) {
    return file.how === "placed" ? null : oldTop(file);
  }

  if (file.how === "placed") {
    return { ...copy, kind: "file", mode: old.mode };
  }

  return file.alone
    ? { ...copy, kind: "whole" }
    : { ...oldTop(file), text: topOf(old.bytes).top.toString("utf-8") };
};

const oldText = (kit: Kit, n: number, file: Old) => {
  if (file.was.kind !== "file") {
    return file.was.kind === "link" ? linkText(file.was.target) : null;
  }

  const { sha256 } = file.was;
  const bytes = ownCopy(kit, { sha256, from: inBefore(n, file) });

  return bytes === null ? null : bytes.toString("utf-8");
};

const LOST = "devbox no longer has the old one";

const backStep = (
  kit: Kit,
  { file, n, state }: { file: Old; n: number; state: State | null }
) => {
  const spot = { path: file.path, root: file.root, at: file.at, how: file.how };
  const now = lookAt(kit, spot);
  const { barred, moving, step } = stepOf(spot, now, textIn(now));
  const put = oldPut(kit, n, file);

  if (put === null) {
    return barred(LOST);
  }

  if (isPut(kit, now, put)) {
    return step({ kind: "same" });
  }

  if (now.kind === "other") {
    return barred(now.why);
  }

  const move = moving(put);
  const text = oldText(kit, n, file);
  const isLoaded = file.how === "loaded";

  if (
    now.kind === "link" &&
    !isDevboxsLink(kit, { at: file.at, target: now.target })
  ) {
    return barred(LINKED);
  }

  const had = state?.files.find((each) => each.path === file.path);

  const isAsLeft =
    had === undefined ? now.kind !== "file" : isAsPut(kit.data, had, now);

  return step(
    isLoaded || isAsLeft
      ? {
          move,
          text,
          kind: "goes",
          own: isLoaded ? ownLines(now) : 0,
          why: file.was.kind === "file" && text === null ? LOST : "",
        }
      : { text, kind: "asks", taken: move }
  );
};

/** What the way back from the use `was` does, file by file, on a machine that has `state`. */
export const planBack = (kit: Kit, was: Was, state: State | null) => {
  const moved = new Set(was.files.map((file) => file.path));

  const through = (was.state?.files ?? []).flatMap((file) => {
    const { at, how, path: name, put, root } = file;
    const spot = { at, how, root, path: name };

    if (moved.has(name) || put === "kept" || how === "placed") {
      return [];
    }

    const now = lookAt(kit, spot);
    const { step } = stepOf(spot, now, versionText(kit, state, name));
    const text = versionText(kit, was.state, name);

    return [
      step({
        text,
        kind: text === versionText(kit, state, name) ? "same" : "goes",
        own: ownLines(now),
      }),
    ];
  });

  return [
    ...was.files.map((file) => backStep(kit, { file, state, n: was.n })),
    ...through,
  ] satisfies readonly Step[];
};
