import { z } from "zod";

import { AGENTS } from "@/lib/recipe";
import { skillRefOf } from "@/lib/skills";

import {
  hashOf,
  isSameName,
  manifestOf,
  MAX_HUB_BYTES,
  MAX_SETS,
  MAX_VERSIONS,
  nameTrouble,
  secretsIn,
  setTroubles,
  sha256,
  troubleText,
  whatTrouble,
} from "../../../packages/machine/src/dotfiles";
import type {
  DotFile,
  DotLists,
  DotSet,
  Trouble,
} from "../../../packages/machine/src/dotfiles";
import { notATool } from "../../../packages/machine/src/tool-id";
import { datasetOf } from "./datasets";
import type { Dataset } from "./datasets";
import { DEVBOX_SET, versionOf } from "./dotfiles-sets";
import type { Has, Version } from "./dotfiles-sets";
import type { FakeMachine, Snapshot } from "./fake-hub";
import { refuse } from "./refuse";
import { isShared, listsIn, noted, putShelf, rowsOf, shelfIn } from "./shelves";
import type { Kept, Shelved } from "./shelves";
import { hasStoreKey, NO_STORE_KEY } from "./store-key";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_CONFLICT = 409;
const HTTP_NOT_FIT = 422;
const HTTP_UNAVAILABLE = 503;

const HUB_KEY = "made-up-key-of-the-hub-0000000000000000000A";
const CODE_MS = 10 * 60 * 1000;

interface Coded {
  readonly dataset: Dataset;
  readonly expiresAt: number;
  readonly id: string;
  readonly n: number;
}

const codes = new Map<string, Coded>();

const words = z.array(z.string());

const addingSchema = z.object({
  agents: words.optional(),
  files: z.array(
    z.union([
      z.object({ path: z.string(), runs: z.boolean(), text: z.string() }),
      z.object({
        path: z.string(),
        runs: z.boolean(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/u),
      }),
    ])
  ),
  name: z.string(),
  notSecret: z
    .array(z.object({ line: z.number(), path: z.string() }))
    .optional(),
  skills: words.optional(),
  tools: words.optional(),
  what: z.string(),
});

const changingSchema = addingSchema.extend({
  from: z.number().int().min(0).max(1_000_000),
  name: z.string().optional(),
});

const takingSchema = z.object({
  code: z.string(),
  machine: z.string().optional(),
});

type Adding = z.infer<typeof addingSchema>;

type Changing = z.infer<typeof changingSchema>;

const FILE =
  '{"path": "<path under home>", "runs": <true or false>, "text": "<what it says>"}';

const SAVE = `"what": "<what changed>", "files": [<${FILE}, or "sha256" of one the hub has in place of "text">], "agents": [], "skills": [], "tools": []`;

const NO_SET = "This hub has no dotfiles with that id.";

const NO_VERSION =
  "Those dotfiles have no such version. The hub keeps the newest 50, and those a machine has.";

const READ_ONLY =
  "These dotfiles come with devbox. Copy them into dotfiles of your own to change them.";

const SPENT =
  "That code is spent, expired or unknown. Make a new one on the page.";

const FILE_GONE =
  "The hub no longer has a file this save names by its hash. Send what each file says.";

const shownVersion = ({ at, bytes, by, hash, n, set, what }: Version) => ({
  at,
  by,
  bytes,
  hash,
  n,
  what,
  files: set.files.length,
});

const bodyOf = async (request: Request) => {
  try {
    const sent: unknown = await request.json();

    return sent;
  } catch {
    return null;
  }
};

const versionIn = (sets: readonly Kept[], id: string, n: string) => {
  const held = [...sets, DEVBOX_SET].find((set) => set.id === id);

  if (held === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_SET);
  }

  const version = held.versions.find((each) => String(each.n) === n);

  return version === undefined
    ? refuse(HTTP_NOT_FOUND, NO_VERSION)
    : { held, version };
};

const NO_LISTS = { agents: [], skills: [], tools: [] } satisfies DotLists;

const givenOf = (
  named: Kept,
  { set }: Version,
  machine: string | null = null
) => ({ ...listsIn(named, machine), files: set.files }) satisfies DotSet;

