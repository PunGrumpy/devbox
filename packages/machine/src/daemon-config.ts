import path from "node:path";

import { Schema } from "effect";

import { HubUrl, Name } from "./config.ts";
import { PublicKey } from "./signed.ts";

/**
 * A local user's name as `useradd` takes it by default: a lower-case letter or an underscore, then
 * at most 31 lower-case letters, digits, underscores and hyphens. `root` is one. devboxd refuses
 * uid 0 where it looks the name up, which a name alone cannot tell.
 */
export const LocalUser = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z_][a-z0-9_-]{0,31}$/u))
);

/** The workspace a machine names: the local user its dev side runs as. */
export const Workspace = Schema.Struct({ user: LocalUser });

export type Workspace = typeof Workspace.Type;

/**
 * What `devboxd` reads from `<etc>/daemon.json`: the hub it reports to, the hub keys it trusts, the
 * workspace the machine names, or null on a server, and the names of the ops a trusted hub may ask
 * root to do. A devboxd allows only the names its own `ROOT_OPS` holds and ignores the rest, so a
 * file written by a newer build, or by hand, loads and gives less power, never more. A devboxd that
 * keeps no workspace yet loads a file that names one, so one rolled back still starts. `name` is
 * the name it reports, the hostname when absent.
 */
export const DaemonConfig = Schema.Struct({
  hubUrl: HubUrl,
  trust: Schema.Array(PublicKey),
  workspace: Schema.NullOr(Workspace),
  ops: Schema.Array(Schema.String),
  name: Schema.optional(Name),
});

export type DaemonConfig = typeof DaemonConfig.Type;

/** Where `devboxd` reads its settings, under its settings directory. */
export const daemonConfigFile = (etc: string) => path.join(etc, "daemon.json");

/** Where `devboxd` keeps the join token the hub gave it, under its state directory. */
export const daemonJoinFile = (state: string) => path.join(state, "hub-join");

/** Where `enroll` keeps the hashes of the code it traded and the token it got, beside that token. */
export const daemonTradedFile = (state: string) =>
  path.join(state, "hub-join-traded");

/**
 * The file that is there from before `enroll` changes anything `devboxd run` reads until systemd has
 * started devboxd on it, so an `enroll` run after one that died in between restarts devboxd.
 */
export const daemonUnloadedFile = (state: string) =>
  path.join(state, "unloaded");
