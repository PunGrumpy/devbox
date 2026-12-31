import type { ServeConfig } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { inWords, Output } from "@devbox/machine/output.ts";
import { claimSetup, whileSettingUp } from "@devbox/machine/setting-up.ts";
import { processEnv } from "@devbox/machine/settings.ts";
import {
  byRepo,
  covers,
  normalizeRefs,
  refText,
  sameRef,
} from "@devbox/machine/skill-refs.ts";
import type {
  RepoRefs,
  SkillRef,
  SkillRefs,
} from "@devbox/machine/skill-refs.ts";
import {
  addSourceOf,
  installedSkills,
  isWhole,
  readAddedSkills,
  repoNames,
  skillsAddArgs,
  skillsAddedFile,
  writeAddedSkills,
  writeRepoNames,
} from "@devbox/machine/skills.ts";
import type { RepoNames, SkillChoice } from "@devbox/machine/skills.ts";
import { Effect, FileSystem, Option, Result } from "effect";

import { claudeHomesHere } from "./claude-homes-here.ts";
import type { Home } from "./claude-homes-here.ts";
import { leftOutFile, readLeftOut, writeLeftOut } from "./left-out-skills.ts";
import type { Left, LeftOut } from "./left-out-skills.ts";
import { inBox, skillsInRepo } from "./repo-skills.ts";
import type { RepoSkill } from "./repo-skills.ts";
import { heldIn } from "./skill-folders.ts";
import { folderOf, lockedHere, namesFrom } from "./skill-lock.ts";
import { Room, skillRooms } from "./skill-room.ts";

interface Machine {
  readonly data: string;
  readonly home: string;
  readonly homes: readonly Home[];
  readonly env: Readonly<Record<string, string>>;
  readonly agents: readonly string[];
  readonly added: SkillRefs;
  readonly leftOut: LeftOut;
}

const NOTHING_LEFT = { gone: [], taken: [] } satisfies Left;

type Skill = Pick<RepoSkill, "folder" | "name">;

const lockedFrom = (home: string, repo: string) =>
  namesFrom(lockedHere(home) ?? new Map(), repo);

const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const without = (some: readonly string[], others: readonly string[]) =>
  some.filter((name) => !others.includes(name));

const beforeAdding = (
  { data, home }: Machine,
  { repo }: RepoRefs,
  names: Option.Option<RepoNames>
) =>
  Effect.gen(function* () {
    if (Option.isNone(names) || names.value.isAdding) {
      return names;
    }

    const { added, before } = names.value;

    const now = {
      added,
      before: [
        ...new Set([...before, ...without(lockedFrom(home, repo), added)]),
      ],
      isAdding: true,
    };

    yield* writeRepoNames(data, repo, now);

    return Option.some(now);
  });

const afterAdding = (
  { data, home }: Machine,
  { repo }: RepoRefs,
  { added, before }: RepoNames,
  put: readonly string[]
) => {
  const locked = lockedHere(home);
  const unlocked = put.filter((name) => locked?.has(name) !== true);
  const from = without([...lockedFrom(home, repo), ...unlocked], before);

  return writeRepoNames(data, repo, {
    before,
    added: [...new Set([...added, ...from])].toSorted(),
    isAdding: false,
  });
};

const skillNamed = (name: string) =>
  ({ name, folder: folderOf(name) || name }) satisfies Skill;

const isHalfOf = (hash: string | null, files: readonly string[]) =>
  hash !== null &&
  files.every((file) =>
    Result.match(heldIn(file, undefined), {
      onFailure: () => false,
      onSuccess: (held) => held.hash === hash,
    })
  );

const byFolder = (names: readonly string[]) =>
  [...new Map(names.map((name) => [skillNamed(name).folder, name]))].map(
    ([folder, name]) => ({ folder, name }) satisfies Skill
  );

const putBefore = (
  { added }: Machine,
  { repo }: RepoRefs,
  names: Option.Option<RepoNames>
) => [
  ...Option.match(names, { onNone: () => [], onSome: (n) => n.added }),
  ...added.flatMap((ref) =>
    sameRepo(ref.repo, repo) && ref.skill !== null ? [ref.skill] : []
  ),
];

