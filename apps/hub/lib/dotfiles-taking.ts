import type { Shelf, VersionRow } from "@/lib/dotfiles";
import type { Change } from "@/lib/record";

interface Asked {
  readonly n: number;
  /** The set's name, as the record has it. */
  readonly name: string;
  /** The newest line of the record from before the code was made. */
  readonly since: number;
}

const countSince = (rows: readonly Change[], since: number) => {
  const first = rows.findIndex(({ id }) => id <= since);

  return first === -1 ? rows.length : first;
};

const OF_CODES: ReadonlySet<string> = new Set([
  "code-for-dotfiles",
  "take-dotfiles",
]);

/**
 * The line of the record that says a machine took the newest code for a version, or null while none
 * did. It names the machine where that said who it is.
 */
export const takenIn = (rows: readonly Change[], { n, name, since }: Asked) => {
  const newest = rows
    .slice(0, countSince(rows, since))
    .find(
      ({ about, action }) =>
        OF_CODES.has(action) &&
        about.dotfiles === name &&
        about.version === String(n)
    );

  return newest?.action === "take-dotfiles"
    ? { on: newest.about.on ?? null }
    : null;
};

type Has = Shelf["machines"][number];

/** The machines that have `version` of a set. */
export const holdersOf = (
  { machines }: Shelf,
  id: string,
  { hash }: Pick<VersionRow, "hash">
) => machines.filter((has) => has.set === id && has.hash === hash);

/**
 * The machine that has a version since a code was made for it, by the ones that had it `before`. One
 * that had it already counts once it took the code.
 */
export const arrivedIn = (
  holders: readonly Has[],
  before: readonly Has[],
  taken: { readonly on: string | null } | null
) => {
  const had = new Set(before.map(({ name }) => name));

  return (
    holders.find(({ name }) =>
      taken?.on === null || taken === null
        ? !had.has(name)
        : name.toLowerCase() === taken.on.toLowerCase()
    )?.name ?? null
  );
};

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;

/** From where a machine can reach a hub whose page is at `origin`. */
export const reachOf = (origin: string) => {
  if (!URL.canParse(origin)) {
    return "anywhere";
  }

  const { hostname, protocol } = new URL(origin);

  if (LOOPBACK.test(hostname) || hostname.endsWith(".localhost")) {
    return "here";
  }

  return protocol === "https:" ? "anywhere" : "tailnet";
};
