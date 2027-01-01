import { z } from "zod";

import type { Random } from "../../../../packages/cli/test/search/search";
import {
  MAX_SETUP_ACCOUNTS,
  MAX_SETUP_KEEPS,
} from "../../../../packages/machine/src/setup";
import type { ThingAsked } from "../../../../packages/machine/src/setup";

const jsonSchema = z.json();

type Json = z.infer<typeof jsonSchema>;

/** Sends one request to a hub that lists `edge-7`, `desk-1` and `laptop`, as an owner. */
export type Asking = (
  method: string,
  path: string,
  body?: Json
) => Promise<{ readonly body: string; readonly status: number }>;

export const HUB_MACHINES = ["edge-7", "desk-1", "laptop"] as const;

const SETUPS = "/api/setups";

const account = (id: string, name = "Work") =>
  ({ id: `claudeAgent:${id}`, kind: "account", name }) satisfies ThingAsked;

const skill = (id: string) => ({ id, kind: "skill" }) satisfies ThingAsked;

const REVIEW = "acme-tools/agent-skills@review";

const made = (given: Readonly<Record<string, Json>> = {}) => ({
  keeps: [],
  machines: [],
  name: "Everyday",
  things: [],
  ...given,
});

const tooManyKeeps = (want: string | null) =>
  Array.from({ length: MAX_SETUP_KEEPS + 1 }, (_, i) => ({
    ...skill(`acme-tools/s@${i}`),
    machine: "desk-1",
    want,
  }));

const NOT_MADE: readonly Json[] = [
  null,
  {},
  made({ name: "" }),
  made({ name: "devbox" }),
  made({ machines: ["nobody"] }),
  made({ things: [{ id: "clippy", kind: "agent" }] }),
  made({ things: [{ id: "clippy", kind: "app" }] }),
  made({ things: [{ id: "clippy", kind: "tool" }] }),
  made({ things: [skill("not-a-ref")] }),
  made({ things: [{ id: "claudeAgent:work_1", kind: "account" }] }),
  made({ things: [account("claude")] }),
  made({ things: [account("work_1", " ")] }),
  made({ keeps: tooManyKeeps("has"), machines: ["desk-1"] }),
  made({ things: [{ ...account("work_1"), about: "red" }] }),
  made({ things: [account("work_1"), account("WORK_1", "Other")] }),
  made({
    things: Array.from({ length: MAX_SETUP_ACCOUNTS + 1 }, (_, i) =>
      account(`a_${i}`)
    ),
  }),
  made({
    keeps: [{ id: "node", kind: "tool", machine: "desk-1", want: "has" }],
  }),
];

const NOT_CHANGED: readonly Json[] = [
  null,
  { add: [skill("not-a-ref")] },
  { add: [skill(REVIEW)], drop: [skill(REVIEW)] },
  { join: ["desk-1"], leave: ["DESK-1"] },
  { join: ["nobody"] },
  { keep: tooManyKeeps("has") },
  { keep: tooManyKeeps(null) },
  { name: "Two\nlines" },
  { name: "devbox" },
  { keep: [{ id: "go", kind: "tool", machine: "edge-7", want: "not" }] },
];

const given = (over: Readonly<Record<string, Json>> = {}) => ({
  machines: ["desk-1"],
  restart: false,
  things: [{ id: "rex", kind: "app" }],
  ...over,
});

const NOT_GIVEN: readonly Json[] = [
  null,
  {},
  given({ machines: [] }),
  given({ things: [] }),
  given({ restart: "no" }),
  given({ things: [{ id: "clippy", kind: "app" }] }),
  given({ things: [{ id: "go", kind: "tool" }] }),
  given({ machines: ["laptop"] }),
  given({ machines: ["nobody"] }),
];

const TIME = /"at":\s*"[^"]+"/gu;
const ROW = /"id":\s*"\d{1,6}"/gu;
const UNTIL = /"until":\s*"[^"]+"/gu;
const WAIT = /"wait":\s*"(?<id>[0-9a-f]{12})"/gu;
const BY = /"by":\s*"[^"]+"/gu;