const wasKilled = Option.exists<RepoNames>(({ isAdding }) => isAdding);

const roomsFor = (
  machine: Machine,
  group: RepoRefs,
  names: Option.Option<RepoNames>
) => {
  const { added, agents, home, leftOut } = machine;
  const { repo } = group;
  const { knowsSources, roomOf } = skillRooms(machine, agents);
  const put = byFolder(putBefore(machine, group, names));
  const recorded = new Set(put.map(({ folder }) => folder));

  const room = (folder: string, isPut = recorded.has(folder)) =>
    roomOf({ folder, isPut, repo });

  if (!isWhole(group)) {
    return {
      room,
      mustFetch: false,
      skills: byFolder(group.refs.flatMap(({ skill }) => skill ?? [])),
    };
  }

  const { gone, taken } = leftOut.get(repo.toLowerCase()) ?? NOTHING_LEFT;

  const skills = byFolder([
    ...put.map(({ name }) => name),
    ...lockedFrom(home, repo),
    ...taken,
  ]).filter(({ folder }) => !gone.includes(folder));

  const isNew = !covers(added, { repo, skill: null });
  const isUnknown = knowsSources && skills.length + gone.length === 0;

  const mustFetch = isNew || isUnknown || wasKilled(names);

  return { mustFetch, room, skills };
};

const sorted = <A extends Skill>(
  skills: readonly A[],
  roomFor: (skill: A) => Room
) => {
  const rooms = skills.map((skill) => ({ skill, room: roomFor(skill) }));

  return {
    free: rooms.flatMap(({ room, skill }) =>
      Room.$is("Free")(room) ? [{ skill, agents: room.agents }] : []
    ),
    taken: rooms.flatMap(({ room, skill }) =>
      Room.$is("Taken")(room) ? [{ skill, room }] : []
    ),
  };
};

type Sorted = ReturnType<typeof sorted<Skill>>;

/** Says of a skill that devbox left out what has its place. */
export const sayTaken = (
  what: string,
  { files, from }: Extract<Room, { readonly _tag: "Taken" }>
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const are = files.length === 1 ? "is" : "are";

    yield* out.note(
      from === null
        ? `skills: left out ${what}, since ${inWords(files)} ${are} there already and nothing says that devbox may write over it`
        : `skills: left out ${what}, since ${inWords(files)} ${are} there already, from ${from}`
    );
  });

const sayAllTaken = (group: RepoRefs, { taken }: Pick<Sorted, "taken">) =>
  Effect.forEach(
    taken,
    ({ room, skill: { folder, name } }) =>
      sayTaken(
        isWhole(group)
          ? `${folder} of ${group.repo}`
          : refText({ repo: group.repo, skill: name }),
        room
      ),
    { discard: true }
  );

const addAll = ({ env }: Machine, { repo }: RepoRefs, free: Sorted["free"]) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const source = addSourceOf({ repo, refs: [] });
    const batches = Map.groupBy(free, ({ agents }) => agents.join(" "));

    const put = yield* Effect.forEach(batches.values(), (batch) =>
      Effect.gen(function* () {
        const names = batch.map(({ skill }) => skill.name);

        const argv = skillsAddArgs(
          { repo: source.repo, skills: names },
          batch[0]?.agents ?? []
        );

        const { code } = yield* inBox((cwd) =>
          host.run(argv, { cwd, env, inherit: true })
        );

        return code === 0 ? names : [];
      })
    );

    return new Set(put.flat());
  });

interface Done {
  readonly there: readonly SkillRef[];
  readonly failed: readonly SkillRef[];
  readonly fresh: string | null;
  readonly left: Left | null;
}

const failedAll = ({ refs }: RepoRefs) =>
  ({ failed: refs, fresh: null, left: null, there: [] }) satisfies Done;

const refsAmong = ({ refs }: RepoRefs, some: readonly Skill[]) =>
  refs.filter(({ skill }) => some.some(({ name }) => name === skill));

