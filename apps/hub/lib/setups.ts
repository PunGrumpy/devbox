import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { jsonIn, settle } from "@/lib/ops";
import { WAIT_MS } from "@/lib/wait";

import { THING_KINDS, WAIT_STATES } from "../../../packages/machine/src/setup";
import type {
  GiveAnswer,
  GiveAsked,
  Setup,
  SetupAsked,
  SetupChange,
  SetupChangesAnswer,
  SetupEdit,
  SetupsAnswer,
} from "../../../packages/machine/src/setup";

const PATH = "/api/setups";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_ACCEPTED = 202;
const HTTP_CONFLICT = 409;

const thingIdSchema = z.object({ id: z.string(), kind: z.enum(THING_KINDS) });

const thingSchema = thingIdSchema.extend({
  about: z.string().nullable(),
  name: z.string(),
});

const saidSchema = z.object({ at: z.string(), by: z.string() });

const wantSchema = z.enum(["has", "not"]);

const setupSchema = z.object({
  files: z
    .object({
      at: z.string(),
      by: z.string(),
      bytes: z.number(),
      files: z.number(),
      hash: z.string(),
      n: z.number(),
      what: z.string(),
    })
    .nullable(),
  id: z.string(),
  keeps: z.array(
    thingIdSchema.extend({
      ...saidSchema.shape,
      machine: z.string(),
      want: wantSchema,
    })
  ),
  machines: z.array(saidSchema.extend({ name: z.string() })),
  name: z.string(),
  things: z.array(
    thingSchema.extend({ ...saidSchema.shape, state: z.enum(["in", "out"]) })
  ),
  waits: z.array(
    saidSchema.extend({
      id: z.string(),
      machine: z.string(),
      state: z.enum(WAIT_STATES),
      things: z.array(thingIdSchema),
      tries: z.number(),
      trouble: z.string().nullable(),
      until: z.string(),
    })
  ),
}) satisfies z.ZodType<Setup>;

const setupsSchema = z.object({
  setups: z.array(setupSchema),
}) satisfies z.ZodType<SetupsAnswer>;

const namesSchema = z.array(z.string());

const changeSchema = saidSchema.extend({
  id: z.string(),
  machines: namesSchema,
  what: z.object({
    add: z.array(thingSchema).optional(),
    drop: z.array(thingIdSchema).optional(),
    join: namesSchema.optional(),
    keep: z
      .array(
        thingIdSchema.extend({
          machine: z.string(),
          want: wantSchema.nullable(),
        })
      )
      .optional(),
    leave: namesSchema.optional(),
    name: z.string().optional(),
    renamed: z.object({ from: z.string(), to: z.string() }).optional(),
    shares: z.boolean().optional(),
  }),
}) satisfies z.ZodType<SetupChange>;

const changesSchema = z.object({
  before: z.string().nullable(),
  changes: z.array(changeSchema),
}) satisfies z.ZodType<SetupChangesAnswer>;

const madeSchema = z.object({ id: z.string() });

const givenSchema = z.object({
  refused: z.array(z.object({ machine: z.string(), why: z.string() })),
  started: z.array(
    z.object({ machine: z.string(), run: z.string().nullable() })
  ),
  waits: z.array(z.object({ machine: z.string(), wait: z.string() })),
}) satisfies z.ZodType<GiveAnswer>;

const METHOD = {
  change: "PUT",
  give: "POST",
  make: "POST",
  read: "GET",
  stop: "DELETE",
} as const;

type Changing = SetupAsked | SetupEdit;

type Sent = Changing | GiveAsked;

const asking = (what: keyof typeof METHOD, body: Sent | null = null) =>
  ({
    body: body === null ? null : JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    method: METHOD[what],
    signal: AbortSignal.timeout(
      what === "give" ? WAIT_MS.copy : WAIT_MS.setups
    ),
  }) satisfies RequestInit;

const setupPath = (id: string) => `${PATH}/${encodeURIComponent(id)}`;

const readIn = <Value>(
  schema: z.ZodType<Value>,
  { body, isOk }: { readonly body: string; readonly isOk: boolean }
) => {
  const read = schema.safeParse(jsonIn(body));

  return isOk && read.success ? read.data : null;
};

export const requestSetups = async (request: FetchLike = askOnce) =>
  await settle(
    request(PATH, asking("read")),
    (status, _, body) =>
      readIn(setupsSchema, { body, isOk: status === HTTP_OK }),
    "The hub did not say which setups it keeps."
  );

/** Makes a setup of `asked`, and gives its id. Nothing on a machine changes by it. */
export const requestShare = async (
  asked: SetupAsked,
  request: FetchLike = askOnce
) =>
  await settle(
    request(PATH, asking("make", asked)),
    (status, _, body) =>
      readIn(madeSchema, { body, isOk: status === HTTP_CREATED }),
    "Nothing was saved.",
    "it may have saved the setup. The list of setups shows whether it did."
  );

/** Changes what `edit` names of a setup and leaves the rest, and gives the setup as it is then. */
export const requestEdit = async (
  id: string,
  edit: SetupEdit,
  request: FetchLike = askOnce
) =>
  await settle(
    request(setupPath(id), asking("change", edit)),
    (status, _, body) =>
      readIn(setupSchema, { body, isOk: status === HTTP_OK }),
    "Nothing was saved.",
    "it may have saved the change. The setup shows whether it did."
  );

/** Stops sharing a setup. Every machine keeps what it has, and the files keep their versions. */
export const requestStop = async (id: string, request: FetchLike = askOnce) =>
  await settle(
    request(setupPath(id), asking("stop")),
    (status, _, body) => readIn(madeSchema, { body, isOk: status === HTTP_OK }),
    "The machines still share it.",
    "it may have stopped sharing it. The list of setups shows whether it did."
  );

/**
 * Has the hub give machines things of a setup: at once to one that is on, and later, for as long as the
 * hub waits, to one that is off or busy. An answer that refuses each of them still says why by machine.
 */
export const requestGive = async (
  id: string,
  asked: GiveAsked,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${setupPath(id)}/give`, asking("give", asked)),
    (status, _, body) =>
      readIn(givenSchema, {
        body,
        isOk: status === HTTP_ACCEPTED || status === HTTP_CONFLICT,
      }),
    "The hub gave nothing.",
    "it may have kept what you pressed for. The line of the machine shows whether it did."
  );

/** Takes back what the hub waits to give a machine. */
export const requestCancel = async (
  id: string,
  wait: string,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      `${setupPath(id)}/waits/${encodeURIComponent(wait)}`,
      asking("stop")
    ),
    (status, _, body) => readIn(madeSchema, { body, isOk: status === HTTP_OK }),
    "It still waits.",
    "it may have taken it back. The list shows whether it did."
  );

/** Reads the changes of a setup, the newest first, or the ones that came before the one `before` names. */
export const requestChanges = async (
  id: string,
  before: string | null,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      [
        `${setupPath(id)}/changes`,
        ...(before === null ? [] : [`before=${encodeURIComponent(before)}`]),
      ].join("?"),
      asking("read")
    ),
    (status, _, body) =>
      readIn(changesSchema, { body, isOk: status === HTTP_OK }),
    "The hub did not say what changed."
  );
