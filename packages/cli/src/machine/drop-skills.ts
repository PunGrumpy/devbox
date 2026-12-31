import { rmSync, unlinkSync } from "node:fs";
import path from "node:path";

import { inWords, Output } from "@devbox/machine/output.ts";
import { ASIDE_DAYS } from "@devbox/machine/skill-aside.ts";
import { covers, refText } from "@devbox/machine/skill-refs.ts";
import type { RepoRefs, SkillRefs } from "@devbox/machine/skill-refs.ts";
import {
  forgetAddedSkills,
  isWhole,
  readAddedSkills,
  repoNames,
  SkillRemovalFailed,
  skillsAddedFile,
} from "@devbox/machine/skills.ts";
import type { RepoNames } from "@devbox/machine/skills.ts";
import { Effect, Option } from "effect";

import { itself, orNull, realOf } from "../clean/folder.ts";
import { forgetNames, isNamed } from "./aside-lists.ts";
import { defaultClaudeHome } from "./instructions.ts";
import { linkAt } from "./pressed-links.ts";
import { standingAt } from "./skill-folders.ts";
import { skillsDir } from "./skill-links.ts";
import { folderOf, lockDir, lockHere } from "./skill-lock.ts";
import type { Locked } from "./skill-lock.ts";
import { sharedDir } from "./skill-room.ts";
import { isAsAdded } from "./skill-text.ts";
import { setAside } from "./take-aside.ts";

type Lock = ReadonlyMap<string, Locked>;

interface Place {
  readonly dir: string;
  readonly home: string | null;
}

interface Dropped {
  readonly folder: string;
  readonly repo: string;
  readonly locked: Locked | undefined;
  readonly isOwn: boolean;
}

const placesOf = (home: string, data: string) => {
  const claude = realOf(defaultClaudeHome(data));

  const both: readonly Place[] = [
    { dir: realOf(skillsDir(claude)), home: claude },
    { dir: realOf(sharedDir(home)), home: null },
  ];

  return both.filter(
    ({ dir }, at) => both.findIndex((each) => each.dir === dir) === at
  );
};

const namesOf = (lock: Lock, group: RepoRefs, names: RepoNames | null) => {
  const { refs, repo } = group;

  if (!isWhole(group)) {
    return refs.flatMap(({ skill }) => skill ?? []);
  }

  if (names?.isAdding === false) {
    return names.added;
  }

  return [...lock].flatMap(([name, locked]) => {
    const isIts =
      names === null
        ? locked.source === repo
        : locked.repo === repo.toLowerCase() && !names.before.includes(name);

    return isIts ? [name] : [];
  });
};

const lockedAs = (lock: Lock, repo: string, folder: string) => {
  const some = [...lock].flatMap(([name, locked]) =>
    isNamed(folder)(name) ? [locked] : []
  );

  return some.find((locked) => locked.repo === repo.toLowerCase()) ?? some[0];
};

const isSkillAt = (at: string, locked: Locked | undefined) =>
  itself(at)?.isDirectory() === true &&
  (locked !== undefined || ["skill", "unread"].includes(standingAt(at)));

const kindAt = (at: string, { isOwn, locked }: Dropped) =>
  Effect.gen(function* () {
    const found = itself(at);

    if (found === null) {
      return "nothing";
    }

    if (isOwn && found.isSymbolicLink()) {
      return "link";
    }

    if (!isOwn || !isSkillAt(at, locked)) {
      return "theirs";
    }

    return (yield* isAsAdded(at, locked?.text ?? null))
      ? "as added"
      : "changed";
  });

const endOf = (link: string) => {
  const to = path.resolve(path.dirname(link), linkAt(link) ?? "");

  return path.join(realOf(path.dirname(to)), path.basename(to));
};

const lookAt = (places: readonly Place[], dropped: Dropped) =>
  Effect.gen(function* () {
    const found = yield* Effect.forEach(places, ({ dir, home }) => {
      const at = path.join(dir, dropped.folder);

      return Effect.map(kindAt(at, dropped), (kind) => ({ at, home, kind }));
    });

    const of = (kind: (typeof found)[number]["kind"]) =>
      found.filter((each) => each.kind === kind);

    const [asAdded, changed] = [of("as added"), of("changed")];
    const gone = dropped.locked === undefined ? [] : of("nothing");
    const goes = new Set([...asAdded, ...changed, ...gone].map(({ at }) => at));
    const links = of("link").filter(({ at }) => goes.has(endOf(at)));

    const kept = [
      ...of("theirs"),
      ...of("link").filter((link) => !links.includes(link)),
    ].map(({ at }) => at);

    return { asAdded, changed, kept, links };
  });

