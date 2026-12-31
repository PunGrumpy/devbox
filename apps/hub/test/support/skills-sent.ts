import type { Machine } from "@/lib/machines";
import type { SetupMachine } from "@/lib/setups-lists";

type Told = Machine & Partial<Pick<SetupMachine, "folder" | "last">>;

const READ_AT = "2026-12-02T09:58:00Z";

const revOf = (folder: NonNullable<SetupMachine["folder"]>) =>
  Bun.hash(JSON.stringify(folder)).toString(16).padStart(16, "0").slice(0, 12);

const lastOf = ({ folder = null, last = null }: Told) =>
  folder === null ? last : { folder, readAt: READ_AT };

const summaryFor = ({ folder }: NonNullable<ReturnType<typeof lastOf>>) => {
  const good = folder.skills.filter(({ broken }) => broken === null);
  const sources = good.flatMap(({ source }) => source ?? []);

  return {
    broken: folder.skills.length - good.length,
    count: good.length + folder.left,
    repos: new Set(sources).size,
    rev: revOf(folder),
    unlisted: 0,
    unread: folder.unread,
    unseen: {},
    unsourced: good.length - sources.length,
  } satisfies Machine["skills"];
};

/** `machine` as it reports its skills folder: in numbers, as devbox counts them, or not at all. */
export const reporting = (machine: Told) => {
  const kept = lastOf(machine);

  return (
    kept === null ? machine : { ...machine, skills: summaryFor(kept) }
  ) satisfies Machine;
};

const heldOf = (machine: Told) => {
  const kept = lastOf(machine);

  return {
    machine: machine.name,
    state: kept === null ? "untold" : "current",
    list:
      kept === null
        ? null
        : {
            accounts: [],
            knowsSources: kept.folder.knowsSources,
            left: kept.folder.left,
            readAt: kept.readAt,
            rev: revOf(kept.folder),
            skills: kept.folder.skills.map(({ hashes = [], ...skill }) => ({
              ...skill,
              canLink: true,
              hashes,
              isCut: false,
              seenBy: [],
            })),
          },
  };
};

/** What the hub answers for the skills of `name`: the list it keeps of that machine and of each other. */
export const skillsSent = (machines: readonly Told[], name: string) => {
  const asked = machines.find((each) => each.name === name);

  return asked === undefined
    ? null
    : {
        ...heldOf(asked),
        others: machines.flatMap((each) =>
          each === asked ? [] : [heldOf(each)]
        ),
      };
};
