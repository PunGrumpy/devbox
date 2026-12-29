import { z } from "zod";

import type { Storage } from "@/lib/machines";

import { datasetOf, demoNameOf } from "./datasets";
import type { FakeMachine, Snapshot } from "./fake-hub";
import { refuse } from "./refuse";
import { sceneOf } from "./storage-things";
import type { Scene, Thing } from "./storage-things";

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const LOOK_MS = 6 * SECOND;
const REST_MS = 10 * 60 * SECOND;
const PAGE = 50;
const NAMED_STAYED = 5;
const LINES_A_KIND = 8;
const FEWEST_OPS = 1;

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_GONE_LIST = 412;

const TOO_OLD = "0.2.0";
const WORKSPACE = "workspace";
const IN_USE = "in-use";
const NOT_LINUX: ReadonlySet<string> = new Set(["mac", "windows"]);

const askSchema = z.discriminatedUnion("act", [
  z.strictObject({ act: z.literal("look") }),
  z.strictObject({
    act: z.literal("list"),
    from: z.number().int().nonnegative(),
  }),
  z.strictObject({
    act: z.literal("clear"),
    lines: z.array(z.union([z.string(), z.number().int()])).min(1),
    list: z.string().regex(/^[0-9a-f]{24}$/u),
  }),
]);

type Stayed = NonNullable<Storage["last"]>["stayed"];

interface Clearing {
  readonly going: readonly Thing[];
  readonly run: string;
  readonly staying: readonly Thing[];
}

interface Held {
  at: number | null;
  clearing: Clearing | null;
  freed: number;
  isDue: boolean;
  last: Storage["last"];
  list: string | null;
  readonly ran: Set<string>;
  readonly scene: Scene;
  stays: Scene["stays"];
  things: readonly Thing[];
  until: number | null;
}

const started = Math.floor(performance.timeOrigin);

const iso = (at: number) => new Date(at).toISOString();

const newList = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("hex");

const held = new Map<string, Held>();

const hasList = ({ state }: Scene) => state === undefined;

const freshOf = (scene: Scene) =>
  ({
    at: hasList(scene) ? started - (scene.hoursAgo ?? 1) * HOUR : null,
    clearing: null,
    freed: 0,
    isDue: scene.looksFirst === true,
    last: null,
    list: hasList(scene) ? newList() : null,
    ran: new Set(),
    stays: scene.stays,
    things: hasList(scene) ? scene.things : [],
    until: null,
    scene,
  }) satisfies Held;

const sum = (things: readonly Thing[]) => {
  let bytes = 0;

  for (const { own } of things) {
    bytes += own ?? 0;
  }

  return bytes;
};

const byKind = (things: readonly Thing[]) =>
  [...Map.groupBy(things, ({ kind }) => kind)].map(
    ([kind, of]) => ({ kind, of }) as const
  );

const kindBack = (
  { shared }: Scene,
  { all, kind, of }: { all?: number; kind: string; of: readonly Thing[] }
) => {
  if (of.every(({ own }) => own === null)) {
    return null;
  }

  return sum(of) + (of.length === all ? (shared?.get(kind) ?? 0) : 0);
};

const wentOf = ({ scene, things }: Held, going: readonly Thing[]) => {
  const all = new Map(byKind(things).map(({ kind, of }) => [kind, of.length]));

  const went = byKind(going).map(({ kind, of }) => ({
    kind,
    back: kindBack(scene, { all: all.get(kind), kind, of }),
    count: of.length,
  }));

  let back = going.length === things.length ? (scene.together ?? 0) : 0;

  for (const each of went) {
    back += each.back ?? 0;
  }

  return { back: going.length === 0 ? 0 : back, went };
};

const withStaying = (stays: Scene["stays"], staying: readonly Thing[]) => {
  if (staying.length === 0) {
    return stays;
  }

  const trees = stays.find(({ kind }) => kind === "worktrees");
  const reasons = trees?.reasons ?? [];
  const busy = reasons.find(({ why }) => why === IN_USE);

  const now = {
    kind: "worktrees",
    count: (trees?.count ?? 0) + staying.length,
    reasons: [
      ...reasons.filter((each) => each !== busy),
      { count: (busy?.count ?? 0) + staying.length, why: IN_USE },
    ].toSorted((a, b) => b.count - a.count),
    size: null,
  } satisfies Scene["stays"][number];

  return [now, ...stays.filter((each) => each !== trees)];
};

