import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { withheldOf } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { jsonIn, opPath, settle } from "@/lib/ops";
import { compareVersions } from "@/lib/version";
import { WAIT_MS } from "@/lib/wait";

const holderSchema = z.object({
  kind: z.enum(["project", "database", "proxy", "service", "process"]),
  name: z.string(),
});

/** Who holds one end of a connection, by the name its machine gives. A process names itself. */
export type Holder = z.infer<typeof holderSchema>;

const countSchema = z.number().int().nonnegative();

const connectionSchema = z.object({
  direction: z.enum(["in", "out"]),
  lastSeen: z.iso.datetime(),
  of: holderSchema.nullable(),
  open: countSchema,
  peer: z.union([
    z.object({ address: z.string() }),
    z.object({ here: holderSchema }),
    z.object({ visitors: countSchema }),
  ]),
  port: z.number().int(),
});

const connectionsSchema = z.object({
  at: z.iso.datetime(),
  connections: z.array(connectionSchema),
  cut: z.boolean(),
  since: z.iso.datetime(),
  unread: z.array(z.string()),
});

/** One line of what a machine tells, as `packages/machine/src/connections.ts` says. */
export type Connection = z.infer<typeof connectionSchema>;

/** What a machine talked to in the last day, as it tells. */
export type Connections = z.infer<typeof connectionsSchema>;

const HTTP_OK = 200;

/** Asks the hub what the machine `name` talks to. */
export const requestConnections = async (
  name: string,
  request: FetchLike = askOnce
) =>
  await settle(
    request(opPath(name, "connections"), {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS.connections),
    }),
    (status, _reply, body) =>
      status === HTTP_OK
        ? (connectionsSchema.safeParse(jsonIn(body)).data ?? null)
        : null,
    `${name} did not tell its connections.`
  );

/** The last devboxd that cannot tell what a machine talks to. */
export const SILENT_UNTIL = "0.2.0";

/**
 * Why the hub is not asked what `machine` talks to, or null where it is. `too-old` comes before what
 * the machine allows, since an older devboxd refuses an `enroll` that names an op it does not know.
 */
export const untoldOf = (machine: Machine) => {
  const withheld = withheldOf(machine, ["connections"]);
  const version = machine.daemon?.version ?? "";
  const order = compareVersions(version, SILENT_UNTIL);

  return withheld?.why === "not-allowed" && order !== null && order <= 0
    ? ({ version, why: "too-old" } as const)
    : withheld;
};

/** Why a machine's connections are not known. */
export type Untold = NonNullable<ReturnType<typeof untoldOf>>;