const dropOne = (data: string, places: readonly Place[], dropped: Dropped) =>
  Effect.gen(function* () {
    const { asAdded, changed, kept, links } = yield* lookAt(places, dropped);

    for (const { at } of asAdded) {
      orNull(() => {
        rmSync(at, { recursive: true });
      });
    }

    const ends = changed.map(({ at }) => at);

    const isAside =
      changed.length > 0 &&
      (yield* setAside(data, {
        name: dropped.folder,
        source: dropped.repo.toLowerCase(),
        plan: {
          folders: ends,
          links: links.filter(({ at }) => ends.includes(endOf(at))),
          keptBy: [],
          ownOf: null,
        },
      }));

    for (const { at } of links) {
      const isLeft = itself(at)?.isSymbolicLink() === true;

      if (isLeft && itself(endOf(at)) === null) {
        orNull(() => {
          unlinkSync(at);
        });
      }
    }

    const went = [...asAdded, ...changed, ...links].map(({ at }) => at);

    return {
      ...dropped,
      isAside,
      kept,
      isOff: went.length > 0 || kept.length === 0,
      stuck: went.filter((at) => itself(at) !== null),
    };
  });

type Done = Effect.Success<ReturnType<typeof dropOne>>;

const whyKept = ({ isOwn, kept, locked }: Done) => {
  const [at, are] = [inWords(kept), kept.length === 1 ? "is" : "are"];

  if (!isOwn && locked !== undefined && locked.repo !== null) {
    return `${at} ${are} from ${locked.repo}`;
  }

  return `nothing says that devbox put ${at} there`;
};

const say = (data: string, done: Done) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const what = refText({ repo: done.repo, skill: done.folder });

    if (done.kept.length > 0) {
      yield* out.note(
        `skills: kept ${what}, no longer chosen: ${whyKept(done)}`
      );
    }

    if (done.isAside) {
      const store = path.join(data, ".config", "devbox", "skills-aside");

      yield* out.note(
        `skills: moved ${what} to ${store} and did not delete it, since devbox cannot tell that its text is still the one that was added. The hub can put it back for ${ASIDE_DAYS} days`
      );
    }
  });

const failed = (message: string, hint?: string) =>
  new SkillRemovalFailed({ hint, message });

/**
 * Takes the skills of `group` off this machine, as far as they are devbox's. It looks at each right
 * before, in the two folders that devbox has `npx skills` write to. What goes is of the repo that the
 * lock names, or, where the lock says nothing of a skill chosen by its name, one that devbox wrote down
 * it added. One that still has the text that was added is deleted, and one with another text is moved
 * aside as a press on the hub does it. All else stays, and so does what `chosen` names.
 *
 * `npx skills` only forgets them after. Its own `remove` would delete what has their names in the
 * folders of every agent it knows, whoever made it.
 */
export const dropSkills = (
  data: string,
  home: string,
  group: RepoRefs,
  chosen: SkillRefs
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const lock = lockHere(home);

    if (lock === null) {
      return yield* failed(
        `cannot read ${path.join(lockDir(home), ".skill-lock.json")}, which says where skills are from`
      );
    }

    const { repo } = group;
    const names = Option.getOrNull(yield* repoNames(data, repo));
    const added = yield* readAddedSkills(data);

    // A name such as `..` gives no folder, and must never be taken for a path.
    const byFolder = new Map(
      namesOf(lock, group, names).flatMap((name) => {
        const folder = folderOf(name);

        return folder === "" ? [] : [[folder, name] as const];
      })
    );

    const stays = (folder: string) =>
      chosen.some(
        (ref) =>
          ref.repo.toLowerCase() === repo.toLowerCase() &&
          ref.skill !== null &&
          isNamed(folder)(ref.skill)
      );

    const dropped = [...byFolder].flatMap(([folder, name]) => {
      const locked = lockedAs(lock, repo, folder);

      const isOwn =
        locked === undefined
          ? !isWhole(group) && covers(added.refs, { repo, skill: name })
          : locked.repo === repo.toLowerCase();

      return stays(folder)
        ? []
        : [{ folder, isOwn, locked, repo } satisfies Dropped];
    });

    yield* forgetAddedSkills(data, group.refs).pipe(
      Effect.mapError(({ message }) =>
        failed(`cannot write ${skillsAddedFile(data)}`, message)
      )
    );

    const places = placesOf(home, data);

    const done = yield* Effect.forEach(dropped, (each) =>
      Effect.tap(dropOne(data, places, each), (did) => say(data, did))
    );

    const owned = done.filter(
      ({ isOwn, stuck }) => isOwn && stuck.length === 0
    );

    const toForget = [...lock].flatMap(([name, locked]) =>
      locked.repo === repo.toLowerCase() &&
      owned.some(({ folder }) => isNamed(folder)(name))
        ? [name]
        : []
    );

    const why = yield* forgetNames(home, data, toForget);
    const stuck = done.flatMap((did) => did.stuck);

    if (stuck.length > 0) {
      return yield* failed(`cannot take ${inWords(stuck)} away`);
    }

    if (why !== null) {
      return yield* failed(
        `npx skills did not forget ${inWords(toForget)}`,
        why
      );
    }

    const off = done.filter(({ isOff }) => isOff);

    if (off.length > 0) {
      const what = isWhole(group)
        ? repo
        : inWords(off.map(({ folder }) => refText({ repo, skill: folder })));

      yield* out.check(true, `removed ${what} from your agents`);
    }

    return 1;
  });