const wholeOf = async (
  { files, ...body }: Adding | Changing,
  sets: readonly Kept[]
) => {
  const {
    agents = [],
    skills = [],
    tools = [],
  } = "from" in body ? NO_LISTS : body;

  const wanted = new Set(
    files.flatMap((file) => ("sha256" in file ? [file.sha256] : []))
  );

  const kept = new Set(
    wanted.size === 0
      ? []
      : sets.flatMap(({ versions }) =>
          versions.flatMap(({ set }) => set.files.map(({ text }) => text))
        )
  );

  const texts = new Map(
    await Promise.all(
      [...kept].map(async (text) => [await sha256(text), text] as const)
    )
  );

  const whole = files.flatMap(({ path, runs, ...file }) => {
    const text = "text" in file ? file.text : texts.get(file.sha256);

    return text === undefined ? [] : [{ path, runs, text } satisfies DotFile];
  });

  return whole.length === files.length
    ? ({ agents, skills, tools, files: whole } satisfies DotSet)
    : null;
};

const AGENT_IDS = new Set<string>(AGENTS.map(({ id }) => id));

const about = (isFine: boolean, why: string | null) =>
  isFine || why === null
    ? []
    : [{ why, line: null, path: null } satisfies Trouble];

const troublesIn = (set: DotSet, name: string, what: string) => [
  ...about(false, nameTrouble(name)),
  ...about(false, whatTrouble(what)),
  ...setTroubles(set),
  ...about(
    set.agents.every((id) => AGENT_IDS.has(id)),
    "one of its agents is none devbox knows"
  ),
  ...about(
    set.tools.every((id) => notATool(id) === undefined),
    "one of its tools has a name no machine takes"
  ),
  ...about(
    set.skills.every((ref) => skillRefOf(ref) !== null),
    "one of its skills is not owner/repo or owner/repo@skill"
  ),
];

const secretsAsked = (
  { files }: DotSet,
  { notSecret = [] }: Adding | Changing,
  before: Version | undefined
) =>
  files.flatMap(({ path, text }) =>
    secretsIn(
      text,
      before?.set.files.find((file) => file.path === path)?.text
    ).flatMap(({ kind, line }) =>
      notSecret.some((each) => each.path === path && each.line === line)
        ? []
        : [{ path, kind, line }]
    )
  );

const notFit = (set: DotSet, body: Adding | Changing, was: Kept | null) => {
  const name = body.name ?? was?.name ?? "";
  const troubles = troublesIn(set, name, body.what);
  const [trouble] = troubles;

  if (trouble !== undefined) {
    return Response.json(
      { error: `Nothing was saved. ${troubleText(trouble)}.`, troubles },
      { status: HTTP_NOT_FIT }
    );
  }

  const secrets = secretsAsked(set, body, was?.versions[0]);
  const [secret] = secrets;

  if (secret === undefined) {
    return null;
  }

  const said = troubleText({ ...secret, why: `it looks like ${secret.kind}` });

  return Response.json(
    {
      error: `Nothing was saved. ${said}. Take it out, or say that it is not a secret.`,
      secrets,
    },
    { status: HTTP_NOT_FIT }
  );
};

const bytesOf = (sets: readonly Kept[]) =>
  new Set(
    sets.flatMap(({ versions }) =>
      versions.flatMap(({ set }) => set.files.map(({ text }) => text))
    )
  )
    .values()
    .reduce((sum, text) => sum + Buffer.byteLength(text), 0);

const noRoom = (sets: readonly Kept[], saved: Kept, isNew: boolean) => {
  if (isNew && sets.length >= MAX_SETS) {
    return `This hub keeps ${MAX_SETS} sets of dotfiles at most. Remove one first.`;
  }

  const others = sets.filter(({ id }) => id !== saved.id);

  if (
    [...others, DEVBOX_SET].some(({ name }) => isSameName(name, saved.name))
  ) {
    return "This hub has dotfiles with that name already. Pick another name.";
  }

  return bytesOf([...others, saved]) > MAX_HUB_BYTES
    ? "The files of all dotfiles on this hub may take 64 MB. Remove a set first."
    : null;
};

const newId = () => crypto.randomUUID().replaceAll("-", "").slice(-12);

const hashOfFiles = async ({ files }: DotSet) =>
  await hashOf(await manifestOf({ ...NO_LISTS, files }));

const withVersion = async (
  was: Kept | null,
  version: Version,
  { machines }: Shelved
) => {
  const versions = was?.versions ?? [];
  const [newest] = versions;

  if (
    newest !== undefined &&
    (await hashOfFiles(newest.set)) === version.hash
  ) {
    return versions;
  }

  const had = new Set([...machines.values()].map(({ hash }) => hash));

  return [
    version,
    ...versions.filter(
      ({ hash, n }) => n > version.n - MAX_VERSIONS || had.has(hash)
    ),
  ];
};

const sentIn = async (request: Request, was: Kept | null) => {
  const sent = await bodyOf(request);

  const body =
    was === null
      ? addingSchema.safeParse(sent)
      : changingSchema.safeParse(sent);

  return (
    body.data ??
    refuse(
      HTTP_BAD_REQUEST,
      was === null
        ? `Send {"name": "<name>", ${SAVE}}.`
        : `Send {"from": <the version you started from>, ${SAVE}}, with "name" to rename them.`
    )
  );
};