const roomForHeld = (
  { agents }: Machine,
  room: (folder: string) => Room,
  names: Option.Option<RepoNames>
) => {
  const mayBeHalf = wasKilled(names);

  return ({ folder, hash }: RepoSkill) => {
    const now = room(folder);

    const isOwnHalf =
      mayBeHalf &&
      Room.$is("Taken")(now) &&
      now.from === null &&
      isHalfOf(hash, now.files);

    return isOwnHalf ? Room.Free({ agents }) : now;
  };
};

const putAll = (
  machine: Machine,
  group: RepoRefs,
  names: Option.Option<RepoNames>,
  free: Sorted["free"]
) =>
  Effect.gen(function* () {
    if (free.length === 0 && !wasKilled(names)) {
      return true;
    }

    const began = yield* beforeAdding(machine, group, names);
    const added = yield* addAll(machine, group, free);
    const { room } = roomsFor(machine, group, names);

    const isIn = free.every(
      ({ skill }) =>
        added.has(skill.name) && Room.$is("Here")(room(skill.folder, true))
    );

    if (!isIn) {
      return false;
    }

    if (Option.isSome(began)) {
      const put = free.map(({ skill }) => skill.name);
      yield* afterAdding(machine, group, began.value, put);
    }

    return true;
  });

const addWhole = (
  machine: Machine,
  group: RepoRefs,
  names: Option.Option<RepoNames>
) =>
  Effect.gen(function* () {
    const { repo } = group;
    const { mustFetch, room, skills } = roomsFor(machine, group, names);
    const known = sorted(skills, ({ folder }) => room(folder));

    if (!mustFetch && known.free.length === 0) {
      yield* sayAllTaken(group, known);

      return { failed: [], fresh: null, left: null, there: group.refs };
    }

    const held = yield* skillsInRepo(repo, machine.env);

    if (Result.isFailure(held)) {
      const out = yield* Output;
      yield* out.warn(`skills: cannot see what ${repo} holds: ${held.failure}`);

      return failedAll(group);
    }

    const now = sorted(held.success, roomForHeld(machine, room, names));
    yield* sayAllTaken(group, now);

    if (!(yield* putAll(machine, group, names, now.free))) {
      return failedAll(group);
    }

    const holds = new Set(held.success.map(({ folder }) => folder));
    const before = machine.leftOut.get(repo.toLowerCase()) ?? NOTHING_LEFT;

    const looked = new Set([
      ...before.gone,
      ...known.free.map(({ skill }) => skill.folder),
    ]);

    const some = now.free.map(({ skill }) => skill.folder);

    const what =
      some.length === holds.size ? repo : `${inWords(some)} of ${repo}`;

    return {
      failed: [],
      fresh: some.length === 0 ? null : what,
      left: {
        gone: [...looked].filter((folder) => !holds.has(folder)),
        taken: now.taken.map(({ skill }) => skill.folder),
      },
      there: group.refs,
    } satisfies Done;
  });

const addSingles = (
  machine: Machine,
  group: RepoRefs,
  names: Option.Option<RepoNames>
) =>
  Effect.gen(function* () {
    const { room, skills } = roomsFor(machine, group, names);
    const now = sorted(skills, ({ folder }) => room(folder));
    yield* sayAllTaken(group, now);

    const added = yield* addAll(machine, group, now.free);
    const after = roomsFor(machine, group, names);
    const some = now.free.map(({ skill }) => skill);

    const isIn = ({ folder, name }: Skill) =>
      added.has(name) && Room.$is("Here")(after.room(folder, true));

    const fresh = refsAmong(group, some.filter(isIn));

    const taken = refsAmong(
      group,
      now.taken.map(({ skill }) => skill)
    );

    const failed = refsAmong(
      group,
      some.filter((skill) => !isIn(skill))
    );

    return {
      failed,
      fresh: fresh.length === 0 ? null : inWords(fresh.map(refText)),
      left: null,
      there: group.refs.filter(
        (ref) => !failed.includes(ref) && !taken.includes(ref)
      ),
    } satisfies Done;
  });

