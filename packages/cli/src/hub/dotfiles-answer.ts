import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import {
  hashOf,
  manifestOf,
  manifestText,
  MAX_HUB_BYTES,
  MAX_SETS,
  nameTrouble,
  readManifest,
  secretsIn,
  setTroubles,
  troubleText,
  whatTrouble,
} from "@devbox/machine/dotfiles.ts";
import type {
  DotFile,
  DotLists,
  DotSet,
  Manifest,
  Trouble,
} from "@devbox/machine/dotfiles.ts";
import { skillRefOf } from "@devbox/machine/fields.ts";
import { isListedTool } from "@devbox/machine/tool-list.ts";
import { readTool } from "@devbox/machine/tool-read.ts";
import { Effect, Option, Result } from "effect";

import {
  DEVBOX_DOTFILES,
  DEVBOX_SET,
  DEVBOX_VERSION,
} from "./devbox-dotfiles.ts";
import { NO_SET, NO_VERSION } from "./dotfiles-ask.ts";
import type {
  Adding,
  Changing,
  DotfilesAsk,
  DotfilesChange,
} from "./dotfiles-ask.ts";
import { movedLists, NO_LISTS } from "./dotfiles-move.ts";
import { fileName, newSetId, versionName } from "./dotfiles-store.ts";
import type {
  Coded,
  Dotfiles,
  Listed,
  NotKept,
  Saving,
  VersionRow,
} from "./dotfiles-store.ts";
import { json, refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import { stillOwner } from "./people.ts";
import type { People } from "./people.ts";
import { loginOf, recorded, writtenDown } from "./record.ts";
import type { Asker, Change, RecordBook, Written } from "./record.ts";
import { leastFor } from "./roles.ts";
import { NO_STORE_KEY } from "./sealed.ts";
import type { Sealer } from "./sealed.ts";

const READ_ONLY = refuse(
  409,
  "These dotfiles come with devbox. Copy them into dotfiles of your own to change them."
);

export interface DotfilesAsking {
  readonly dotfiles: Dotfiles;
  readonly record: RecordBook;
  readonly people: People;
  readonly by: Option.Option<Asker>;
  readonly now: () => number;
  /** The hub's public key, as a machine keeps it beside the set, or null where it has none. */
  readonly key: string | null;
  /** Every machine the hub lists, which say what dotfiles they have. */
  readonly machines: () => readonly Listed[];
}

const NOT_ANSWERED = refuse(
  503,
  "The hub could not read or save its dotfiles. Its disk may be full."
);

const NOT_OPENED = refuse(
  503,
  "The hub can no longer read these dotfiles. Its HUB_STORE_KEY may be another one than the one that sealed them."
);

const NO_LONGER = refuse(
  403,
  "You are no longer an owner of this hub, so it changed nothing."
);

const SPENT = refuse(
  403,
  "That code is spent, expired or unknown. Make a new one on the page."
);

const NOT_KEPT: Readonly<Record<Exclude<NotKept, "newer">, Reply>> = {
  gone: NO_SET,
  "name-taken": refuse(
    409,
    "This hub has dotfiles with that name already. Pick another name."
  ),
  "too-many-sets": refuse(
    409,
    `This hub keeps ${MAX_SETS} sets of dotfiles at most. Remove one first.`
  ),
  "hub-full": refuse(
    409,
    `The files of all dotfiles on this hub may take ${MAX_HUB_BYTES / 1024 / 1024} MB. Remove a set first.`
  ),
  "file-gone": refuse(
    409,
    "The hub no longer has a file this save names by its hash. Send what each file says."
  ),
};

const replied = <R>(run: Effect.Effect<Reply, Reply, R>) =>
  run.pipe(Effect.catch(Effect.succeed));

const using = <A>(run: () => A) =>
  Effect.try({ catch: () => NOT_ANSWERED, try: run });

const sealerOf = ({ dotfiles }: DotfilesAsking) =>
  Option.match(dotfiles.sealer, {
    onNone: () => Effect.fail(refuse(503, NO_STORE_KEY)),
    onSome: (sealer) => Effect.succeed(sealer),
  });

const opened = (sealer: Sealer, name: string, sealed: string) =>
  Effect.flatMap(
    Effect.promise(async () => await sealer.open(name, sealed)),
    Option.match({
      onNone: () => Effect.fail(NOT_OPENED),
      onSome: (text) => Effect.succeed(text),
    })
  );

const textsOf = (
  sealer: Sealer,
  hashes: readonly string[],
  { dotfiles }: DotfilesAsking
) =>
  Effect.gen(function* () {
    const held = yield* using(() => dotfiles.files(hashes));

    const texts = yield* Effect.forEach(held, ({ sha256: hash, text }) =>
      Effect.map(
        opened(sealer, fileName(hash), text),
        (said) => [hash, said] as const
      )
    );

    return new Map(texts);
  });

const setIn = ({ files, ...lists }: Manifest, texts: Map<string, string>) =>
  Effect.map(
    Effect.forEach(files, ({ path, runs, sha256: hash }) => {
      const text = texts.get(hash);

      return text === undefined
        ? Effect.fail(NOT_OPENED)
        : Effect.succeed({ path, runs, text } satisfies DotFile);
    }),
    (all) => ({ ...lists, files: all }) satisfies DotSet
  );

const shownVersion = ({ at, bytes, by, files, hash, n, what }: VersionRow) => ({
  n,
  hash,
  by,
  what,
  files,
  bytes,
  at: new Date(at).toISOString(),
});

interface ReadVersion {
  readonly name: string;
  readonly version: ReturnType<typeof shownVersion> | typeof DEVBOX_VERSION;
  readonly set: DotSet;
}

const readVersion = (
  id: string,
  n: number,
  asking: DotfilesAsking,
  machine: string | null = null
) =>
  Effect.gen(function* () {
    if (id === DEVBOX_SET) {
      return n === DEVBOX_VERSION.n
        ? ({
            name: DEVBOX_SET,
            version: DEVBOX_VERSION,
            set: DEVBOX_DOTFILES,
          } satisfies ReadVersion)
        : yield* Effect.fail(NO_VERSION);
    }

    const { dotfiles } = asking;
    const sealer = yield* sealerOf(asking);
    const sets = yield* using(dotfiles.sets);
    const name = sets.find((set) => set.id === id)?.name;
    const version = yield* using(() => dotfiles.version(id, n));
    const sealed = yield* using(() => dotfiles.manifest(id, n));

    if (name === undefined) {
      return yield* Effect.fail(NO_SET);
    }

    if (Option.isNone(version) || Option.isNone(sealed)) {
      return yield* Effect.fail(NO_VERSION);
    }

    const manifest = readManifest(
      yield* opened(sealer, versionName(id, n), sealed.value)
    );

    if (manifest === null) {
      return yield* Effect.fail(NOT_OPENED);
    }

    const texts = yield* textsOf(
      sealer,
      manifest.files.map((file) => file.sha256),
      asking
    );

    const { files } = yield* setIn(manifest, texts);
    const lists = yield* using(() => dotfiles.setups.lists(id, machine));

    return {
      name,
      version: shownVersion(version.value),
      set: { ...lists, files },
    } satisfies ReadVersion;
  });

const wholeSet = ({ files, ...lists }: DotSet) => ({
  ...lists,
  files: files.map((file) => ({ ...file })),
});

const reading = (id: string, n: number, asking: DotfilesAsking) =>
  Effect.map(readVersion(id, n, asking), ({ name, set, version }) =>
    json(200, { id, name, ...version, ...wholeSet(set) })
  );

const listing = ({ dotfiles, key, machines, now }: DotfilesAsking) =>
  using(() => {
    dotfiles.heard(machines(), key, now());
    const versions = dotfiles.versions();

    const own = dotfiles.sets().flatMap(({ id, name }) => {
      const kept = versions.flatMap((version) =>
        version.set === id ? [shownVersion(version)] : []
      );

      return kept.length === 0
        ? []
        : [{ id, name, kind: "own", versions: kept }];
    });

    return json(200, {
      canSave: Option.isSome(dotfiles.sealer),
      sets: [
        ...own,
        {
          id: DEVBOX_SET,
          name: DEVBOX_SET,
          kind: "devbox",
          versions: [DEVBOX_VERSION],
        },
      ],
      machines: dotfiles
        .machines()
        .map(({ at, given, hash, machine, set }) => ({
          set,
          hash,
          given,
          name: machine,
          at: new Date(at).toISOString(),
        })),
    });
  });

const NOT_ONE_SKILL = "one of its skills is not owner/repo or owner/repo@skill";

const known = (ids: readonly string[], all: readonly string[]) =>
  ids.every((id) => all.includes(id));

const listTroubles = ({ agents, skills, tools }: DotSet) => {
  const why = [
    known(agents, AGENT_IDS) ? [] : ["one of its agents is none devbox knows"],
    tools.every((id) => Result.isSuccess(readTool(id)))
      ? []
      : ["one of its tools has a name no machine takes"],
    skills.every((ref) => Result.isSuccess(skillRefOf(ref)))
      ? []
      : [NOT_ONE_SKILL],
  ].flat();

  return why.map(troubleOf);
};

const troubleOf = (why: string) =>
  ({ why, path: null, line: null }) satisfies Trouble;

const NOT_FIT = 422;

const troublesIn = (set: DotSet, name: string | undefined, what: string) => {
  const said = [
    name === undefined ? null : nameTrouble(name),
    whatTrouble(what),
  ].flatMap((why) => (why === null ? [] : [troubleOf(why)]));

  return [
    ...said,
    ...setTroubles(set),
    ...listTroubles(set),
  ] satisfies readonly Trouble[];
};

const notFit = (troubles: readonly Trouble[]) => {
  const [first] = troubles;

  return first === undefined
    ? Effect.void
    : Effect.fail(
        json(NOT_FIT, {
          troubles: troubles.map((trouble) => ({ ...trouble })),
          error: `Nothing was saved. ${troubleText(first)}.`,
        })
      );
};

const askedAbout = (
  { files }: DotSet,
  { notSecret = [] }: Adding | Changing,
  before: DotSet | null
) => {
  const secrets = files.flatMap(({ path, text }) =>
    secretsIn(text, before?.files.find((file) => file.path === path)?.text)
      .filter(
        ({ line }) =>
          !notSecret.some((each) => each.path === path && each.line === line)
      )
      .map(({ kind, line }) => ({ path, line, kind }))
  );

  const [first] = secrets;

  if (first === undefined) {
    return Effect.void;
  }

  const why = `it looks like ${first.kind}`;

  return Effect.fail(
    json(NOT_FIT, {
      secrets,
      error: `Nothing was saved. ${troubleText({ ...first, why })}. Take it out, or say that it is not a secret.`,
    })
  );
};

const wholeOf = (
  { files }: Adding | Changing,
  lists: DotLists,
  sealer: Sealer,
  asking: DotfilesAsking
) =>
  Effect.gen(function* () {
    const texts = yield* textsOf(
      sealer,
      files.flatMap((file) => ("sha256" in file ? [file.sha256] : [])),
      asking
    );

    const whole: DotFile[] = [];

    for (const file of files) {
      const { path, runs } = file;
      const text = "text" in file ? file.text : texts.get(file.sha256);

      if (text === undefined) {
        return yield* Effect.fail(NOT_KEPT["file-gone"]);
      }

      whole.push({ path, runs, text });
    }

    return { ...lists, files: whole } satisfies DotSet;
  });

const listsIn = (asked: DotfilesChange) => {
  if (asked.ask !== "add-dotfiles" || asked.save === null) {
    return NO_LISTS;
  }

  const { agents = [], skills = [], tools = [] } = asked.save;

  return { agents, skills, tools } satisfies DotLists;
};

const newerThan = (id: string, { dotfiles }: DotfilesAsking) =>
  Effect.flatMap(
    using(() => dotfiles.newest(id)),
    Option.match({
      onNone: () => Effect.succeed(NO_SET),
      onSome: (newest) =>
        Effect.succeed(
          json(409, {
            newest: shownVersion(newest),
            error: `Nothing was saved. ${newest.by || "Somebody"} saved version ${newest.n} since you started.`,
          })
        ),
    })
  );

interface Target {
  readonly id: string;
  readonly name: string;
  readonly from: number | null;
}

const hashOfFiles = (files: DotSet["files"]) =>
  Effect.promise(
    async () => await hashOf(await manifestOf({ ...NO_LISTS, files }))
  );

const sealing = (
  { files, ...lists }: DotSet,
  { from, id, name }: Target,
  {
    before,
    by,
    save,
    sealer,
  }: {
    readonly before: DotSet | null;
    readonly by: DotfilesAsking["by"];
    readonly save: Adding | Changing;
    readonly sealer: Sealer;
  }
) =>
  Effect.gen(function* () {
    const manifest = yield* Effect.promise(
      async () => await manifestOf({ ...NO_LISTS, files })
    );

    const holds = yield* hashOfFiles(files);

    const held = before === null ? null : yield* hashOfFiles(before.files);

    const { files: rows } = manifest;
    const texts = new Map(rows.map((row, i) => [row.sha256, files[i]?.text]));

    const opens = new Set(
      save.files.flatMap((file) => ("sha256" in file ? [file.sha256] : []))
    );

    const added = yield* Effect.forEach(
      [...texts].filter(([hash]) => !opens.has(hash)),
      ([hash, text = ""]) =>
        Effect.promise(async () => ({
          sha256: hash,
          text: await sealer.seal(fileName(hash), text),
          bytes: Buffer.byteLength(text),
        }))
    );

    return {
      id,
      name,
      from,
      added,
      lists,
      hash: holds,
      isSame: held === holds,
      what: save.what,
      by: loginOf(by),
      manifest: yield* Effect.promise(
        async () =>
          await sealer.seal(
            versionName(id, (from ?? 0) + 1),
            manifestText(manifest)
          )
      ),
      files: rows.map((row) => row.sha256),
      bytes: rows.reduce((sum, { bytes }) => sum + bytes, 0),
    } satisfies Saving;
  });

const targetOf = (
  asked: Extract<DotfilesChange, { readonly save: Adding | Changing | null }>,
  { dotfiles }: DotfilesAsking
) => {
  if (asked.ask === "add-dotfiles") {
    return Effect.succeed({
      id: newSetId(),
      name: asked.save?.name ?? "",
      from: null,
    } satisfies Target);
  }

  const { id, save } = asked;

  if (id === DEVBOX_SET) {
    return Effect.fail(READ_ONLY);
  }

  return Effect.flatMap(using(dotfiles.sets), (sets) => {
    const held = sets.find((set) => set.id === id);

    return held === undefined
      ? Effect.fail(NO_SET)
      : Effect.succeed({
          id,
          name: save?.name ?? held.name,
          from: save?.from ?? null,
        } satisfies Target);
  });
};

const saving = (
  asked: Extract<DotfilesChange, { readonly save: Adding | Changing | null }>,
  asking: DotfilesAsking
) =>
  Effect.gen(function* () {
    const { save } = asked;

    if (save === null) {
      return yield* Effect.fail(NO_LONGER);
    }

    const { by, dotfiles, key, machines, now, people } = asking;
    const sealer = yield* sealerOf(asking);
    const target = yield* targetOf(asked, asking);
    const { from, id, name } = target;

    if (from !== null) {
      const newest = yield* using(() => dotfiles.newest(id));

      if (Option.exists(newest, ({ n }) => n !== from)) {
        return yield* newerThan(id, asking);
      }
    }

    const set = yield* wholeOf(save, listsIn(asked), sealer, asking);
    yield* notFit(troublesIn(set, name, save.what));

    const before =
      from === null || from === 0
        ? null
        : yield* Effect.map(readVersion(id, from, asking), (read) => read.set);

    yield* askedAbout(set, save, before);

    const sealed = yield* sealing(set, target, {
      before,
      by,
      save,
      sealer,
    });

    const why = yield* using(() => {
      if (Option.isNone(stillOwner(by, people))) {
        return "no-longer";
      }

      dotfiles.heard(machines(), key, now());

      return dotfiles.keep(sealed, now());
    });

    if (why === "no-longer") {
      return yield* Effect.fail(NO_LONGER);
    }

    if (why === "newer") {
      return yield* newerThan(id, asking);
    }

    if (why !== null) {
      return yield* Effect.fail(NOT_KEPT[why]);
    }

    const kept = yield* using(() => dotfiles.newest(id));

    return json(from === null ? 201 : 200, {
      id,
      name,
      version: Option.getOrNull(Option.map(kept, shownVersion)),
    });
  });

const removing = (id: string, { by, dotfiles, people }: DotfilesAsking) =>
  Effect.gen(function* () {
    if (id === DEVBOX_SET) {
      return yield* Effect.fail(READ_ONLY);
    }

    if (Option.isNone(stillOwner(by, people))) {
      return yield* Effect.fail(NO_LONGER);
    }

    return (yield* using(() => dotfiles.remove(id)))
      ? json(200, { id })
      : NO_SET;
  });

const coding = (id: string, n: number, asking: DotfilesAsking) =>
  Effect.gen(function* () {
    const { by, dotfiles, now, people } = asking;
    const owner = stillOwner(by, people);

    if (Option.isNone(owner)) {
      return yield* Effect.fail(NO_LONGER);
    }

    yield* readVersion(id, n, asking);

    const { code, expiresAt } = yield* using(() =>
      dotfiles.code({ n, set: id, by: owner.value, login: loginOf(by) }, now())
    );

    return json(201, {
      id,
      n,
      code,
      expiresAt: new Date(expiresAt).toISOString(),
    });
  });

const nameOf = (id: string, { dotfiles }: DotfilesAsking) =>
  id === DEVBOX_SET
    ? DEVBOX_SET
    : Option.getOrUndefined(
        Option.flatMap(Option.liftThrowable(dotfiles.sets)(), (sets) =>
          Option.fromNullishOr(sets.find((set) => set.id === id)?.name)
        )
      );

const forMachine = (
  set: DotSet,
  name: string | null,
  { machines }: DotfilesAsking
) => {
  const machine = machines().find(
    (each) => each.name.toLowerCase() === name?.toLowerCase()
  );

  return machine === undefined || machine.chosen?.anyTool === true
    ? set
    : ({ ...set, tools: set.tools.filter(isListedTool) } satisfies DotSet);
};

const given = (
  { n, set: id }: Coded,
  machine: string | null,
  asking: DotfilesAsking
) =>
  Effect.gen(function* () {
    const { dotfiles, key, now } = asking;
    const { name, set: whole } = yield* readVersion(id, n, asking, machine);
    const set = forMachine(whole, machine, asking);

    const hash = yield* Effect.promise(
      async () => await hashOf(await manifestOf(set))
    );

    if (id !== DEVBOX_SET) {
      yield* using(() => {
        dotfiles.gave(id, hash, n, now());
      });
    }

    return json(200, { id, name, n, hash, hub: key, ...wholeSet(set) });
  });

const taking = (
  { code, machine }: Extract<DotfilesAsk, { readonly ask: "take-dotfiles" }>,
  asking: DotfilesAsking
) =>
  Effect.gen(function* () {
    const { dotfiles, now, record } = asking;
    const coded = yield* using(() => dotfiles.spend(code, now()));

    if (Option.isNone(coded)) {
      return yield* Effect.fail(SPENT);
    }

    const { by, login, n, set } = coded.value;

    const taken: Written["about"] = {
      dotfiles: nameOf(set, asking) ?? set,
      version: String(n),
    };

    return yield* writtenDown(
      record,
      {
        now,
        by: { login, kind: "person", id: by },
        change: {
          action: "take-dotfiles",
          machine: null,
          about: machine === undefined ? taken : { ...taken, on: machine },
        },
      },
      replied(given(coded.value, machine ?? null, asking))
    );
  });

const changeOf = (asked: DotfilesChange, asking: DotfilesAsking) => {
  let about: Change["about"] = {};

  if (asked.ask === "add-dotfiles") {
    const name = asked.save?.name ?? "";
    about = nameTrouble(name) === null ? { dotfiles: name } : {};
  } else {
    about = { dotfiles: nameOf(asked.id, asking) ?? asked.id };
  }

  if (asked.ask === "save-dotfiles" && asked.save !== null) {
    about = { ...about, version: String(asked.save.from + 1) };
  } else if (asked.ask === "code-for-dotfiles") {
    about = { ...about, version: String(asked.n) };
  }

  return { about, action: asked.ask, machine: null } satisfies Change;
};

const changing = (asked: DotfilesChange, asking: DotfilesAsking) => {
  if (asked.ask === "remove-dotfiles") {
    return removing(asked.id, asking);
  }

  return asked.ask === "code-for-dotfiles"
    ? coding(asked.id, asked.n, asking)
    : saving(asked, asking);
};

const answering = (asked: DotfilesAsk, asking: DotfilesAsking) => {
  const { by, now, record } = asking;

  if (asked.ask === "dotfiles") {
    return listing(asking);
  }

  if (asked.ask === "take-dotfiles") {
    return taking(asked, asking);
  }

  if (asked.ask === "read-dotfiles") {
    return recorded(
      record,
      {
        by,
        now,
        asked: { least: leastFor(asked.ask), change: Option.none() },
      },
      replied(reading(asked.id, asked.n, asking))
    );
  }

  const change = changeOf(asked, asking);

  return recorded(
    record,
    {
      by,
      now,
      asked: { least: leastFor(asked.ask), change: Option.some(change) },
    },
    replied(changing(asked, asking))
  );
};

/**
 * Answers what `dotfilesAsk` and `takeDotfilesAsk` read. A save, a code and a machine that takes a
 * version go in the hub's record by the name of the set, and nothing a file says ever does.
 */
export const answerDotfiles = (asked: DotfilesAsk, asking: DotfilesAsking) =>
  replied(
    Effect.andThen(
      Effect.mapError(movedLists(asking.dotfiles), () => NOT_ANSWERED),
      answering(asked, asking)
    )
  );