const mayNot = (request: Request, was: Kept | null) => {
  if (!hasStoreKey(request)) {
    return refuse(HTTP_UNAVAILABLE, NO_STORE_KEY);
  }

  return was?.id === DEVBOX_SET.id ? refuse(HTTP_CONFLICT, READ_ONLY) : null;
};

const newerThan = (body: Adding | Changing, newest: Version | undefined) => {
  if (!("from" in body) || body.from === (newest?.n ?? 0)) {
    return null;
  }

  return newest === undefined
    ? refuse(HTTP_NOT_FOUND, NO_SET)
    : Response.json(
        {
          error: `Nothing was saved. ${newest.by ?? "Somebody"} saved version ${newest.n} since you started.`,
          newest: shownVersion(newest),
        },
        { status: HTTP_CONFLICT }
      );
};

const saved = async (
  set: DotSet,
  body: Adding | Changing,
  was: Kept | null,
  shelf: Shelved
) => {
  const { files, ...lists } = set;

  const version = await versionOf(
    { ...NO_LISTS, files },
    {
      at: new Date().toISOString(),
      by: "made-up-user",
      n: (was?.versions[0]?.n ?? 0) + 1,
      what: body.what,
    }
  );

  const name = body.name ?? was?.name ?? "";
  const versions = await withVersion(was, version, shelf);

  if (was === null) {
    return { lists, name, versions, id: newId() } satisfies Kept;
  }

  const rows = rowsOf(was);

  return {
    name,
    versions,
    id: was.id,
    setup:
      name === was.name
        ? rows
        : noted(rows, { by: "made-up-user", machines: [], what: { name } }),
  } satisfies Kept;
};

const kept = (request: Request, shelf: Shelved, made: Kept, isNew: boolean) => {
  const why = noRoom(shelf.sets, made, isNew);

  if (why !== null) {
    return refuse(HTTP_CONFLICT, why);
  }

  putShelf(datasetOf(request), {
    ...shelf,
    sets: isNew
      ? [...shelf.sets, made]
      : shelf.sets.map((each) => (each.id === made.id ? made : each)),
  });

  const { id, name, versions } = made;

  return Response.json(
    { id, name, version: versions.slice(0, 1).map(shownVersion)[0] },
    { status: isNew ? HTTP_CREATED : 200 }
  );
};

const save = async (request: Request, shelf: Shelved, was: Kept | null) => {
  const body = await sentIn(request, was);

  if (body instanceof Response) {
    return body;
  }

  const stopped =
    mayNot(request, was) ?? newerThan(body, was?.versions[0]) ?? null;

  if (stopped !== null) {
    return stopped;
  }

  const set = await wholeOf(body, shelf.sets);

  if (set === null) {
    return refuse(HTTP_CONFLICT, FILE_GONE);
  }

  return (
    notFit(set, body, was) ??
    kept(request, shelf, await saved(set, body, was, shelf), was === null)
  );
};

const listing = (request: Request, { machines, sets }: Shelved) =>
  Response.json({
    canSave: hasStoreKey(request),
    machines: [...machines]
      .map(([name, { at, hash, set, given = hash }]) => ({
        at,
        given,
        hash,
        name,
        set,
      }))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1)),
    sets: [
      ...sets.flatMap(({ id, name, versions }) =>
        versions.length === 0
          ? []
          : [{ id, name, kind: "own", versions: versions.map(shownVersion) }]
      ),
      {
        id: DEVBOX_SET.id,
        kind: "devbox",
        name: DEVBOX_SET.name,
        versions: DEVBOX_SET.versions.map(shownVersion),
      },
    ],
  });

const oneVersion = (
  request: Request,
  { sets }: Shelved,
  [id = "", n = "", what]: readonly string[]
) => {
  const wanted = what === undefined ? "GET" : "POST";

  if (request.method !== wanted) {
    return refuse(HTTP_METHOD_NOT_ALLOWED, `Use ${wanted}.`);
  }

  if (id !== DEVBOX_SET.id && !hasStoreKey(request)) {
    return refuse(HTTP_UNAVAILABLE, NO_STORE_KEY);
  }

  const found = versionIn(sets, id, n);

  if (found instanceof Response) {
    return found;
  }

  const { held, version } = found;

  if (what === undefined) {
    return Response.json({
      id,
      name: held.name,
      ...shownVersion(version),
      ...givenOf(held, version),
    });
  }

  const code = crypto.randomUUID().replaceAll("-", "").slice(0, 22);
  const expiresAt = Date.now() + CODE_MS;
  codes.set(code, { id, expiresAt, dataset: datasetOf(request), n: version.n });

  return Response.json(
    { id, code, n: version.n, expiresAt: new Date(expiresAt).toISOString() },
    { status: HTTP_CREATED }
  );
};