const addGroup = (machine: Machine, group: RepoRefs) =>
  Effect.gen(function* () {
    const names = yield* repoNames(machine.data, group.repo);

    return yield* isWhole(group)
      ? addWhole(machine, group, names)
      : addSingles(machine, group, names);
  }).pipe(Effect.orElseSucceed(() => failedAll(group)));

const lookAt = (machine: Machine, group: RepoRefs) =>
  Effect.gen(function* () {
    const names = yield* repoNames(machine.data, group.repo);
    const { mustFetch, room, skills } = roomsFor(machine, group, names);
    const now = sorted(skills, ({ folder }) => room(folder));

    const missing = refsAmong(
      group,
      [...now.free, ...now.taken].map(({ skill }) => skill)
    );

    return {
      group,
      now,
      isDone: !mustFetch && now.free.length === 0,
      there: mustFetch
        ? []
        : group.refs.filter((ref) => !missing.includes(ref)),
    };
  });

/**
 * Puts each chosen skill where the chosen agents that take skills read it, as far as it is not there.
 * The folders say what is there, by the rules of the hub's list, so a skill that somebody deleted comes
 * back, and a run that finds them all runs no `npx skills`. Where nothing can say which repo a skill is
 * from, what `skillsAddedFile` says devbox put there counts, so such a machine is not set up again on
 * every run.
 *
 * It writes over no skill that is not of the repo, since `npx skills add --yes` asks nobody. For a whole
 * repo it first looks at what the repo holds, and names only the skills that are free. What it leaves
 * out it says, and tries once the name is free.
 *
 * Each repo is a run of its own, so one that fails leaves the rest added, and the next start tries it
 * again. A chosen ref that is written down stays so while it is chosen, since the links in the other
 * Claude homes go by it. While another process sets the machine up it adds nothing, so two `npx skills add` never write
 * the agents' skills at once. A ref no longer chosen leaves the file even then. For a whole repo it
 * writes down which skills it put there, so that a later removal leaves what a person added from the
 * same repo. Returns how many repos it added from.
 */
export const installSkills = (
  data: string,
  home: string,
  env: Record<string, string>,
  agents: readonly string[],
  refs: SkillRefs
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (refs.length === 0) {
      yield* Effect.forEach(
        [skillsAddedFile(data), leftOutFile(data)],
        (file) => fs.remove(file, { force: true }).pipe(Effect.ignore)
      );

      return 0;
    }

    if (agents.length === 0) {
      yield* out.log("skills: no chosen agent takes skills");

      return 0;
    }

    const machine = {
      agents,
      data,
      env,
      home,
      added: (yield* readAddedSkills(data)).refs,
      homes: yield* claudeHomesHere(home),
      leftOut: yield* readLeftOut(data),
    } satisfies Machine;

    const groups = byRepo(refs);

    const record = (there: readonly SkillRef[]) =>
      writeAddedSkills(
        data,
        agents.join(","),
        refs.filter((ref) => there.includes(ref) || covers(machine.added, ref))
      );

    const looks = yield* Effect.forEach(groups, (group) =>
      lookAt(machine, group)
    );

    const there = looks.flatMap((look) => look.there);

    if (looks.every(({ isDone }) => isDone)) {
      yield* Effect.forEach(looks, ({ group, now }) => sayAllTaken(group, now));
      yield* record(there);
      yield* out.log("skills: up to date");

      return 0;
    }

    const busy = yield* claimSetup(data);

    if (Option.isSome(busy)) {
      yield* record(there);
      yield* out.note(
        `skipped adding skills: process ${busy.value} is still setting this machine up and adds the ones it started with. If one is still missing once it is done, run devbox up again`
      );

      return 0;
    }

    const done = yield* Effect.forEach(groups, (group) =>
      Effect.map(addGroup(machine, group), (did) => ({ ...did, group }))
    );

    yield* record(done.flatMap((did) => did.there));

    yield* writeLeftOut(
      data,
      new Map(
        done.flatMap(({ group, left }) => {
          const key = group.repo.toLowerCase();

          return isWhole(group)
            ? [[key, left ?? machine.leftOut.get(key) ?? NOTHING_LEFT] as const]
            : [];
        })
      )
    );

    const fresh = done.flatMap((did) => did.fresh ?? []);
    const failed = done.flatMap((did) => did.failed);

    if (fresh.length > 0) {
      yield* out.log(
        `skills: added ${inWords(fresh)} for ${agents.join(", ")}`
      );
    }

    if (failed.length > 0) {
      yield* out.warn(
        `skills: ${inWords(failed.map(refText))} did not install, trying again on the next start`
      );
    }

    return fresh.length;
  });

