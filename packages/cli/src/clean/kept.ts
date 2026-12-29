import { readdirSync } from "node:fs";
import path from "node:path";

import type { Kept, Reason } from "@devbox/machine/storage.ts";

import { isFolder, itself, orNull } from "./folder.ts";
import type { Stay } from "./list.ts";
import type { Places } from "./places.ts";
import type { Item } from "./walk.ts";

/** Something that stays and has a size to read, or none where only root can read it. */
export interface Shown {
  readonly stay: Stay;
  readonly item: Item | null;
}

const AGENTS = [".claude", ".codex", ".gemini", ".grok", ".cursor"];

const KNOWN_CACHES = new Set([
  "go-build",
  "ms-playwright",
  "pip",
  "pnpm",
  "uv",
]);

const foldersIn = (dir: string) =>
  (orNull(() => readdirSync(dir)) ?? [])
    .map((name) => path.join(dir, name))
    .filter(isFolder);

const homely = (dir: string, home: string) =>
  dir.startsWith(`${home}/`) ? `~${dir.slice(home.length)}` : dir;

const shown = (
  { home }: Places,
  {
    dir,
    kind,
    skip = [],
    why,
  }: { dir: string; kind: Kept; skip?: readonly string[]; why: Reason }
) =>
  ({
    stay: {
      kind,
      name: homely(dir, home),
      repo: null,
      count: 1,
      size: null,
      why: [why],
    },
    item: { skip, dirs: [dir], how: "size" },
  }) satisfies Shown;

/**
 * What devbox leaves alone and names with its size: sessions of agents, browsers of Playwright and
 * the folders in the cache folder that nobody can vouch for. `mine` are the folders shown elsewhere.
 */
export const keptHere = (places: Places, mine: readonly string[]) => {
  const { cache, data, home, t3 } = places;

  const sessions = [
    ...AGENTS.map((name) => path.join(home, name)),
    ...foldersIn(home).filter((dir) =>
      path.basename(dir).startsWith(".claude-")
    ),
    path.join(data, "opencode"),
    ...t3.map((dir) => path.join(dir, "userdata")),
  ].filter(isFolder);

  const unknown = foldersIn(cache).filter(
    (dir) => !(KNOWN_CACHES.has(path.basename(dir)) || mine.includes(dir))
  );

  const browsers = [path.join(cache, "ms-playwright")].filter(isFolder);

  return [
    ...unknown.map((dir) =>
      shown(places, {
        dir,
        kind: "cache-folders",
        skip: mine,
        why: "nobody-knows",
      })
    ),
    ...sessions.map((dir) =>
      shown(places, { dir, kind: "sessions", why: "needed" })
    ),
    ...browsers.map((dir) =>
      shown(places, { dir, kind: "browsers", why: "needed" })
    ),
  ];
};

const OF_ROOT = [
  { kind: "docker", at: "var/lib/docker" },
  { kind: "apt", at: "var/cache/apt/archives" },
  { kind: "journal", at: "var/log/journal" },
] as const;

/** What only root clears and devbox does not yet. No size: a user cannot read all of it. */
export const ofRoot = (rootDir: string) =>
  OF_ROOT.flatMap(({ at, kind }) =>
    itself(path.join(rootDir, at)) === null
      ? []
      : [
          {
            kind,
            name: path.join("/", at),
            repo: null,
            count: 1,
            size: null,
            why: ["not-yet"],
          } satisfies Stay,
        ]
  );