const idSchema = z.object({
  id: z.string(),
  kind: z.string(),
  machine: z.string().default(""),
});

const keyOf = (value: Json) => {
  const { id, kind, machine } = idSchema.parse(value);

  return `${machine}/${kind}/${id}`;
};

const listSchema = z.array(z.json());

const setupSchema = z.looseObject({ keeps: listSchema, things: listSchema });

const byKey = (all: readonly Json[]) =>
  all.toSorted((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));

const sorted = (body: Json) => {
  const setup = setupSchema.safeParse(body);

  return setup.success
    ? {
        ...setup.data,
        keeps: byKey(setup.data.keeps),
        things: byKey(setup.data.things),
      }
    : body;
};

const inOrder = (body: Json) => {
  const all = z.strictObject({ setups: listSchema }).safeParse(body);

  return jsonSchema.parse(
    all.success ? { setups: all.data.setups.map(sorted) } : sorted(body)
  );
};

const saidOf = (ids: ReadonlyMap<string, string>, body: string) => {
  let text = body
    .replaceAll(TIME, '"at":"made"')
    .replaceAll(UNTIL, '"until":"later"')
    .replaceAll(BY, '"by":"who"')
    .replaceAll(ROW, '"id":"row"');

  for (const [id, name] of ids) {
    text = text.replaceAll(id, name);
  }

  return inOrder(jsonSchema.parse(JSON.parse(text)));
};

const THINGS = [
  account("work_1"),
  account("work_1", "Renamed"),
  account("home_1", "Home"),
  { ...account("night_1", "Night"), about: "#2563eb" },
  { id: "codex:work_1", kind: "account", name: "Codex" },
  skill(REVIEW),
  skill(REVIEW.toUpperCase().replace("REVIEW", "review")),
  skill("acme-tools/review-kit"),
  { id: "claude", kind: "agent" },
  { id: "rex", kind: "app" },
  { id: "node", kind: "tool" },
] satisfies readonly [ThingAsked, ...ThingAsked[]];

const NAMES = ["Everyday", "everyday", "Servers", "งานประจำ"] as const;

const some = <T>(random: Random, all: readonly [T, ...T[]]) =>
  Array.from({ length: random.int(3) }, () => random.pick(all));

const place = (random: Random) =>
  random.pick([...HUB_MACHINES, "Desk-1", "nobody"]);

const firstIn = (random: Random) => {
  const first = made({
    keeps: some(random, THINGS).map(({ id, kind }) => ({
      id,
      kind,
      machine: place(random),
      want: random.pick(["has", "not"]),
    })),
    machines: some(random, HUB_MACHINES),
    name: random.pick(NAMES),
    things: some(random, THINGS),
  });

  return random.int(8) === 0 ? { ...first, more: 1 } : first;
};

const editIn = (random: Random) => {
  const edit = {
    add: some(random, THINGS),
    drop: some(random, THINGS).map(({ id, kind }) => ({ id, kind })),
    join: some(random, [...HUB_MACHINES, "LAPTOP"]),
    keep: some(random, THINGS).map(({ id, kind }) => ({
      id,
      kind,
      machine: place(random),
      want: random.pick(["has", "not", null]),
    })),
    leave: some(random, HUB_MACHINES),
  } satisfies Record<string, Json>;

  const sent = Object.fromEntries(
    Object.entries(edit).filter(() => random.int(2) === 0)
  );

  return random.int(5) === 0 ? { ...sent, name: random.pick(NAMES) } : sent;
};