const cleared = (one: Held, { going, run, staying }: Clearing, at: number) => {
  one.clearing = null;

  if ((one.scene.code ?? 0) !== 0) {
    return;
  }

  const { back, went } = wentOf(one, going);
  const left = new Set([...going, ...staying]);

  one.last = {
    back,
    run,
    went,
    at: iso(at),
    stayed: staying.slice(0, NAMED_STAYED).map(({ kind, name }) => ({
      kind,
      name,
      why: IN_USE,
    })) satisfies Stayed,
    stayedCount: staying.length,
  };
  one.freed += back;
  one.stays = withStaying(one.stays, staying);
  one.things = one.things.filter((each) => !left.has(each));
};

const settled = (one: Held, now: number) => {
  if (one.until === null || one.until > now) {
    return one;
  }

  const at = one.until;

  one.until = null;

  if (one.clearing === null) {
    one.things = one.list === null ? one.scene.things : one.things;
  } else {
    cleared(one, one.clearing, at);
  }

  one.at = at;
  one.list = newList();

  return one;
};

const isReached = ({ spoke, state }: FakeMachine) =>
  state !== "offline" && spoke === "trusted";

const canLook = (machine: FakeMachine) =>
  isReached(machine) &&
  !NOT_LINUX.has(machine.kind) &&
  machine.daemon?.version !== TOO_OLD;

const heldOf = (request: Request, { name }: FakeMachine) => {
  const dataset = datasetOf(request);
  const key = `${dataset}/${name}`;

  const one =
    held.get(key) ?? freshOf(sceneOf(dataset, demoNameOf(dataset, name)));

  held.set(key, one);

  return settled(one, Date.now());
};

const stateOf = ({ clearing, scene: { state = "ready" }, until }: Held) => {
  if (until !== null) {
    return clearing === null ? "looking" : "clearing";
  }

  return state === "new" ? "ready" : state;
};

const storageOf = (one: Held) => {
  const { back, went } = wentOf(one, one.things);

  return {
    back,
    at: one.at === null ? null : iso(one.at),
    goes: went,
    last: one.last,
    list: one.list,
    partial: one.scene.partial === true,
    state: stateOf(one),
    stays: one.list === null ? [] : [...one.stays],
  } satisfies Storage;
};

const allows = ({ host }: FakeMachine) =>
  !Array.isArray(host?.ops) || host.ops.length >= FEWEST_OPS;

const emptied = (machine: FakeMachine, freed: number) =>
  ({
    ...machine,
    host:
      machine.host?.disks === undefined
        ? machine.host
        : {
            ...machine.host,
            disks: machine.host.disks.map((disk) =>
              disk.mount === "/" ? { ...disk, used: disk.used - freed } : disk
            ),
          },
    vitals:
      machine.vitals === null
        ? null
        : {
            ...machine.vitals,
            disk: {
              ...machine.vitals.disk,
              used: machine.vitals.disk.used - freed,
            },
          },
  }) satisfies FakeMachine;

const letIn = (machine: FakeMachine) =>
  machine.host?.ops === undefined || !allows(machine)
    ? machine
    : {
        ...machine,
        host: { ...machine.host, ops: [...machine.host.ops, WORKSPACE] },
      };

/**
 * The snapshot with what each machine can clear, by the scene `storage-things.ts` has for it. One that
 * allows a hub nothing does not let it act for its user either. A clear is one of the dataset it was
 * asked in, though the runs of the demo's machine stand behind all of them.
 */
export const withStorage = (request: Request, shown: Snapshot) =>
  ({
    ...shown,
    machines: shown.machines.map((each) => {
      const machine = letIn(each);

      if (!canLook(machine)) {
        return machine;
      }

      const one = heldOf(request, machine);

      return {
        ...emptied(machine, one.freed),
        storage: storageOf(one),
        runs:
          machine.runs?.filter(
            ({ id, what }) => what !== "clean" || one.ran.has(id)
          ) ?? null,
      };
    }),
  }) satisfies Snapshot;