/**
 * `choice` without each skill, chosen by its own name and new here, whose name something else on the
 * machine has. It goes before anything writes the choice down, so that dropping it later cannot take
 * the other one off. One of devbox's own that this choice takes off is not in the way. `hadBefore` is
 * what the machine chose before.
 */
export const withoutTaken = (
  { data, setup }: Pick<ServeConfig, "data" | "setup">,
  home: string,
  agents: readonly string[],
  choice: SkillChoice,
  hadBefore: SkillRefs
) =>
  Effect.gen(function* () {
    if (!setup) {
      return choice;
    }

    const had = [...hadBefore, ...(yield* installedSkills(data, hadBefore))];

    const wholes = new Map(
      yield* Effect.forEach(
        had.filter(({ skill }) => skill === null),
        ({ repo }) =>
          Effect.map(
            repoNames(data, repo),
            (names) => [repo.toLowerCase(), names] as const
          )
      )
    );

    const isDevboxs = (repo: string, name: string) =>
      had.some((ref) => sameRef(ref, { repo, skill: name })) ||
      Option.match(wholes.get(repo.toLowerCase()) ?? Option.none(), {
        onNone: () => wholes.has(repo.toLowerCase()),
        onSome: ({ added }) => added.includes(name),
      });

    const homes = yield* claudeHomesHere(home);
    const { roomOf } = skillRooms({ data, home, homes }, agents);

    const taken = choice.refs.flatMap((ref) => {
      const { repo, skill } = ref;

      if (skill === null || isDevboxs(repo, skill)) {
        return [];
      }

      const { folder } = skillNamed(skill);
      const room = roomOf({ folder, repo, isPut: false });

      if (!Room.$is("Taken")(room)) {
        return [];
      }

      const isLeaving =
        room.from !== null &&
        isDevboxs(room.from, skill) &&
        !covers(choice.refs, { repo: room.from, skill });

      return isLeaving ? [] : [{ ref, room }];
    });

    yield* Effect.forEach(
      taken,
      ({ ref, room }) => sayTaken(refText(ref), room),
      { discard: true }
    );

    const refused = taken.map(({ ref }) => ref);

    const left: SkillChoice = {
      ...choice,
      dropped: normalizeRefs([...choice.dropped, ...refused]),
      refs: normalizeRefs(choice.refs.filter((ref) => !refused.includes(ref))),
    };

    return left;
  });

/**
 * The agents an app's own skill may go to: none where something else on the machine has its name.
 */
export const agentsForSkill = (
  { data, home }: { readonly data: string; readonly home: string },
  agents: readonly string[],
  { repo, skill }: { readonly repo: string; readonly skill: string }
) =>
  Effect.gen(function* () {
    const homes = yield* claudeHomesHere(home);
    const { roomOf } = skillRooms({ data, home, homes }, agents);
    const room = roomOf({ ...skillNamed(skill), isPut: false, repo });

    if (!Room.$is("Taken")(room)) {
      return agents;
    }

    yield* sayTaken(refText({ repo, skill }), room);

    return [];
  });

/**
 * Adds the chosen skills when T3 did not start. A T3 that starts runs the setup, which adds them;
 * one that keeps running would wait for its next start. Returns how many repos it added from.
 */
export const installAddedSkills = (
  config: Pick<ServeConfig, "data" | "setup">,
  home: string,
  agents: readonly string[],
  chosen: SkillRefs,
  started: boolean
) =>
  !config.setup || started
    ? Effect.succeed(0)
    : whileSettingUp(
        config.data,
        installSkills(
          config.data,
          home,
          processEnv(config.data),
          agents,
          chosen
        )
      );