const oneSet = async (request: Request, shelf: Shelved, id: string) => {
  const { method } = request;

  if (method !== "PUT" && method !== "DELETE") {
    return refuse(HTTP_METHOD_NOT_ALLOWED, "Use PUT or DELETE.");
  }

  const was = [...shelf.sets, DEVBOX_SET].find((set) => set.id === id);

  if (was === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_SET);
  }

  if (method === "PUT") {
    return await save(request, shelf, was);
  }

  if (id === DEVBOX_SET.id) {
    return refuse(HTTP_CONFLICT, READ_ONLY);
  }

  if (was.versions.length === 0) {
    return refuse(HTTP_NOT_FOUND, NO_SET);
  }

  putShelf(datasetOf(request), {
    ...shelf,
    sets: shelf.sets.flatMap((set) => {
      if (set !== was) {
        return [set];
      }

      return isShared(was) ? [{ ...was, versions: [] }] : [];
    }),
  });

  for (const [code, coded] of codes) {
    if (coded.id === id) {
      codes.delete(code);
    }
  }

  return Response.json({ id });
};

/**
 * The dotfiles of the dataset `request` asks for, by the rules the hub has and in its words. They are
 * in memory, so a save lasts until the fake hub stops.
 */
export const dotfilesRoute = async (request: Request, ...path: string[]) => {
  const shelf = shelfIn(datasetOf(request));
  const [id, n] = path;

  if (id === undefined) {
    if (request.method === "POST") {
      return await save(request, shelf, null);
    }

    return request.method === "GET"
      ? listing(request, shelf)
      : refuse(HTTP_METHOD_NOT_ALLOWED, "Use GET or POST.");
  }

  return n === undefined
    ? await oneSet(request, shelf, id)
    : oneVersion(request, shelf, path);
};

const hadBy = (id: string, { hash, n, set }: Version, given: string) =>
  ({
    given,
    hash,
    at: new Date().toISOString(),
    changed: [],
    later: false,
    more: 0,
    own: set.files.flatMap(({ path }) =>
      path === ".zshrc" ? [{ lines: 0, path }] : []
    ),
    set: id,
    version: n,
  }) satisfies Has;

/**
 * Gives a machine what a one-time code was made for, with no sign-in. The machine it names then has
 * it, as a real one says once its user answered yes.
 */
export const takeDotfiles = async (request: Request) => {
  if (request.method !== "POST") {
    return refuse(HTTP_METHOD_NOT_ALLOWED, "Use POST.");
  }

  const body = takingSchema.safeParse(await bodyOf(request));

  if (!body.success) {
    return refuse(HTTP_BAD_REQUEST, 'Send {"code": "<one-time code>"}.');
  }

  const { code, machine } = body.data;
  const coded = codes.get(code);
  codes.delete(code);

  if (coded === undefined || coded.expiresAt <= Date.now()) {
    return refuse(HTTP_FORBIDDEN, SPENT);
  }

  const { dataset, id, n } = coded;
  const shelf = shelfIn(dataset);
  const found = versionIn(shelf.sets, id, String(n));

  if (found instanceof Response) {
    return found;
  }

  const { held, version } = found;
  const set = givenOf(held, version, machine ?? null);
  const hash = await hashOf(await manifestOf(set));

  if (machine !== undefined) {
    putShelf(dataset, {
      ...shelf,
      machines: new Map(shelf.machines).set(machine, hadBy(id, version, hash)),
    });
  }

  return Response.json({
    id,
    n,
    hash,
    name: held.name,
    hub: HUB_KEY,
    ...set,
  });
};

const saysOf = ({ at: _at, changed, given, own, ...has }: Has) => ({
  ...has,
  hash: given ?? has.hash,
  changed: [...changed],
  hub: HUB_KEY,
  own: [...own],
});

const isTold = ({ host, state }: FakeMachine) =>
  state === "online" && host !== undefined && host !== null;

/** `shown`, where each machine that reports says which dotfiles it has. */
export const withDotfiles = (dataset: Dataset, shown: Snapshot) => ({
  ...shown,
  machines: shown.machines.map((machine) => {
    const has = shelfIn(dataset).machines.get(machine.name);

    return isTold(machine)
      ? { ...machine, dotfiles: has === undefined ? null : saysOf(has) }
      : machine;
  }),
});
