import type { SetRow, Shelf, VersionRow } from "@/lib/dotfiles";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const MOST = 1000;

/** How a machine that uses a set stands to its newest version. */
export interface Standing {
  /** How many versions came since the one it has, or null for one the hub no longer lists. */
  readonly behind: number | null;
  /** The files that are not as the set has them there. */
  readonly changed: readonly string[];
  /** How many more of those it did not name. */
  readonly more: number;
  /** The machine as the hub knows it, or null for one it has forgotten. */
  readonly machine: Machine | null;
  readonly name: string;
  readonly version: VersionRow | null;
}

const weightOf = ({ behind, changed }: Standing) =>
  (behind ?? MOST) * 2 + Math.min(changed.length, 1);

const byBehind = (a: Standing, b: Standing) =>
  weightOf(b) - weightOf(a) || a.name.localeCompare(b.name);

/** The machines that use `set`, the ones furthest behind first. */
export const standingsOf = (
  { id, versions }: SetRow,
  shelf: Shelf,
  machines: readonly Machine[]
) =>
  shelf.machines
    .flatMap(({ hash, name, set, given = hash }) => {
      if (set !== id) {
        return [];
      }

      const machine = machineNamed(machines, name);
      const at = versions.findIndex((version) => version.hash === hash);
      const has = machine?.dotfiles;

      return [
        {
          machine,
          name,
          behind: at === -1 ? null : at,
          changed: has?.hash === given ? has.changed : [],
          more: has?.hash === given ? has.more : 0,
          version: versions[at] ?? null,
        } satisfies Standing,
      ];
    })
    .toSorted(byBehind);

const files = (count: number) =>
  `${count} ${count === 1 ? "file" : "files"} changed there`;

/** What the page says of a standing, such as `Version 8, 4 behind`. */
export const standingText = ({ behind, changed, more, version }: Standing) => {
  const differs = changed.length + more;

  if (behind === null || version === null) {
    return "An older version";
  }

  const parts = [
    behind === 0 ? "Newest" : `Version ${version.n}, ${behind} behind`,
    ...(differs === 0 ? [] : [files(differs)]),
  ];

  return parts.join(", ");
};

export const isBehind = ({ behind }: Standing) => behind !== 0;
