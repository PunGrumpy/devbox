import {
  existsSync,
  lstatSync,
  renameSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";

import { Schema } from "effect";
import { constVoid } from "effect/Function";

import { orNull } from "../../src/clean/folder.ts";
import { deleteIn, openFolder, surveyOf } from "../../src/clean/handles.ts";
import { lookIn } from "./clean.ts";
import type { CleanHome } from "./clean.ts";
import { readJson } from "./json.ts";

const SELF = import.meta.path;

const Asked = Schema.Union([
  Schema.Struct({
    does: Schema.Literal("delete"),
    base: Schema.String,
    home: Schema.String,
    t3: Schema.String,
    env: Schema.Record(Schema.String, Schema.String),
    tree: Schema.String,
  }),
  Schema.Struct({
    does: Schema.Literal("swap"),
    dir: Schema.String,
    aside: Schema.String,
    victim: Schema.String,
    name: Schema.String,
  }),
]);

const Told = Schema.Struct({
  isDeleted: Schema.Boolean,
  trouble: Schema.NullOr(Schema.String),
  why: Schema.Array(Schema.String),
});

const IN_OWN_MOUNTS = ["unshare", "--user", "--map-root-user", "--mount"];

const inOwnMounts = (script: string, ...args: readonly string[]) => [
  ...IN_OWN_MOUNTS,
  "sh",
  "-c",
  script,
  "sh",
  ...args,
];

/** Whether a test may mount a folder for a process of its own, which some machines leave to root. */
export const canMount =
  Bun.which("unshare") !== null &&
  Bun.spawnSync(inOwnMounts("mount --bind /tmp /tmp")).success;

/** Has a program sleep in `dir`, which it sees as `shown`, as a sandbox does. */
export const sleepElsewhere = async (
  { base }: CleanHome,
  dir: string,
  shown: string
) => {
  const sleeper = Bun.spawn(
    inOwnMounts(
      'mount --bind "$1" "$2" && cd "$2" && echo ready && exec sleep 60',
      dir,
      shown
    ),
    { stdout: "pipe" }
  );

  await sleeper.stdout.getReader().read();
  const pid = String(sleeper.pid);
  symlinkSync(`/proc/${pid}`, path.join(base, "proc", pid));

  return sleeper;
};

/** Looks at a worktree with `from` mounted at `inside`, then deletes it all the same. */
export const deleteWithMount = async (
  { base, env, home, t3 }: CleanHome,
  {
    from,
    inside,
    tree,
  }: { readonly from: string; readonly inside: string; readonly tree: string }
) => {
  const asked = JSON.stringify({ does: "delete", base, env, home, t3, tree });

  const ran = Bun.spawn(
    inOwnMounts(
      'mount --bind "$1" "$2" && shift 2 && exec "$@"',
      from,
      inside,
      process.execPath,
      SELF,
      asked
    ),
    { stdout: "pipe" }
  );

  return readJson(Told, await ran.stdout.text());
};

/** Has a program put a link to `victim` in the place of the folder `name` of `dir`, and the folder back, over and over. */
export const swapIn = async (
  dir: string,
  asked: {
    readonly aside: string;
    readonly victim: string;
    readonly name: string;
  }
) => {
  const swapper = Bun.spawn(
    [
      process.execPath,
      SELF,
      JSON.stringify({
        does: "swap",
        dir,
        ...asked,
      } satisfies typeof Asked.Type),
    ],
    { stdout: "pipe" }
  );

  await swapper.stdout.getReader().read();

  return swapper;
};

const runDelete = async ({
  tree,
  ...home
}: Extract<typeof Asked.Type, { does: "delete" }>) => {
  const of: CleanHome = {
    ...home,
    env: { ...home.env },
    onLine: constVoid,
    processes: [{ argv: ["/sbin/init"], pid: 1 }],
  };

  const { stays } = await lookIn(of);
  const folder = openFolder(tree);
  const parent = openFolder(path.dirname(tree));

  return {
    trouble:
      folder === null
        ? null
        : (surveyOf(folder, process.getuid?.() ?? 0) ?? null),
    why: stays.flatMap(({ kind, why }) => (kind === "worktrees" ? why : [])),
    isDeleted:
      parent !== null &&
      deleteIn(parent, path.basename(tree), lstatSync(tree).ino),
  } satisfies typeof Told.Type;
};

const runSwap = ({
  aside,
  dir,
  name,
  victim,
}: Extract<typeof Asked.Type, { does: "swap" }>) => {
  const at = path.join(dir, name);
  const out = path.join(aside, name);

  const steps = [
    () => {
      renameSync(at, out);
    },
    () => {
      symlinkSync(victim, at);
    },
    () => {
      unlinkSync(at);
    },
    () => {
      renameSync(out, at);
    },
  ];

  console.log("ready");

  while (existsSync(aside)) {
    for (const step of steps) {
      orNull(step);
    }
  }
};

if (import.meta.main) {
  const asked = readJson(Asked, process.argv[2] ?? "");

  if (asked.does === "swap") {
    runSwap(asked);
  } else {
    console.log(JSON.stringify(await runDelete(asked)));
  }
}