const linesOf = (going: readonly Thing[], staying: readonly Thing[]) =>
  byKind([...staying, ...going]).flatMap(({ kind, of }) => {
    const step = Math.ceil(of.length / LINES_A_KIND);
    const stayed = staying.filter((each) => each.kind === kind).length;

    return [
      ...of.flatMap((_, index) =>
        index % step === 0
          ? [`clean: ${kind} ${index + 1} of ${of.length}`]
          : []
      ),
      `clean: ${kind} went ${of.length - stayed}, stayed ${stayed}`,
    ];
  });

interface CleanOp {
  readonly machine: FakeMachine;
  readonly startRun: (run: {
    readonly code?: number;
    readonly lines: readonly string[];
  }) => { readonly id: string; readonly takesMs: number };
}

const look = (one: Held) => {
  const now = Date.now();

  if (one.at !== null && now - one.at < REST_MS) {
    return Response.json({ looked: iso(one.at) }, { status: HTTP_OK });
  }

  one.until = now + LOOK_MS;

  return Response.json({ looking: true }, { status: HTTP_ACCEPTED });
};

const listFrom = ({ at, list, things }: Held, from: number) => {
  const next = from + PAGE;

  return Response.json({
    list,
    at: at === null ? null : iso(at),
    lines: things.slice(from, next).map(({ own, ...each }, index) => ({
      ...each,
      back: own,
      line: from + index,
    })),
    next: next < things.length ? next : null,
    total: things.length,
  });
};

const clear = (
  one: Held,
  asked: {
    readonly lines: readonly (number | string)[];
    readonly list: string;
  },
  { machine: { name }, startRun }: CleanOp
) => {
  if (one.isDue) {
    one.isDue = false;
    one.things = one.things.slice(1);
    one.at = Date.now();
    one.list = newList();
  }

  if (asked.list !== one.list) {
    return refuse(
      HTTP_GONE_LIST,
      `${name} has looked again since, so nothing went. Check what its new list says, then clear.`
    );
  }

  const picks = new Set(asked.lines);

  const known = new Set<number | string>([
    ...one.things.keys(),
    ...one.things.map(({ kind }) => kind),
  ]);

  if (asked.lines.some((pick) => !known.has(pick))) {
    return refuse(
      HTTP_GONE_LIST,
      `The list of ${name} has no such line, so nothing went. Look again, then clear.`
    );
  }

  const picked = one.things.filter(
    ({ kind }, index) => picks.has(kind) || picks.has(index)
  );

  const staying = picked
    .filter(({ kind }) => kind === "worktrees")
    .slice(0, one.scene.comesIntoUse ?? 0);

  const isStaying = new Set(staying);
  const going = picked.filter((each) => !isStaying.has(each));

  const { id, takesMs } = startRun({
    code: one.scene.code,
    lines: linesOf(going, staying),
  });

  one.clearing = { going, staying, run: id };
  one.ran.add(id);
  one.until = Date.now() + takesMs;

  return Response.json({ run: id }, { status: HTTP_ACCEPTED });
};

/** What a machine answers a hub that asks it to look, to list what can go, or to clear some of it. */
export const cleanOp = async (request: Request, op: CleanOp) => {
  const { machine } = op;
  const { name } = machine;
  const asked = askSchema.safeParse(await request.json().catch(() => null));

  if (!asked.success) {
    return refuse(
      HTTP_BAD_REQUEST,
      "Send act look, act list with from, or act clear with a list and its lines."
    );
  }

  if (!allows(machine)) {
    return refuse(
      HTTP_FORBIDDEN,
      `${name} lets this hub read its workspace's log and board, and ask nothing else of it, so nothing was done. Root on ${name} can allow the rest, and docs/daemon.md says how.`
    );
  }

  if (!canLook(machine)) {
    return refuse(
      HTTP_CONFLICT,
      `${name} runs an older devbox. Update it, then try again.`
    );
  }

  const one = heldOf(request, machine);

  if (asked.data.act !== "list" && one.until !== null) {
    return refuse(
      HTTP_CONFLICT,
      `${name} is looking or clearing already. Try again when it is done.`
    );
  }

  if (asked.data.act === "look") {
    return look(one);
  }

  if (one.list === null) {
    return refuse(
      HTTP_GONE_LIST,
      `${name} has no list yet. Look again, then clear.`
    );
  }

  return asked.data.act === "list"
    ? listFrom(one, asked.data.from)
    : clear(one, asked.data, op);
};