/** What a hub said to each request, without the ids, the times and the names that differ between hubs. */
export const askForSetups = async (
  ask: Asking,
  random: Random,
  turns: number
) => {
  const told: { readonly body: Json; readonly status: number }[] = [];
  const ids = new Map<string, string>();

  const waits = new Map<
    string,
    { readonly name: string; readonly of: string }
  >();

  const asked = async (method: string, path: string, body?: Json) => {
    const reply = await ask(method, path, body);

    const id = /^\{\s*"id":\s*"(?<id>[0-9a-f]{12})"\s*\}\s*$/u.exec(reply.body)
      ?.groups?.id;

    if (id !== undefined && !ids.has(id)) {
      ids.set(id, `setup-${ids.size + 1}`);
    }

    for (const { groups } of reply.body.matchAll(WAIT)) {
      waits.set(groups?.id ?? "", {
        name: `wait-${waits.size + 1}`,
        of: path.split("/")[3] ?? "",
      });
    }

    const names = new Map([
      ...ids,
      ...[...waits].map(([wait, { name }]) => [wait, name] as const),
    ]);

    told.push({ body: saidOf(names, reply.body), status: reply.status });

    return id;
  };

  const inTurn = async (
    all: readonly (() => Promise<string | undefined>)[]
  ) => {
    const [first, ...rest] = all;

    if (first !== undefined) {
      await first();
      await inTurn(rest);
    }
  };

  await inTurn(
    NOT_MADE.map((body) => async () => await asked("POST", SETUPS, body))
  );

  const first = await asked(
    "POST",
    SETUPS,
    made({ machines: ["Desk-1"], name: "First" })
  );

  await inTurn(
    NOT_CHANGED.map(
      (body) => async () => await asked("PUT", `${SETUPS}/${first}`, body)
    )
  );

  await inTurn([
    async () => await asked("PATCH", SETUPS),
    async () => await asked("GET", `${SETUPS}/${first}`),
    async () => await asked("POST", `${SETUPS}/${first}/changes`),
    async () => await asked("GET", `${SETUPS}/${first}/changes?before=x`),
    async () => await asked("PUT", `${SETUPS}/0123456789ab`, {}),
    async () => await asked("PUT", `${SETUPS}/devbox`, null),
    async () => await asked("DELETE", `${SETUPS}/devbox`),
    async () => await asked("GET", `${SETUPS}/0123456789ab/changes`),
    async () => await asked("GET", `${SETUPS}/${first}/give`),
    async () => await asked("POST", `${SETUPS}/0123456789ab/give`, given()),
    async () => await asked("POST", `${SETUPS}/devbox/give`, given()),
    async () => await asked("GET", `${SETUPS}/${first}/waits/0123456789ab`),
    async () => await asked("DELETE", `${SETUPS}/${first}/waits/0123456789ab`),
    async () => await asked("DELETE", `${SETUPS}/${first}/waits`),
    async () =>
      await asked("PUT", `${SETUPS}/${first}`, {
        add: [{ id: "rex", kind: "app" }],
      }),
  ]);

  await inTurn(
    NOT_GIVEN.map(
      (body) => async () => await asked("POST", `${SETUPS}/${first}/give`, body)
    )
  );

  await asked("POST", `${SETUPS}/${first}/give`, given());

  const giveOrTakeBack = async (id: string) => {
    const [wait, of] = random.pick([
      ["0123456789ab", id] as const,
      ...[...waits].map(([each, { of: setup }]) => [each, setup] as const),
    ]);

    return random.int(3) === 0
      ? await asked("DELETE", `${SETUPS}/${of}/waits/${wait}`)
      : await asked("POST", `${SETUPS}/${id}/give`, {
          machines: [random.pick(["desk-1", "laptop", "LAPTOP"])],
          restart: random.int(2) === 0,
          things: [random.pick(THINGS), random.pick(THINGS)].map(
            ({ id: thing, kind }) => ({ id: thing, kind })
          ),
        });
  };

  const turn = async () => {
    const known = [...ids.keys()];
    const id = random.pick([known[0] ?? "", ...known]);

    if (random.int(4) === 0) {
      return await giveOrTakeBack(id);
    }

    if (random.int(12) === 0) {
      return await asked("POST", SETUPS, firstIn(random));
    }

    if (random.int(25) === 0) {
      return await asked("DELETE", `${SETUPS}/${id}`);
    }

    if (random.int(6) === 0) {
      return await asked("GET", `${SETUPS}/${id}/changes`);
    }

    return await asked("PUT", `${SETUPS}/${id}`, editIn(random));
  };

  await inTurn(Array.from({ length: turns }, () => turn));
  await asked("GET", SETUPS);

  return told;
};
