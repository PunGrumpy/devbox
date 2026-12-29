/** The hub a machine's devboxd reports to, as this page knows it: its address and its key. */
export interface DaemonHub {
  readonly key: string;
  readonly url: string;
}

const WORKSPACE_OP = "workspace";

// WARNING: these narrow what the page puts in a command a person runs as root to what enroll takes: PublicKey and HubUrl in packages/machine, and a name as recipe.ts allows one.
const HUB_KEY = /^[A-Za-z0-9_-]{43}$/u;

const HUB_URL =
  /^(?:https:\/\/[A-Za-z0-9.-]+|http:\/\/(?:127\.0\.0\.1|localhost))(?::\d{1,5})?$/u;

const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;

const USER = /^[a-z_][a-z0-9_-]{0,31}$/u;

const CODE = /^[A-Za-z0-9_-]+$/u;

const fits = (hub: DaemonHub, name: string) =>
  HUB_KEY.test(hub.key) && HUB_URL.test(hub.url) && NAME.test(name);

const enrollFlags = (hub: DaemonHub, name: string, ops: readonly string[]) =>
  [
    `--hub ${hub.url}`,
    `--trust=${hub.key}`,
    `--name ${name}`,
    ops.length === 0 ? "--ops=" : `--ops ${ops.join(",")}`,
  ].join(" ");

interface Enrolled {
  readonly name: string;
  readonly workspace?: { readonly user: string } | undefined;
}

/**
 * The whole `devboxd enroll` root runs on `machine` to let this hub ask for `ops`, or null when the
 * page cannot write it all. A devboxd up to 0.2.0 drops the keys, the ops and the name a run of
 * `enroll` leaves out, and a newer one keeps them for the same hub, so the hub, its key and the name
 * the machine reports as are each here or there is no command. Every devboxd refuses a run that does
 * not say what becomes of the workspace it carries, so that machine's user is here too.
 */
export const enrollCommand = (
  hub: DaemonHub | null,
  { name, workspace }: Enrolled,
  ops: readonly string[]
) => {
  if (hub === null || ops.length === 0 || !fits(hub, name)) {
    return null;
  }

  const command = `sudo devboxd enroll ${enrollFlags(hub, name, ops)}`;

  if (workspace === undefined) {
    return command;
  }

  return USER.test(workspace.user)
    ? `${command} --workspace ${workspace.user}`
    : null;
};

/**
 * What makes a machine that devboxd carries trust this hub: `enroll` again with the `ops` it allows
 * now, and the one that lets the hub change what its user has. `devbox up` leaves its own flags for
 * a hub out there and says so, so the command for a spoke changes nothing.
 */
export const enrollToTrust = (
  hub: DaemonHub | null,
  machine: Enrolled,
  ops: readonly string[]
) =>
  enrollCommand(
    hub,
    machine,
    machine.workspace === undefined || ops.includes(WORKSPACE_OP)
      ? ops
      : [...ops, WORKSPACE_OP]
  );

const DAEMON_SCRIPT =
  "https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh";

/**
 * The whole command that installs devboxd on a server and joins it to `hub` as `name`, or null when
 * something in it could break out of its word. The code goes in the environment, where no process
 * list and no sudo log shows it: `daemon.sh` and `enroll` both refuse one in an argument. With no
 * ops it ends in `--ops=`, since a server that joined this hub before keeps the ones a run leaves
 * out. An older devboxd takes that too, and takes `none` for an op it does not know.
 */
export const joinCommand = (
  hub: DaemonHub,
  { code, name, ops }: { code: string; name: string; ops: readonly string[] }
) =>
  fits(hub, name) && CODE.test(code)
    ? `curl -fsSL ${DAEMON_SCRIPT} | DEVBOX_JOIN=${code} sudo --preserve-env=DEVBOX_JOIN sh -s -- ${enrollFlags(hub, name, ops)}`
    : null;

/** What the page says under {@link enrollCommand}: what it cannot know, and so leaves out. */
export const ENROLL_CAVEAT =
  "The key here takes the place of every key the machine trusts, so add any other --trust root gave it before, and its --etc or --state.";

export const trustCommand = (key: string) => `devbox up --spoke --trust=${key}`;

/**
 * What a machine runs to stop trusting this hub by itself. A hub on Cloudflare (`hubUrl`) also
 * gave it a join token and an address to report to, which go too.
 */
export const leaveCommand = (key: string, hubUrl: string | null) =>
  hubUrl === null
    ? `devbox leave --trust=${key}`
    : `devbox leave --trust=${key} --hub-url ${hubUrl}`;

/**
 * The line that makes the machine. `read` takes the code without drawing it or keeping it in the
 * shell's history. It is one line, since `read` would take a second pasted line as the code.
 */
export const applyCommand = (file: string) =>
  `read -rs DEVBOX_JOIN && export DEVBOX_JOIN && devbox provision apply ${file}; unset DEVBOX_JOIN`;
