import path from "node:path";

import { Schema } from "effect";

import { HubUrl, Name } from "./config.ts";
import { PublicKey, ROOT_OPS } from "./signed.ts";

/**
 * What `devboxd` reads from `<etc>/daemon.json`: the hub it reports to, the hub keys it trusts, the
 * user whose workspace it keeps, none yet, and the ops a trusted hub may ask root to do, each one
 * from `ROOT_OPS`. `name` is the name it reports, the hostname when absent.
 */
export const DaemonConfig = Schema.Struct({
  hubUrl: HubUrl,
  trust: Schema.Array(PublicKey),
  workspace: Schema.Null,
  ops: Schema.Array(Schema.Literals(ROOT_OPS)),
  name: Schema.optional(Name),
});

export type DaemonConfig = typeof DaemonConfig.Type;

/** Where `devboxd` reads its settings, under its settings directory. */
export const daemonConfigFile = (etc: string) => path.join(etc, "daemon.json");

/** Where `devboxd` keeps the join token the hub gave it, under its state directory. */
export const daemonJoinFile = (state: string) => path.join(state, "hub-join");
