import { createHash } from "node:crypto";
import path from "node:path";

import { inFrame } from "@devbox/daemon/fit.ts";
import { dataOf } from "@devbox/daemon/runs.ts";
import type {
  NotLinked,
  NotMoved,
  SkillsReader,
} from "@devbox/daemon/skills.ts";
import { named } from "@devbox/daemon/t3-reader.ts";
import { MOST_ACCOUNTS } from "@devbox/machine/accounts.ts";
import type { AsideAsk } from "@devbox/machine/skill-aside.ts";
import type { LinkAsk } from "@devbox/machine/skill-link.ts";
import {
  MOST_COPIES,
  MOST_DESCRIPTION_CHARS,
  MOST_SKILLS,
  SKILLS_PAGE_BYTES,
} from "@devbox/machine/skills-list.ts";
import type {
  AsideRow,
  Broken,
  SkillRow,
  SkillsAsk,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import { DateTime, Effect, Option, Result, Semaphore } from "effect";

import { isIn, realOf } from "../clean/folder.ts";
import { planOf, standingOnce } from "./aside-plan.ts";
import type { Plan } from "./aside-plan.ts";
import { claudeHomesHere } from "./claude-homes-here.ts";
import type { Home } from "./claude-homes-here.ts";
import { defaultClaudeHome } from "./instructions.ts";
import { intoOf, linkRows, pickedOf, unlinkRows } from "./press-links.ts";
import type { Linkable } from "./press-links.ts";
import {
  holdPressed,
  linkAt,
  NONE_PRESSED,
  readPressed,
} from "./pressed-links.ts";
import type { Pressed } from "./pressed-links.ts";
import { entriesIn, heldIn } from "./skill-folders.ts";
import type { Held } from "./skill-folders.ts";
import { skillsDir } from "./skill-links.ts";
import { folderOf, lockedHere } from "./skill-lock.ts";
import { saidIn } from "./skill-says.ts";
import type { Said } from "./skill-says.ts";
import {
  asideHere,
  forgetAside,
  putSkillBack,
  settleAside,
  settleHeld,
  takeOff,
} from "./take-aside.ts";
import type { AsideHere } from "./take-aside.ts";

const sourcesHere = (home: string) => {
  const locked = lockedHere(home);

  return locked === null
    ? null
    : new Map(
        [...locked].flatMap(([name, source]) =>
          source === null
            ? []
            : [name, folderOf(name)].map((each) => [each, source] as const)
        )
      );
};

interface Folder {
  readonly dir: string;
  readonly accounts: readonly string[];
}

const sharedDir = (home: string) => path.join(home, ".agents", "skills");

const foldersOf = (home: string, homes: readonly Home[]) => {
  const byFolder = Map.groupBy(homes, ({ dir }) => skillsDir(dir));

  return [
    { dir: sharedDir(home), accounts: [] },
    ...[...byFolder].map(([dir, some]) => ({
      dir,
      accounts: some.map(({ account }) => account),
    })),
  ] satisfies readonly Folder[];
};

interface Place {
  readonly dir: string;
  readonly folder: string;
  readonly name: string;
  readonly isLink: boolean;
  readonly accounts: readonly string[];
}

interface BrokenOne {
  readonly why: Broken;
  readonly accounts: Set<string>;
}

const breaking = () => {
  const broken = new Map<string, BrokenOne>();

  const add = (name: string, why: Broken, accounts: readonly string[]) => {
    const one = broken.get(name) ?? { why, accounts: new Set() };
    broken.set(name, one);

    for (const account of accounts) {
      one.accounts.add(account);
    }
  };

  return { add, broken };
};

const placesIn = (folders: readonly Folder[]) => {
  const places: Place[] = [];
  const dead: Omit<Place, "folder">[] = [];
  const { add, broken } = breaking();
  const unread = new Set<string>();

  for (const { accounts, dir } of folders) {
    const entries = entriesIn(dir);

    if (Result.isFailure(entries)) {
      if (entries.failure === "unread") {
        unread.add(realOf(dir));
      }

      continue;
    }

    for (const { ends, isLink, name } of entries.success) {
      if (Result.isSuccess(ends)) {
        places.push({ accounts, dir, isLink, name, folder: ends.success });
      } else if (ends.failure === "gone") {
        dead.push({ accounts, dir, isLink, name });
        add(name, "gone", accounts);
      } else {
        unread.add(name);
      }
    }
  }

  return { add, broken, dead, places, unread };
};

const nameOf = (
  folder: string,
  places: readonly Place[],
  own: ReadonlySet<string>
) =>
  own.has(path.dirname(folder))
    ? path.basename(folder)
    : (places
        .map(({ name }) => name)
        .toSorted()
        .at(0) ?? "");

interface Skill {
  readonly accounts: Set<string>;
  readonly copies: Map<string, Said | null>;
  readonly forAll: Map<string, string>;
}

const forAllIn = (home: string, data: string, folders: readonly Folder[]) => {
  const reals = new Map(folders.map(({ dir }) => [dir, realOf(dir)]));

  const dirs = [
    sharedDir(home),
    skillsDir(realOf(defaultClaudeHome(data))),
  ].map(realOf);

  const apart = [...reals.values()].filter((dir) => !dirs.includes(dir));

  return {
    dirs,
    of: ({ dir, folder }: Place) => {
      const at = reals.get(dir) ?? dir;

      return dirs.includes(at) && !apart.some((own) => isIn(folder, own))
        ? [at]
        : [];
    },
  };
};

const skillsIn = (
  folders: readonly Folder[],
  forAll: ReturnType<typeof forAllIn>,
  before: ReadonlyMap<string, Held>
) =>
  Effect.gen(function* () {
    const rowAt = new Map<string, string>();
    const { add, broken, dead, places, unread } = placesIn(folders);
    const own = new Set(folders.map(({ dir }) => realOf(dir)));
    const held = new Map<string, Held>();
    const skills = new Map<string, Skill>();

    for (const [folder, some] of Map.groupBy(places, (each) => each.folder)) {
      yield* Effect.yieldNow;

      const now = heldIn(folder, before.get(folder));
      const name = nameOf(folder, some, own);
      const seenBy = some.flatMap(({ accounts }) => accounts);

      for (const place of some) {
        rowAt.set(path.join(place.dir, place.name), name);
      }

      if (Result.isSuccess(now)) {
        held.set(folder, now.success);
      }

      if (Result.isSuccess(now) && now.success.broken === null) {
        const skill = skills.get(name) ?? {
          accounts: new Set(),
          copies: new Map(),
          forAll: new Map(),
        };

        for (const at of some.flatMap((place) => forAll.of(place))) {
          skill.forAll.set(at, folder);
        }

        for (const account of seenBy) {
          skill.accounts.add(account);
        }

        skill.copies.set(now.success.hash, now.success.said);
        skills.set(name, skill);
      } else if (Result.isFailure(now) && now.failure === "unread") {
        unread.add(folder);
      } else {
        const why = Result.isSuccess(now) ? now.success.broken : null;
        add(name, why ?? "gone", seenBy);
      }
    }

    return {
      dead,
      held,
      places,
      rowAt,
      skills,
      unread,
      broken: [...broken].filter(([name]) => !skills.has(name)),
    };
  });

const plansIn = (
  { dead, places, rowAt }: Effect.Success<ReturnType<typeof skillsIn>>,
  folders: readonly Folder[],
  homes: readonly Home[],
  shared: readonly string[]
) => {
  const reals = new Map(folders.map(({ dir }) => [dir, realOf(dir)]));

  const homeOf = new Map(homes.map(({ dir }) => [skillsDir(dir), realOf(dir)]));

  const standing = ({
    accounts,
    dir,
    folder,
    isLink,
    name,
  }: Omit<Place, "folder"> & { readonly folder: string | null }) => {
    const real = reals.get(dir) ?? dir;

    return {
      accounts,
      folder,
      isLink,
      row: folder === null ? name : (rowAt.get(path.join(dir, name)) ?? name),
      at: path.join(real, name),
      dir: real,
      home: homeOf.get(dir) ?? null,
    };
  };

  const all = [
    ...places,
    ...dead.map((each) => ({ ...each, folder: null })),
  ].map(standing);

  const live = standingOnce(all.filter(({ folder }) => folder !== null));
  const byRow = Map.groupBy(all, ({ row }) => row);

  return (name: string, isBroken: boolean) =>
    planOf(
      standingOnce(
        (byRow.get(name) ?? []).filter(
          ({ folder }) => isBroken || folder !== null
        )
      ),
      live,
      shared
    );
};

const pressedHere = (
  pressed: Pressed,
  dirs: ReadonlyMap<string, string>,
  rowAt: ReadonlyMap<string, string>
) =>
  [...pressed].flatMap(([home, links]) => {
    const into = skillsDir(dirs.get(home) ?? home);

    return [...links].flatMap(([name, to]) => {
      const file = path.join(into, name);

      return linkAt(file) === to
        ? [{ home, name, row: rowAt.get(file) ?? name }]
        : [];
    });
  });

const REV_CHARS = 12;

const MOST_LIST_BYTES = 500_000;

interface Row extends Linkable {
  readonly plan: Plan;
  readonly hashes: readonly string[];
  readonly source: string | null;
  readonly broken: Broken | null;
  readonly said: Said | null;
}

interface Listed {
  readonly rows: readonly Row[];
  readonly unread: readonly string[];
  readonly accounts: readonly string[];
  readonly knowsSources: boolean;
  readonly aside: readonly AsideHere[];
}

const revOf = (list: Listed) =>
  createHash("sha256")
    .update(JSON.stringify(list))
    .digest("hex")
    .slice(0, REV_CHARS);

const SAYS_NOTHING = { description: null, isCut: false };

const placesOf = (some: readonly string[], accounts: readonly string[]) =>
  accounts.flatMap((account, at) => (some.includes(account) ? [at] : []));

type Made<A> = { -readonly [Key in keyof A]: A[Key] };

const skillOf = (
  { accounts: seeing, folder, hashes, linkedFor, plan, said, ...row }: Row,
  accounts: readonly string[],
  cutAt: number
) => {
  const skill: Made<SkillRow> = {
    ...row,
    hashes: hashes.slice(0, MOST_COPIES),
    seenBy: placesOf(seeing, accounts),
    canLink: folder !== null,
    ...(said === null ? SAYS_NOTHING : saidIn(said, cutAt)),
  };

  const ownOf = plan.ownOf === null ? -1 : accounts.indexOf(plan.ownOf);

  if (linkedFor.length > 0) {
    skill.linkedFor = placesOf(linkedFor, accounts);
  }

  if (plan.keptBy.length > 0) {
    skill.keptBy = placesOf(plan.keptBy, accounts);
  }

  if (ownOf !== -1) {
    skill.ownOf = ownOf;
  }

  if (plan.folders.length === 0) {
    skill.isLink = true;
  }

  return skill satisfies SkillRow;
};

const bytesOf = (row: AsideRow | SkillRow) => inFrame(JSON.stringify(row)) + 1;

const cutAtOf = ({ accounts: all, rows: every }: Listed) => {
  const accounts = all.slice(0, MOST_ACCOUNTS);
  const rows = every.slice(0, MOST_SKILLS);

  const fits = (cutAt: number) => {
    let bytes = 0;

    return rows.every((row) => {
      bytes += bytesOf(skillOf(row, accounts, cutAt));

      return bytes <= MOST_LIST_BYTES;
    });
  };

  let [fitting, over] = [0, MOST_DESCRIPTION_CHARS + 1];

  if (fits(MOST_DESCRIPTION_CHARS)) {
    return MOST_DESCRIPTION_CHARS;
  }

  while (over - fitting > 1) {
    const middle = Math.floor((fitting + over) / 2);

    if (fits(middle)) {
      fitting = middle;
    } else {
      over = middle;
    }
  }

  return fitting;
};

const ASIDE_BYTES = 3000;

const asideOf = ({ goes, name, source }: AsideHere) =>
  ({ goes, name, source }) satisfies AsideRow;

const fitting = <A, B extends AsideRow | SkillRow>(
  all: readonly A[],
  most: number,
  said: (one: A) => B
) => {
  const taken: B[] = [];
  let bytes = 0;

  for (const one of all) {
    const each = said(one);
    const more = bytesOf(each);

    if (bytes + more > most) {
      break;
    }

    bytes += more;
    taken.push(each);
  }

  return { bytes, taken };
};

type Head = Pick<SkillsPage, "cutAt" | "readAt" | "rev">;

const headOf = (
  { accounts, knowsSources, rows }: Listed,
  { cutAt, readAt, rev }: Head
) => ({
  rev,
  readAt,
  knowsSources,
  cutAt,
  accounts: accounts
    .slice(0, MOST_ACCOUNTS)
    .map((account) => named(account) ?? ""),
  left: Math.max(0, rows.length - MOST_SKILLS),
});

const pageOf = (list: Listed, about: Head, from: number) => {
  const accounts = list.accounts.slice(0, MOST_ACCOUNTS);
  const listed = list.rows.slice(0, MOST_SKILLS);
  const head = headOf(list, about);

  const empty = inFrame(
    JSON.stringify({
      ...head,
      aside: [],
      asideLeft: MOST_SKILLS,
      next: MOST_SKILLS,
      skills: [],
    } satisfies SkillsPage)
  );

  const said = (row: Row) => skillOf(row, accounts, about.cutAt);

  const pageFrom = (at: number, asideAt: number) => {
    const most = SKILLS_PAGE_BYTES - empty;
    const waiting = list.aside.slice(asideAt);
    const first = fitting(listed.slice(at, at + 1), most, said);

    const early = fitting(
      waiting,
      Math.min(ASIDE_BYTES, most - first.bytes),
      asideOf
    );

    const used = first.bytes + early.bytes;
    const rest = fitting(listed.slice(at + 1), most - used, said);
    const skills = [...first.taken, ...rest.taken];
    const next = at + skills.length;

    if (next < listed.length) {
      return { next, skills, aside: early.taken };
    }

    const late = fitting(
      waiting.slice(early.taken.length),
      most - used - rest.bytes,
      asideOf
    );

    return { skills, aside: [...early.taken, ...late.taken], next: null };
  };

  let [at, asideAt] = [0, 0];
  let page = pageFrom(at, asideAt);

  while (at < from && page.next !== null) {
    asideAt += page.aside.length;
    at = page.next;
    page = pageFrom(at, asideAt);
  }

  if (at !== from) {
    page = pageFrom(from, list.aside.length);
  }

  const over =
    at === from ? list.aside.length - asideAt - page.aside.length : 0;

  const whole = { ...head, ...page };

  return (
    page.next === null && over > 0 ? { ...whole, asideLeft: over } : whole
  ) satisfies SkillsPage;
};

const forget = (home: string) =>
  Effect.flatMap(dataOf(home), (data) => forgetAside(home, data));

/**
 * Reads the skills of this machine: in `~/.agents/skills`, and in every Claude home that T3 Code has,
 * that Claude Code uses by itself, or that stands beside it as `~/.claude-<name>`. A skill is named
 * after its own folder, by the real path an entry ends at. It opens a file only when `stat` shows
 * that its skill changed since the read before. `now` counts and names nothing. `page` names them, and
 * reads the folders again for each page, so that a list never holds two states of the machine. Where a
 * list is too long for the hub to fetch and keep, every description in it gives way alike, and names never.
 * `link` changes only links, as `linkRows` and `unlinkRows` say. `aside` moves a skill aside or back, as
 * `takeOff` and `putSkillBack` say, `settle` finishes what a run that was killed left of that, and
 * `forget` has `npx skills` forget what was taken off.
 */
export const newSkillsReader = () => {
  const oneAtATime = Semaphore.makeUnsafe(1);
  let last: ReadonlyMap<string, Held> = new Map();
  let cut = { rev: "", at: MOST_DESCRIPTION_CHARS };

  const lookHere = (home: string) =>
    Effect.gen(function* () {
      const data = yield* dataOf(home);
      const homes = yield* claudeHomesHere(home);
      const sources = sourcesHere(home);
      const folders = foldersOf(home, homes);
      const forAll = forAllIn(home, data, folders);

      const found = yield* skillsIn(folders, forAll, last);
      const { broken, held, rowAt, skills, unread } = found;
      const planFor = plansIn(found, folders, homes, forAll.dirs);
      last = held;

      const pressed = pressedHere(
        Result.getOrElse(readPressed(data), () => NONE_PRESSED),
        new Map(homes.map(({ dir }) => [realOf(dir), dir])),
        rowAt
      );

      const linked = Map.groupBy(pressed, ({ row }) => row);

      const reals = homes.map(({ account, dir }) => ({
        account,
        at: realOf(dir),
      }));

      const rowOf = (
        name: string,
        accounts: ReadonlySet<string>,
        rest: Pick<Row, "broken" | "folder" | "hashes" | "said">
      ) => {
        const dirs = new Set(
          (linked.get(name) ?? []).map(({ home: at }) => at)
        );

        return {
          name,
          ...rest,
          plan: planFor(name, rest.broken !== null),
          source: sources?.get(name) ?? null,
          accounts: [...accounts].toSorted(),
          linkedFor: reals
            .flatMap(({ account, at }) => (dirs.has(at) ? [account] : []))
            .toSorted(),
        } satisfies Row;
      };

      const rows = [
        ...[...skills].map(([name, { accounts, copies, forAll: some }]) => {
          const hashes = [...copies.keys()].toSorted();

          const [folder = null] = forAll.dirs.flatMap(
            (dir) => some.get(dir) ?? []
          );

          return rowOf(name, accounts, {
            folder,
            hashes,
            broken: null,
            said: copies.get(hashes[0] ?? "") ?? null,
          });
        }),
        ...broken.map(([name, { accounts, why }]) =>
          rowOf(name, accounts, {
            broken: why,
            folder: null,
            hashes: [],
            said: null,
          })
        ),
      ].toSorted((a, b) => (a.name < b.name ? -1 : 1));

      const list = {
        rows,
        accounts: homes.map(({ account }) => account).toSorted(),
        unread: [...unread].toSorted(),
        knowsSources: sources !== null,
        aside: yield* asideHere(data),
      } satisfies Listed;

      return {
        data,
        homes,
        list,
        pressed,
        rev: revOf(list),
        readAt: DateTime.formatIso(yield* DateTime.now),
      };
    });

  const readHere = (home: string) =>
    Semaphore.withPermit(oneAtATime, lookHere(home));

  const now = (home: string) =>
    Effect.map(
      readHere(home),
      ({
        list: { accounts, aside, knowsSources, rows, unread },
        readAt,
        rev,
      }) => {
        const good = rows.filter(({ broken }) => broken === null);

        const from = good.flatMap(({ source }) =>
          source === null ? [] : [source]
        );

        const unseen = accounts.flatMap((account) => {
          const missed = good.filter((row) => !row.accounts.includes(account));

          return missed.length === 0
            ? []
            : [[named(account) ?? "", missed.length] as const];
        });

        const here = {
          rev,
          readAt,
          count: good.length,
          unsourced: knowsSources ? good.length - from.length : null,
          repos: knowsSources ? new Set(from).size : null,
          broken: rows.length - good.length,
          unread: unread.length,
          unseen: Object.fromEntries(unseen),
          unlisted: 0,
        } satisfies SkillsHere;

        return aside.length === 0
          ? here
          : ({ ...here, aside: aside.length } satisfies SkillsHere);
      }
    );

  const page = (home: string, { from, rev: goesOn }: SkillsAsk) =>
    Effect.map(readHere(home), ({ list, readAt, rev }) => {
      if (goesOn !== null && goesOn !== rev) {
        return Option.none();
      }

      if (cut.rev !== rev) {
        cut = { rev, at: cutAtOf(list) };
      }

      return Option.some(pageOf(list, { readAt, rev, cutAt: cut.at }, from));
    });

  const link = (home: string, asked: LinkAsk) =>
    Effect.gen(function* () {
      const data = yield* dataOf(home);
      const held = yield* holdPressed(data, false);

      if (held !== null) {
        return Result.fail<NotLinked>(held === "busy" ? "busy" : "unwritten");
      }

      const { homes, list, pressed, rev } = yield* lookHere(home);

      if (asked.rev !== rev) {
        return Result.fail<NotLinked>("changed");
      }

      const accounts = pickedOf(
        asked.accounts,
        list.accounts.slice(0, MOST_ACCOUNTS)
      );

      const rows = pickedOf(asked.skills, list.rows.slice(0, MOST_SKILLS));

      if (accounts === null || rows === null) {
        return Result.fail<NotLinked>("no-place");
      }

      const into = intoOf(accounts, homes);

      return yield* asked.act === "link"
        ? linkRows(data, into, rows)
        : unlinkRows(home, data, into, {
            pressed,
            rows: asked.skills === "all" ? null : rows,
          });
    }).pipe(Effect.scoped, Semaphore.withPermit(oneAtATime));

  const held = <A, E, R>(
    home: string,
    act: (data: string) => Effect.Effect<Result.Result<A, NotMoved>, E, R>
  ) =>
    Effect.gen(function* () {
      const data = yield* dataOf(home);
      const why = yield* holdPressed(data, false);

      return why === null
        ? yield* act(data)
        : Result.fail<NotMoved>(why === "busy" ? "busy" : "unwritten");
    }).pipe(Effect.scoped, Semaphore.withPermit(oneAtATime));

  const aside = (home: string, asked: AsideAsk) =>
    held(home, (data) =>
      Effect.gen(function* () {
        yield* settleHeld(home, data);
        const { list, rev } = yield* lookHere(home);

        if (asked.rev !== rev) {
          return Result.fail<NotMoved>("changed");
        }

        if (asked.act === "back") {
          const one = list.aside[asked.at];

          return one === undefined
            ? Result.fail<NotMoved>("no-place")
            : yield* putSkillBack(data, one.id);
        }

        const row = list.rows.slice(0, MOST_SKILLS)[asked.at];

        return row === undefined
          ? Result.fail<NotMoved>("no-place")
          : yield* takeOff(home, data, row);
      })
    );

  const settle = (home: string) =>
    Effect.flatMap(dataOf(home), (data) =>
      Semaphore.withPermit(oneAtATime, settleAside(home, data, false))
    );

  return { aside, forget, link, now, page, settle } satisfies SkillsReader;
};
