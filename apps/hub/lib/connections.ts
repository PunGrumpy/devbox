import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { jsonIn, opPath, settle } from "@/lib/ops";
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
