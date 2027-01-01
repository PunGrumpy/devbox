import {
  ACCOUNTS_REFUSED,
  AccountToAdd,
  parseAccounts,
} from "@devbox/machine/accounts.ts";
import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import { SnapshotId } from "@devbox/machine/backup-plan.ts";
import {
  BACKUP_NOT_STARTED,
  BACKUP_SETTINGS_REFUSED,
  BACKUP_STILL_ON,
  BACKUP_UNOPENED,
  MOST_SEALED_CHARS,
  NO_BACKUP_SETTINGS,
  NO_BACKUP_TIMER,
} from "@devbox/machine/backup-settings.ts";
import { BoardRead } from "@devbox/machine/board-read.ts";
import {
  CLEAN_BUSY,
  CLEAN_LIST_OLD,
  CLEAN_NO_LINE,
  CLEAN_NOT_LOOKED,
  CLEAN_REFUSED,
  cleanAskOf,
} from "@devbox/machine/clean-ask.ts";
import {
  NOT_LOOKED,
  SentConnections,
  unpacked,
} from "@devbox/machine/connections.ts";
import {
  ALREADY_CONNECTED,
  CONNECT_UNFINISHED,
  DATABASE_BACKUP_REFUSED,
  DATABASE_CONNECTED,
  DATABASE_DOWN,
  DATABASE_NAME_REFUSED,
  DATABASE_REFUSED,
  DATABASE_REMOVE_UNFINISHED,
  DATABASE_SETTLING,
  DATABASE_TAKEN,
  DATABASE_UNWRITTEN,
  databaseAskOf,
  databaseBackupAskOf,
  databaseNamed,
  ENV_CONNECTED,
  ENV_TAKEN,
  DATABASE_DUMPING,
  NO_DATABASE,
  NO_DATABASE_BACKUP,
  NO_DOCKER_FOR_DATABASES,
  NOT_CONNECTED,
  PROJECT_CONNECTED,
  USUAL_ENV,
  RemovedDatabase,
  SettlingDatabase,
  VOLUME_LEFT,
  VOLUME_OF_ANOTHER,
} from "@devbox/machine/database.ts";
import {
  journalReadOf,
  LINES_REFUSED,
  logReadOf,
  restartOf,
  RUN_ID,
  SELF_RESTART,
  targetOf,
  UNIT_REFUSED,
  UPDATES_RESTART,
} from "@devbox/machine/fields.ts";
import { okBody } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import {
  ALREADY_LIVE,
  AskedBy,
  BACKUP_RUNNING,
  BackingUp,
  DEPLOY_RUNNING,
  deployAskOf,
  Deploying,
  DOMAIN_TAKEN,
  NO_BACKUP,
  NO_DATA,
  NO_DOCKER,
  NO_PROJECT,
  NOT_KEPT,
  PROJECT_LOG_REFUSED,
  PROJECT_NAME_REFUSED,
  PROJECT_REFUSED,
  PROJECT_UNWRITTEN,
  projectAskOf,
  ProjectLog,
  projectLogReadOf,
  projectNamed,
  RELEASE_REFUSED,
  REMOVE_UNFINISHED,
  RemovedProject,
  SECRET_EMPTY,
  SECRET_MANY_LINES,
  SECRET_REFUSED,
  SECRET_UNOPENED,
  SECRET_UNWRITTEN,
  secretAskOf,
  SecretWritten,
} from "@devbox/machine/project.ts";
import type { DeployAsk, ProjectLogRead } from "@devbox/machine/project.ts";
import {
  AccountId,
  NO_ACCOUNT_TO_SIGN_IN,
  NO_SIGN_IN,
  PastedCode,
  SIGN_IN_FAILURES,
  SignInState,
} from "@devbox/machine/sign-in.ts";
import {
  AGENT_ANSWER_TOO_LONG,
  AGENT_BAD_STATUS,
  AGENT_DROPPED,
  AGENT_NOT_CONNECTED,
  AGENT_TIMED_OUT,
  ALREADY_RUNNING,
  ASKED_TOO_OFTEN,
  BUSY,
  isNotRunning,
  isOneshotRefused,
  isRootOp,
  LEAVE_UNWRITTEN,
  LOG_UNWRITTEN,
  NO_PACKAGE_MANAGER,
  NO_UNATTENDED,
  NO_WORKSPACE,
  NOT_IN_TIME,
  NO_SUCH_RUN,
  NOT_RECORDED,
  NOT_TRUSTED,
  notAllowed,
  notDone,
  PAIR_MS,
  RESTART_UNFINISHED,
  RUN_NOT_STARTED,
  UPDATES_RUNNING,
  WORKSPACE_NOT_ALLOWED,
} from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import {
  ASIDE_ACTS,
  ASIDE_FAILED,
  ASIDE_HALFWAY,
  ASIDE_REFUSED,
  ASIDE_TAKEN,
  asideAskOf,
  asideFields,
  AsideTold,
} from "@devbox/machine/skill-aside.ts";
import {
  LINK_ACTS,
  LINK_REFUSED,
  linkAskOf,
  linkFields,
  LINKS_UNREADABLE,
  LINKS_UNWRITTEN,
  LinkTold,
} from "@devbox/machine/skill-link.ts";
import { refsOfWord } from "@devbox/machine/skill-refs.ts";
import { SKILLS_CHANGED } from "@devbox/machine/skills-list.ts";
import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";
import { CleanPage, CLEARED } from "@devbox/machine/storage.ts";
import { MAX_OTHER_TOOLS_CHARS, notATool } from "@devbox/machine/tool-id.ts";
import { isListedTool } from "@devbox/machine/tool-list.ts";
import { UPDATES_UNIT } from "@devbox/machine/unit-names.ts";
import { Option, Result, Schema } from "effect";

import { json, refuse, signedIn, signedOut } from "./login.ts";
import type { Caller, HubRequest, Reply } from "./login.ts";

/** What a page may ask of a machine. The hub alone asks for `skills`, when the machine's list changed. */
export type Action = Exclude<Do, "skills">;

interface Methods {
  readonly [method: string]: Action;
}

interface MethodsByPath {
  readonly [last: string]: Methods;
}

const PATHS: MethodsByPath = {
  update: { POST: "update" },
  pair: { POST: "pair" },
  tunnel: { POST: "tunnel", DELETE: "untunnel" },
  apply: { POST: "apply" },
  install: { POST: "install" },
  log: { GET: "log" },
  board: { GET: "board" },
  leave: { POST: "leave" },
  "restart-unit": { POST: "restart-unit" },
  reboot: { POST: "reboot" },
  updates: { POST: "updates" },
  journal: { GET: "journal" },
  project: { POST: "project", DELETE: "remove-project" },
  deploy: { POST: "deploy" },
  "project-log": { GET: "project-log" },
  "project-secret": { POST: "project-secret" },
  "backup-project": { POST: "backup-project" },
  database: { POST: "database", DELETE: "remove-database" },
  "backup-database": { POST: "backup-database" },
  "backup-memory": { POST: "backup-memory" },
  copy: { POST: "copy" },
  "sign-in": { POST: "sign-in" },
  clean: { POST: "clean" },
  link: { POST: "link" },
  aside: { POST: "aside" },
  connections: { GET: "connections" },
};

const READ_PATH =
  /^\/api\/machines\/(?<name>[^/]+)\/(?<last>log|board|journal|project-log|connections)$/u;

const SERVES_PATH =
  /^\/api\/machines\/(?<name>[^/]+)\/(?<last>project|deploy|project-secret|backup-project|database|backup-database)$/u;

const ACT_PATH =
  /^\/api\/machines\/(?<name>[^/]+)\/(?<last>update|pair|tunnel|apply|install|leave|restart-unit|reboot|updates|backup-memory|copy|sign-in|clean|link|aside)$/u;

const PATTERNS = [READ_PATH, SERVES_PATH, ACT_PATH];

/** The name in a part of an address, or nothing when the part is not one a browser writes. */
export const decodedName = Option.liftThrowable(decodeURIComponent);

/**
 * The machine a path names, the action its method asks for (undefined for a method the path does
 * not take), and the methods it takes. Undefined when the path names no machine.
 */
export const machineAction = (pathname: string, method: string) => {
  const { groups } =
    PATTERNS.map((pattern) => pattern.exec(pathname)).find(
      (found) => found !== null
    ) ?? {};

  const methods = groups?.last === undefined ? undefined : PATHS[groups.last];

  if (groups?.name === undefined || methods === undefined) {
    return;
  }

  const action = Object.hasOwn(methods, method) ? methods[method] : undefined;
  const allow = Object.keys(methods).join(", ");

  return {
    name: Option.getOrUndefined(decodedName(groups.name)),
    action,
    allow,
  };
};

export const NO_LOGIN = refuse(
  409,
  "The hub has no Cloudflare login. Connect one in the Marketplace on the hub page."
);

/** Publishing a machine or taking it off the internet, which needs a Cloudflare login. */
export const TUNNELS: ReadonlySet<Action> = new Set(["tunnel", "untunnel"]);

/** Whether two spellings name one machine. The hub tells machines apart without case. */
export const sameMachine = (name: string, other: string) =>
  name.toLowerCase() === other.toLowerCase();

const machinesNamed = (snapshot: Admitting, name: string) => {
  const spelled = snapshot.machines.filter((m) => m.name === name);

  return spelled.length > 0
    ? spelled
    : snapshot.machines.filter((m) => sameMachine(m.name, name));
};

/** The machines an admission looks in, and the Cloudflare login a tunnel needs. */
export type Admitting = Omit<Snapshot, "machines"> & {
  readonly machines: readonly (Machine & {
    readonly tunnel: { readonly url: string } | null;
  })[];
  readonly cloudflare: { readonly zone: string } | null;
};

interface Wanted<A extends Action> {
  readonly name: string | undefined;
  readonly action: A;
}

/**
 * What every request for a machine passes once the hub knows its caller may ask: the machine
 * exists, and its spoke trusts this hub. A tunnel also needs a Cloudflare login. A machine leaves
 * the hub only once it is off the internet, so its public address never outlives the hub's say over
 * it. The reply when it does not, or the machine.
 */
export const admitMachine = <A extends Action>(
  wanted: Wanted<A>,
  snapshot: Admitting
) => {
  const named =
    wanted.name === undefined ? [] : machinesNamed(snapshot, wanted.name);

  if (named.length === 0) {
    return refuse(404, "No machine has that name.");
  }

  const trusted = named.filter((m) => m.spoke === "trusted");

  if (trusted.length !== 1 || trusted[0] === undefined) {
    return refuse(
      409,
      named.some((m) => m.spoke === "untrusted")
        ? `${wanted.name} does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it.`
        : `The daemon on ${wanted.name} does not answer this hub, so nothing was done. Check that ${wanted.name} is on, then try again. If you code on it, run devbox up there.`
    );
  }

  const [machine] = trusted;

  if (TUNNELS.has(wanted.action) && snapshot.cloudflare === null) {
    return NO_LOGIN;
  }

  if (wanted.action === "leave" && machine.tunnel !== null) {
    return refuse(
      409,
      `${machine.name} is public at ${machine.tunnel.url}. Unpublish it first, then remove it.`
    );
  }

  return { ask: wanted.action, machine } satisfies {
    readonly ask: A;
    readonly machine: Machine;
  };
};

/** `admitMachine` for a request from the page, whose caller must be signed in. */
export const admit = (
  request: HubRequest,
  wanted: Wanted<Action>,
  snapshot: Admitting
) => (signedIn(request) ? admitMachine(wanted, snapshot) : signedOut(request));

const Paired = Schema.fromJsonString(
  Schema.Struct({
    url: Schema.String.pipe(
      Schema.check(Schema.isPattern(/^https?:\/\/\S+$/u))
    ),
  })
);

/**
 * The most of an apply's or an install's body the hub reads, as much as a spoke reads of what the
 * hub signs. The longest install the hub takes, four jump hosts with full-length names, every id
 * ticked and `MAX_SKILLS_CHARS` of skills, is about 3.7 KiB, and signed with a join code still
 * fits a spoke's read.
 */
export const MAX_APPLY_BYTES = 4096;

/**
 * The most characters of skills one apply or install may name, counted as the comma list a spoke
 * reads: every old id and eight refs of full length, or some fifty of the usual length.
 */
export const MAX_SKILLS_CHARS = 1760;

/** The actions whose request carries a body the hub reads. */
export const WITH_BODY: ReadonlySet<Action> = new Set([
  "apply",
  "install",
  "restart-unit",
  "project",
  "deploy",
  "project-secret",
  "backup-project",
  "database",
  "backup-database",
  "backup-memory",
  "copy",
  "sign-in",
  "clean",
  "link",
  "aside",
]);

const Applying = Schema.fromJsonString(
  Schema.Struct({
    agents: Schema.Array(Schema.Literals(AGENT_IDS)),
    apps: Schema.Array(Schema.Literals(APP_IDS)),
    tools: Schema.Array(Schema.String),
    skills: Schema.optionalKey(Schema.Array(Schema.String)),
    anyTool: Schema.optionalKey(Schema.Boolean),
  })
);

const Installing = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    user: Schema.String,
    host: Schema.String,
    port: Schema.Int,
    jump: Schema.NullOr(Schema.String),
    agents: Schema.Array(Schema.Literals(AGENT_IDS)),
    apps: Schema.Array(Schema.Literals(APP_IDS)),
    tools: Schema.Array(Schema.String),
    skills: Schema.optionalKey(Schema.Array(Schema.String)),
  })
);

const isEmpty = (list: readonly unknown[]) => list.length === 0;

const listed = (ids: readonly string[]) =>
  ids.length === 0 ? "none" : [...new Set(ids)].join(",");

const withSkills = (fields: Fields, skills: readonly string[] | undefined) => {
  if (skills === undefined) {
    return Result.succeed(fields);
  }

  const bad = skills.find((word) => Result.isFailure(refsOfWord(word)));

  if (bad !== undefined) {
    return Result.fail(
      refuse(
        400,
        `A skill is owner/repo for every skill in a repo, or owner/repo@skill for one. ${JSON.stringify(bad)} is neither.`
      )
    );
  }

  const list = listed(skills);

  if (list.length > MAX_SKILLS_CHARS) {
    return Result.fail(
      refuse(
        400,
        `Name fewer skills in one change. These make a list of ${list.length} characters, and ${MAX_SKILLS_CHARS} fit.`
      )
    );
  }

  return Result.succeed<Fields>({ ...fields, skills: list });
};

/** What a request that may name tools says of the machine it goes to. */
export type ToolsAt = Pick<Machine, "chosen" | "name">;

const withTools = (
  fields: Fields,
  tools: readonly string[],
  { chosen, name }: ToolsAt
) => {
  const others = tools.filter((id) => !isListedTool(id));
  const bad = others.find((id) => notATool(id) !== undefined);

  if (bad !== undefined) {
    return Result.fail(
      refuse(400, `${JSON.stringify(bad)} ${notATool(bad) ?? ""}.`)
    );
  }

  if (listed(others).length > MAX_OTHER_TOOLS_CHARS) {
    return Result.fail(
      refuse(
        400,
        `Name fewer tools in one change. These make a list of ${listed(others).length} characters, and ${MAX_OTHER_TOOLS_CHARS} fit.`
      )
    );
  }

  return others.length > 0 && chosen?.anyTool !== true
    ? Result.fail(
        refuse(
          409,
          `The devbox on ${name} is too old to take ${listed(others)}, so nothing was done. Update devbox on ${name}, then try again.`
        )
      )
    : Result.succeed<Fields>({ ...fields, tools: listed(tools) });
};

const TOO_LONG = refuse(413, "The hub does not read that much.", {
  connection: "close",
});

const STRICT = { onExcessProperty: "error" } as const;

const sentence = (why: string) =>
  `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;

/**
 * The most bytes the fields of one copy take as the hub signs them, and of one install with its join
 * code, so that the signed request fits a spoke's read. A page with more accounts than fit asks for them in turn.
 */
export const MAX_COPY_BYTES = 3840;

const LONGEST_JOIN = '"join":"",'.length + 128;

const INSTALL_TOO_LONG = refuse(
  400,
  "That is more than one install takes. Choose fewer tools or skills now, and add the others once the machine is there."
);

const bytesOf = (fields: Fields) =>
  new TextEncoder().encode(JSON.stringify(fields)).length;

const applyFields = (body: string, machine: ToolsAt) =>
  Option.match(Schema.decodeUnknownOption(Applying)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"agents": [...], "apps": [...], "tools": [...], "skills": [...]}, the first three naming only ids devbox knows, and for a tool any name mise has. "skills" may be left out.'
        )
      ),
    onSome: ({ agents, anyTool, apps, skills, tools }) => {
      const named: Fields = { agents: listed(agents), apps: listed(apps) };

      return Result.flatMap(
        withTools(
          anyTool === true && machine.chosen?.anyTool === true
            ? { ...named, anyTool: "yes" }
            : named,
          tools,
          machine
        ),
        (fields) => withSkills(fields, skills)
      );
    },
  });

const installFields = (body: string, machine: ToolsAt) =>
  Option.match(Schema.decodeUnknownOption(Installing)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"name", "user", "host", "port", "jump", "agents": [...], "apps": [...], "tools": [...], "skills": [...]}, with jump null or [user@]host[:port] hops. "skills" may be left out.'
        )
      ),
    onSome: ({ agents, apps, host, jump, name, port, skills, tools, user }) => {
      const direct: Fields = {
        name,
        user,
        host,
        port: String(port),
        agents: listed(agents),
        apps: listed(apps),
      };

      const target =
        jump === null || jump === "" ? direct : { ...direct, jump };

      return Result.match(targetOf(target), {
        onFailure: (why) => Result.fail(refuse(400, sentence(why))),
        onSuccess: () =>
          Result.filterOrFail(
            Result.flatMap(withTools(target, tools, machine), (fields) =>
              withSkills(fields, skills)
            ),
            (fields) => bytesOf(fields) + LONGEST_JOIN <= MAX_COPY_BYTES,
            () => INSTALL_TOO_LONG
          ),
      });
    },
  });

const Copying = Schema.fromJsonString(
  Schema.Struct({
    agents: Schema.Array(Schema.Literals(AGENT_IDS)),
    apps: Schema.Array(Schema.Literals(APP_IDS)),
    tools: Schema.Array(Schema.String),
    skills: Schema.Array(Schema.String),
    accounts: Schema.Array(AccountToAdd),
    restart: Schema.optionalKey(Schema.Boolean),
  })
);

const COPY_REFUSED = refuse(
  400,
  'Send {"agents": [...], "apps": [...], "tools": [...], "skills": [...], "accounts": [{"id", "driver", "name", "color"}]}, each what to add. A "color" may be left out, and "restart": true lets T3 Code restart there.'
);

const NOTHING_NAMED = refuse(400, "Name at least one thing to copy.");

const COPY_TOO_LONG = refuse(
  400,
  "That is more than one copy takes. Copy fewer accounts or skills at once."
);

/** The fields of the copy that `body` asks for, or the reply that refuses it. */
export const copyFields = (body: string, machine: ToolsAt) =>
  Option.match(Schema.decodeUnknownOption(Copying)(body, STRICT), {
    onNone: () => Result.fail(COPY_REFUSED),
    onSome: ({ accounts, restart, skills, ...ids }) => {
      if ([accounts, skills, ...Object.values(ids)].every(isEmpty)) {
        return Result.fail(NOTHING_NAMED);
      }

      const names = JSON.stringify(accounts);

      if (Result.isFailure(parseAccounts(names))) {
        return Result.fail(refuse(400, sentence(ACCOUNTS_REFUSED)));
      }

      const named: Fields = {
        agents: listed(ids.agents),
        apps: listed(ids.apps),
        accounts: names,
        restart: restart === true ? "yes" : "no",
      };

      return Result.filterOrFail(
        Result.flatMap(withTools(named, ids.tools, machine), (fields) =>
          withSkills(fields, skills)
        ),
        (fields) => bytesOf(fields) <= MAX_COPY_BYTES,
        () => COPY_TOO_LONG
      );
    },
  });

const Restarting = Schema.fromJsonString(
  Schema.Struct({ unit: Schema.String })
);

const restartFields = (body: string) =>
  Option.match(Schema.decodeUnknownOption(Restarting)(body, STRICT), {
    onNone: () => Result.fail(refuse(400, 'Send {"unit": "<name>.service"}.')),
    onSome: ({ unit }) =>
      Result.match(restartOf({ unit }), {
        onFailure: (why) => Result.fail(refuse(400, sentence(why))),
        onSuccess: () => Result.succeed<Fields>({ unit }),
      }),
  });

const journalFields = (url: string) => {
  const query = new URL(url, "http://hub").searchParams;

  const fields: Fields = {
    unit: query.get("unit") ?? "",
    lines: query.get("lines") ?? "",
  };

  return Result.match(journalReadOf(fields), {
    onFailure: (why) => Result.fail(refuse(400, sentence(why))),
    onSuccess: () => Result.succeed(fields),
  });
};

const logFields = (url: string) => {
  const query = new URL(url, "http://hub").searchParams;

  const fields: Fields = {
    run: query.get("run") ?? "",
    from: query.get("from") ?? "",
  };

  return Result.match(logReadOf(fields), {
    onFailure: () =>
      Result.fail(
        refuse(
          400,
          "Ask for ?run=<id>&from=<byte>, with an id the machine gave."
        )
      ),
    onSuccess: () => Result.succeed(fields),
  });
};

/**
 * Who asked, for a release asked for from the page by an account whose login `AskedBy` does not
 * take. No GitHub login holds a space, so no account can be named this.
 */
export const HUB_PAGE = "hub page";

const askedBy = (caller: Caller) =>
  caller.kind === "signed-in"
    ? Option.getOrElse(
        Schema.decodeUnknownOption(AskedBy)(caller.user.login),
        () => HUB_PAGE
      )
    : HUB_PAGE;

const orRefused = <T>(
  read: Result.Result<T, string>,
  fieldsOf: (value: T) => Fields
) =>
  Result.match(read, {
    onFailure: (why) => Result.fail(refuse(400, sentence(why))),
    onSuccess: (value) => Result.succeed(fieldsOf(value)),
  });

const forRelease = (release: string | null) =>
  release === null ? {} : { release };

/** The signed fields of a deploy or a rollback, as `deployAskOf` reads them on the machine. */
export const deployFields = ({ by, project, release }: DeployAsk) =>
  ({ project, by, ...forRelease(release) }) satisfies Fields;

/** The signed fields of a read of a project's log, as `projectLogReadOf` reads them there. */
export const projectLogFields = ({
  lines,
  log,
  project,
  release,
}: ProjectLogRead) =>
  ({
    project,
    log,
    lines: String(lines),
    ...forRelease(release),
  }) satisfies Fields;

const projectFields = (body: string, by: string) =>
  orRefused(projectAskOf({ spec: body, by }), ({ spec }) => ({
    spec: JSON.stringify(spec),
    by,
  }));

const removeFields = (url: string) => {
  const query = new URL(url, "http://hub").searchParams;

  return orRefused(
    projectNamed({ project: query.get("project") ?? "" }),
    ({ project }) => ({ project })
  );
};

const DeployAsked = Schema.fromJsonString(
  Schema.Struct({
    project: Schema.String,
    release: Schema.optionalKey(Schema.String),
  })
);

const deployFieldsIn = (body: string, by: string) =>
  Option.match(Schema.decodeUnknownOption(DeployAsked)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"project": "<name>"}, or {"project": "<name>", "release": "<id>"} to go back to the release the machine kept.'
        )
      ),
    onSome: (asked) => orRefused(deployAskOf({ ...asked, by }), deployFields),
  });

const projectLogFieldsIn = (url: string) => {
  const query = new URL(url, "http://hub").searchParams;
  const release = query.get("release") ?? "";

  return orRefused(
    projectLogReadOf({
      project: query.get("project") ?? "",
      log: query.get("log") ?? "",
      lines: query.get("lines") ?? "",
      ...forRelease(release === "" ? null : release),
    }),
    projectLogFields
  );
};

const SecretAsked = Schema.fromJsonString(
  Schema.Struct({
    project: Schema.String,
    name: Schema.String,
    sealed: Schema.NullOr(Schema.String),
  })
);

const secretFieldsIn = (body: string) =>
  Option.match(Schema.decodeUnknownOption(SecretAsked)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"project": "<name>", "name": "<name>", "sealed": "<sealed value>"}, or null as "sealed" to remove the secret.'
        )
      ),
    onSome: ({ name, project, sealed }) => {
      const fields =
        sealed === null ? { name, project } : { name, project, sealed };

      return orRefused(secretAskOf(fields), () => fields);
    },
  });

const BackupAsked = Schema.fromJsonString(
  Schema.Struct({ project: Schema.String })
);

const backupFieldsIn = (body: string) =>
  Option.match(Schema.decodeUnknownOption(BackupAsked)(body, STRICT), {
    onNone: () => Result.fail(refuse(400, 'Send {"project": "<name>"}.')),
    onSome: (asked) => orRefused(projectNamed(asked), (named) => named),
  });

const DatabaseAsked = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      act: Schema.Literal("make"),
      database: Schema.String,
      engine: Schema.String,
      version: Schema.String,
    }),
    Schema.Struct({
      act: Schema.Literal("update"),
      database: Schema.String,
    }),
    Schema.Struct({
      act: Schema.Literal("connect"),
      database: Schema.String,
      project: Schema.String,
      env: Schema.optionalKey(Schema.String),
      replace: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({
      act: Schema.Literal("disconnect"),
      database: Schema.String,
      project: Schema.String,
    }),
  ])
);

const databaseFieldsIn = (body: string, by: string) =>
  Option.match(Schema.decodeUnknownOption(DatabaseAsked)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"act": "make", "database": "<name>", "engine": "postgresql", "version": "18"}, {"act": "update", "database": "<name>"}, {"act": "connect", "database": "<name>", "project": "<name>"} or {"act": "disconnect", "database": "<name>", "project": "<name>"}. A connect may add "env", DATABASE_URL unless you name another, and "replace": true.'
        )
      ),
    onSome: (asked) => {
      const sent: Fields =
        asked.act === "connect"
          ? {
              ...asked,
              by,
              env: asked.env ?? USUAL_ENV,
              replace: asked.replace === true ? "yes" : "no",
            }
          : { ...asked, by };

      return orRefused(databaseAskOf(sent), () => sent);
    },
  });

const DatabaseBackupAsked = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      act: Schema.Literal("dump"),
      database: Schema.String,
    }),
    Schema.Struct({
      act: Schema.Literal("restore"),
      database: Schema.String,
      from: Schema.String,
      dump: Schema.optionalKey(Schema.String),
      without: Schema.optionalKey(Schema.NonEmptyArray(Schema.String)),
      engine: Schema.String,
      version: Schema.String,
    }),
  ])
);

const databaseBackupFieldsIn = (body: string, by: string) =>
  Option.match(Schema.decodeUnknownOption(DatabaseBackupAsked)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"act": "dump", "database": "<name>"} or {"act": "restore", "database": "<new name>", "from": "<name>", "engine": "postgresql", "version": "18"}. A restore may add "dump", the id of one, and takes the newest without it, and "without", a list of projects to leave out.'
        )
      ),
    onSome: (asked) => {
      if (asked.act === "dump") {
        const sent: Fields = { ...asked, by };

        return orRefused(databaseBackupAskOf(sent), () => sent);
      }

      const { without, ...named } = asked;
      const whole: Fields = { ...named, by, dump: asked.dump ?? "latest" };

      const sent: Fields =
        without === undefined
          ? whole
          : { ...whole, without: without.join(",") };

      return orRefused(databaseBackupAskOf(sent), () => sent);
    },
  });

const Sealed = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[A-Za-z0-9_-]+$/u),
    Schema.isMaxLength(MOST_SEALED_CHARS)
  )
);

const MemoryBackupAsked = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      act: Schema.Literal("turn-on"),
      settings: Schema.optionalKey(Sealed),
    }),
    Schema.Struct({ act: Schema.Literals(["run", "turn-off"]) }),
    Schema.Struct({ act: Schema.Literal("restore"), snapshot: SnapshotId }),
  ])
);

const memoryBackupFieldsIn = (body: string) =>
  Option.match(Schema.decodeUnknownOption(MemoryBackupAsked)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"act": "turn-on", "settings": "<sealed settings>"}, {"act": "run"}, {"act": "restore", "snapshot": "<id>"} or {"act": "turn-off"}. A turn-on without "settings" uses the ones the machine kept.'
        )
      ),
    onSome: (asked) => Result.succeed<Fields>(asked),
  });

const SigningIn = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      act: Schema.Literals(["start", "look", "stop"]),
      account: AccountId,
    }),
    Schema.Struct({
      act: Schema.Literal("code"),
      account: AccountId,
      code: PastedCode,
    }),
  ])
);

const signInFields = (body: string) =>
  Option.match(Schema.decodeUnknownOption(SigningIn)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"act": "start", "account": "<id>"}, the same with "look" or "stop", or {"act": "code", "account": "<id>", "code": "<the code the agent\'s page gave>"}.'
        )
      ),
    onSome: (asked) => {
      const named: Fields = { act: asked.act, name: asked.account };

      return Result.succeed<Fields>(
        asked.act === "code" ? { ...named, token: asked.code } : named
      );
    },
  });

const Cleaning = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ act: Schema.Literal("look") }),
    Schema.Struct({ act: Schema.Literal("list"), from: Schema.Int }),
    Schema.Struct({
      act: Schema.Literal("clear"),
      list: Schema.String,
      lines: Schema.Array(Schema.Union([Schema.Literals(CLEARED), Schema.Int])),
    }),
  ])
);

const cleanFields = (body: string) => {
  const sent = Option.map(
    Schema.decodeUnknownOption(Cleaning)(body, STRICT),
    (asked) => {
      if (asked.act === "look") {
        return asked satisfies Fields;
      }

      return asked.act === "list"
        ? ({ act: asked.act, from: String(asked.from) } satisfies Fields)
        : ({ ...asked, lines: asked.lines.join(",") } satisfies Fields);
    }
  );

  return Option.match(
    Option.filter(sent, (fields) => Result.isSuccess(cleanAskOf(fields))),
    {
      onNone: () =>
        Result.fail(
          refuse(
            400,
            'Send {"act": "look"}, {"act": "list", "from": 0} or {"act": "clear", "list": "<the name of the list>", "lines": ["worktrees", 12]}, where "lines" names kinds and numbers of that list, each once.'
          )
        ),
      onSome: (fields) => Result.succeed<Fields>(fields),
    }
  );
};

const removeDatabaseFields = (url: string) => {
  const query = new URL(url, "http://hub").searchParams;

  return orRefused(
    databaseNamed({ database: query.get("database") ?? "" }),
    ({ database }) => ({ database })
  );
};

const FROM_THE_ADDRESS: Partial<
  Record<Action, (url: string) => Result.Result<Fields, Reply>>
> = {
  log: logFields,
  journal: journalFields,
  "remove-project": removeFields,
  "remove-database": removeDatabaseFields,
  "project-log": projectLogFieldsIn,
};

const PlacesSent = Schema.Union([
  Schema.Literal("all"),
  Schema.Array(Schema.Int),
]);

const Linking = Schema.fromJsonString(
  Schema.Struct({
    act: Schema.Literals(LINK_ACTS),
    list: Schema.String,
    skills: PlacesSent,
    accounts: PlacesSent,
  })
);

const linkFieldsIn = (body: string) => {
  const sent = Option.map(
    Schema.decodeUnknownOption(Linking)(body, STRICT),
    ({ list, ...asked }) => linkFields({ ...asked, rev: list })
  );

  return Option.match(
    Option.filter(sent, (fields) => Result.isSuccess(linkAskOf(fields))),
    {
      onNone: () =>
        Result.fail(
          refuse(
            400,
            'Send {"act": "link" or "unlink", "list": "<the rev of the list>", "skills": [0, 12], "accounts": [1]}, where both name places in that list, each once, or are "all".'
          )
        ),
      onSome: (fields) => Result.succeed<Fields>(fields),
    }
  );
};

const Moving = Schema.fromJsonString(
  Schema.Struct({
    act: Schema.Literals(ASIDE_ACTS),
    list: Schema.String,
    at: Schema.Int,
  })
);

const asideFieldsIn = (body: string) => {
  const sent = Option.map(
    Schema.decodeUnknownOption(Moving)(body, STRICT),
    ({ list, ...asked }) => asideFields({ ...asked, rev: list })
  );

  return Option.match(
    Option.filter(sent, (fields) => Result.isSuccess(asideAskOf(fields))),
    {
      onNone: () =>
        Result.fail(
          refuse(
            400,
            'Send {"act": "off" or "back", "list": "<the rev of the list>", "at": 12}, where at is one place in that list.'
          )
        ),
      onSome: (fields) => Result.succeed<Fields>(fields),
    }
  );
};

/**
 * What the spoke is sent for an action, from the page's request, or the reply that refuses it. An
 * apply's body names agents and apps devbox lists, tools, and maybe skills on GitHub. A tool is one
 * devbox lists, or a name mise may have by `notATool`, which goes only to a `machine` whose devbox
 * says it takes any: an older one would refuse the whole list, and the page may not know that. An install's
 * names those and where to reach the new machine, each value as narrow as the page allows. Each
 * skill is a ref by `skillRefOf` in fields.ts or an id devbox took before refs, and they go on as
 * sent in one comma list of at most `MAX_SKILLS_CHARS` characters, which the spoke parses again. A
 * log read names a run and a byte in its query. A restart's body names a unit by `restartOf` in
 * fields.ts, and a journal read's query a unit and its lines by `journalReadOf`, the same checks
 * devboxd makes again. A project's requests are read by project.ts the same way, and who asks for a
 * release is the caller's GitHub login, which a body that names it is refused for. A copy names what
 * to add by the ids an apply does, and each agent account by `AccountToAdd`, which has no room for a
 * path, a command or a setting. A sign-in names one account by its id, and the code a person pasted
 * goes on in `token`. One to clear names a list and what goes from it, as `cleanAskOf` reads it.
 * One to link skills names places in the list the person saw, as `linkAskOf` reads it, and one to take
 * a skill off or put it back names one place, as `asideAskOf` does.
 * Anything else is refused before anything is signed.
 */
export const fieldsFor = (
  action: Action,
  request: Pick<HubRequest, "body" | "caller" | "url">,
  machine: ToolsAt
) => {
  const fromTheAddress = FROM_THE_ADDRESS[action];

  if (fromTheAddress !== undefined) {
    return fromTheAddress(request.url);
  }

  if (!WITH_BODY.has(action)) {
    return Result.succeed<Fields>({});
  }

  if (request.body === null) {
    return Result.fail(TOO_LONG);
  }

  if (action === "restart-unit") {
    return restartFields(request.body);
  }

  if (action === "project") {
    return projectFields(request.body, askedBy(request.caller));
  }

  if (action === "deploy") {
    return deployFieldsIn(request.body, askedBy(request.caller));
  }

  if (action === "project-secret") {
    return secretFieldsIn(request.body);
  }

  if (action === "backup-project") {
    return backupFieldsIn(request.body);
  }

  if (action === "database") {
    return databaseFieldsIn(request.body, askedBy(request.caller));
  }

  if (action === "backup-database") {
    return databaseBackupFieldsIn(request.body, askedBy(request.caller));
  }

  if (action === "backup-memory") {
    return memoryBackupFieldsIn(request.body);
  }

  if (action === "copy") {
    return copyFields(request.body, machine);
  }

  if (action === "sign-in") {
    return signInFields(request.body);
  }

  if (action === "clean") {
    return cleanFields(request.body);
  }

  if (action === "link") {
    return linkFieldsIn(request.body);
  }

  if (action === "aside") {
    return asideFieldsIn(request.body);
  }

  return action === "install"
    ? installFields(request.body, machine)
    : applyFields(request.body, machine);
};

/** An action a machine's spoke or devboxd answers by itself, with no Cloudflare step around it. */
export type SpokeAction = Exclude<Action, "tunnel" | "untunnel">;

interface SpokeRule {
  /** How long the hub waits for the spoke's answer to the signed request. */
  readonly timeoutMs: number;
  readonly took: (body: string, name: string) => Option.Option<Reply>;
  readonly failed: (name: string) => string;
}

const StartedRun = Schema.Struct({
  run: Schema.String.pipe(Schema.check(Schema.isPattern(RUN_ID))),
});

const Started = Schema.fromJsonString(StartedRun);

const startedReply = (body: string) =>
  Option.some(
    json(
      202,
      Option.match(Schema.decodeUnknownOption(Started)(body), {
        onNone: () => ({ asked: true }),
        onSome: ({ run }) => ({ asked: true, run }),
      })
    )
  );

const Logged = Schema.fromJsonString(
  Schema.Struct({
    from: Schema.Int,
    next: Schema.Int,
    lines: Schema.Array(Schema.String),
    live: Schema.NullOr(Schema.String),
    more: Schema.Boolean,
    status: Schema.String,
    endedAt: Schema.NullOr(Schema.String),
    code: Schema.NullOr(Schema.Int),
  })
);

const Restarted = Schema.fromJsonString(
  Schema.Struct({ restarted: Schema.String })
);

const Rebooting = Schema.fromJsonString(
  Schema.Struct({ rebooting: Schema.Literal(true) })
);

const UpdatesStarted = Schema.fromJsonString(
  Schema.Struct({ started: Schema.String })
);

/** The lines of a unit's journal, as a machine answers a read and the hub passes them on. */
export const JournalLines = Schema.fromJsonString(
  Schema.Struct({
    unit: Schema.String,
    lines: Schema.Array(Schema.String),
    cut: Schema.Boolean,
  })
);

const DeployTaken = Schema.fromJsonString(Deploying);

const deployingReply = (body: string) =>
  Option.map(
    Schema.decodeUnknownOption(DeployTaken)(body),
    ({ project, release }) => json(202, { project, release })
  );

const ProjectGone = Schema.fromJsonString(RemovedProject);

const SecretTaken = Schema.fromJsonString(SecretWritten);

const BackupStarted = Schema.fromJsonString(BackingUp);

const DatabaseTaken = Schema.fromJsonString(SettlingDatabase);

const DatabaseGone = Schema.fromJsonString(RemovedDatabase);

/** The lines of a project's log and the project, as a machine answers and the hub passes them on. */
export const ProjectLogLines = Schema.fromJsonString(ProjectLog);

const ConnectionsTold = Schema.fromJsonString(SentConnections);

const Left = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ left: Schema.Literal(true) }),
    Schema.Struct({
      asked: Schema.Literal(true),
      run: Schema.String.pipe(Schema.check(Schema.isPattern(RUN_ID))),
    }),
  ])
);

const SignInTold = Schema.fromJsonString(
  Schema.Struct({ signIn: SignInState })
);

const signInReply = (name: string, state: SignInState) => {
  if (state.at === "failed") {
    return json(409, {
      ...state,
      error: `Nobody was signed in on ${name}.`,
    });
  }

  return json(state.at === "signed-in" ? 200 : 202, state);
};

const CleanTold = Schema.fromJsonString(
  Schema.Union([
    CleanPage,
    StartedRun,
    Schema.Struct({ looking: Schema.Literal(true) }),
    Schema.Struct({ looked: Schema.String }),
  ])
);

const isAccepted = (told: typeof CleanTold.Type) =>
  "run" in told || "looking" in told;

const SignInEnd = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ at: Schema.Literal("signed-in") }),
    Schema.Struct({
      at: Schema.Literal("failed"),
      why: Schema.Literals(SIGN_IN_FAILURES),
    }),
  ])
);

/** How the sign-in that `reply` tells the page about ended. None while it goes on. */
export const signInEnd = ({ body }: Pick<Reply, "body">) =>
  Schema.decodeUnknownOption(SignInEnd)(body);

/** What the hub makes of a spoke's answer to each action it answers by itself. */
export const SPOKE_ACTIONS: Readonly<Record<SpokeAction, SpokeRule>> = {
  update: {
    timeoutMs: 5000,
    took: startedReply,
    failed: (name) => `${name} did not take the update.`,
  },
  pair: {
    timeoutMs: PAIR_MS + 5000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Paired)(body), ({ url }) =>
        json(200, { url })
      ),
    failed: (name) => `${name} gave no pairing link.`,
  },
  apply: {
    timeoutMs: 5000,
    took: startedReply,
    failed: (name) => `${name} did not take the change.`,
  },
  install: {
    timeoutMs: 5000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Started)(body), ({ run }) =>
        json(202, { run })
      ),
    failed: (name) => `${name} did not start the install.`,
  },
  log: {
    timeoutMs: 5000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Logged)(body), (chunk) =>
        json(200, chunk)
      ),
    failed: (name) => `${name} gave no log for that run.`,
  },
  board: {
    timeoutMs: 8000,
    took: (body) =>
      Option.map(
        Schema.decodeUnknownOption(Schema.fromJsonString(BoardRead))(body),
        (read) => json(200, read)
      ),
    failed: (name) => `${name} gave no Board this hub can read.`,
  },
  leave: {
    timeoutMs: 5000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Left)(body), (left) =>
        json(200, { left: true, run: "run" in left ? left.run : null })
      ),
    failed: (name) => `${name} did not leave this hub.`,
  },
  "restart-unit": {
    timeoutMs: 30_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Restarted)(body), ({ restarted }) =>
        json(200, { restarted })
      ),
    failed: (name) => `${name} did not restart the unit.`,
  },
  reboot: {
    timeoutMs: 5000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Rebooting)(body), () =>
        json(202, { rebooting: true })
      ),
    failed: (name) => `${name} did not take the reboot.`,
  },
  updates: {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(
        Schema.decodeUnknownOption(UpdatesStarted)(body),
        ({ started }) => json(202, { started })
      ),
    failed: (name) => `${name} did not start its security updates.`,
  },
  journal: {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(JournalLines)(body), (read) =>
        json(200, read)
      ),
    failed: (name) => `${name} gave no journal for that unit.`,
  },
  project: {
    timeoutMs: 20_000,
    took: deployingReply,
    failed: (name) => `${name} did not take the project.`,
  },
  "remove-project": {
    timeoutMs: 70_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(ProjectGone)(body), ({ removed }) =>
        json(200, { removed })
      ),
    failed: (name) => `${name} did not remove the project.`,
  },
  deploy: {
    timeoutMs: 20_000,
    took: deployingReply,
    failed: (name) => `${name} did not start the deploy.`,
  },
  "project-log": {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(ProjectLogLines)(body), (read) =>
        json(200, read)
      ),
    failed: (name) => `${name} gave no log for that project.`,
  },
  "project-secret": {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(SecretTaken)(body), (written) =>
        json(200, written)
      ),
    failed: (name) => `${name} did not take the secret.`,
  },
  "backup-project": {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(BackupStarted)(body), (started) =>
        json(202, started)
      ),
    failed: (name) => `${name} did not start the backup.`,
  },
  database: {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(DatabaseTaken)(body), (taken) =>
        json(202, taken)
      ),
    failed: (name) => `${name} did not take the database.`,
  },
  "backup-database": {
    timeoutMs: 20_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(DatabaseTaken)(body), (taken) =>
        json(202, taken)
      ),
    failed: (name) => `${name} did not start that.`,
  },
  "backup-memory": {
    timeoutMs: 8000,
    took: startedReply,
    failed: (name) => `${name} did not take that.`,
  },
  copy: {
    timeoutMs: 5000,
    took: startedReply,
    failed: (name) => `${name} did not take the copy.`,
  },
  "sign-in": {
    timeoutMs: 6000,
    took: (body, name) =>
      Option.map(Schema.decodeUnknownOption(SignInTold)(body), ({ signIn }) =>
        signInReply(name, signIn)
      ),
    failed: (name) =>
      `${name} answered with something else than the sign-in this hub knows, so it shows no link.`,
  },
  clean: {
    timeoutMs: 8000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(CleanTold)(body), (told) =>
        json(isAccepted(told) ? 202 : 200, told)
      ),
    failed: (name) => `${name} gave no answer this hub can read.`,
  },
  link: {
    timeoutMs: 8000,
    took: (body) =>
      Option.map(
        Schema.decodeUnknownOption(Schema.fromJsonString(LinkTold))(body),
        (told) => json(200, told)
      ),
    failed: (name) => `${name} gave no answer this hub can read.`,
  },
  aside: {
    timeoutMs: 8000,
    took: (body) =>
      Option.map(
        Schema.decodeUnknownOption(Schema.fromJsonString(AsideTold))(body),
        (told) => json(200, told)
      ),
    failed: (name) => `${name} gave no answer this hub can read.`,
  },
  "remove-database": {
    timeoutMs: 70_000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(DatabaseGone)(body), (gone) =>
        json(200, gone)
      ),
    failed: (name) => `${name} did not remove the database.`,
  },
  connections: {
    timeoutMs: 25_000,
    took: (body) =>
      Option.map(
        Option.flatMap(
          Schema.decodeUnknownOption(ConnectionsTold)(body),
          unpacked
        ),
        (told) => json(200, told)
      ),
    failed: (name) => `${name} did not tell its connections.`,
  },
};

const MAY_HAVE_RUN =
  "it may have acted on the request. Activity on its page shows whether a run started.";

const MAY_HAVE_DEPLOYED =
  "it may have started the deploy. The project's releases show whether it did.";

const MAY_HAVE: Partial<Record<Do, string>> = {
  update: MAY_HAVE_RUN,
  apply: MAY_HAVE_RUN,
  copy: MAY_HAVE_RUN,
  install: MAY_HAVE_RUN,
  tunnel: MAY_HAVE_RUN,
  untunnel: MAY_HAVE_RUN,
  leave: "it may have left this hub. Try again to make sure.",
  "restart-unit":
    "it may have restarted the unit. Read its journal before you try again.",
  reboot: "it may be rebooting. It shows as offline until it is back.",
  updates: `it may have started its security updates. The journal of ${UPDATES_UNIT} on it shows whether it did.`,
  project: MAY_HAVE_DEPLOYED,
  deploy: MAY_HAVE_DEPLOYED,
  "remove-project":
    "it may have removed the project. The project leaves the page once it is gone.",
  "project-secret":
    "it may have written the secret. Writing it again does no harm.",
  "backup-project":
    "it may have started the backup. The project's page shows whether one runs.",
  database:
    "it may have started. The databases it reports show whether it did.",
  "backup-database":
    "it may have started. The databases it reports show whether it did.",
  "backup-memory":
    "it may have started. Its row here shows within a minute whether it did.",
  clean:
    "it may have started to clear. Storage shows within a minute whether it did.",
  link: "it may have done it. The list of its skills shows whether it did.",
  aside: "it may have done it. The list of its skills shows whether it did.",
  "remove-database":
    "it may have removed the database. It leaves the machine's report once it is gone.",
};

/**
 * What a page reads when no answer came to the signed request, which the machine may have taken:
 * `why`, such as `edge-7 did not answer`, and what may have come of it. Only an action that
 * changes nothing is safe to just try again.
 */
export const lost = (action: Do, why: string, fields: Fields = {}) => {
  const isRead = action === "clean" && fields.act !== "clear";
  const mayHave = isRead ? undefined : MAY_HAVE[action];

  return mayHave === undefined
    ? `${why}. Try again.`
    : `${why}, and ${mayHave}`;
};

const Refused = Schema.fromJsonString(Schema.Struct({ error: Schema.String }));

/** What a spoke or an agent answers, with 400, to a request it is too old to know. */
export const UNKNOWN_TO_AN_OLDER_SPOKE = "this spoke does not do that";

const BAD_REQUEST = 400;

const UNAUTHORIZED = 401;

const FORBIDDEN = 403;

const NOT_FOUND = 404;

const CONFLICT = 409;

/** What a page reads when a machine's list is another than the one the person saw. */
export const LIST_GONE = 412;

const SERVER_ERROR = 500;

const BAD_GATEWAY = 502;

const UNAVAILABLE = 503;

const GATEWAY_TIMEOUT = 504;

const TOO_MANY_REQUESTS = 429;

interface Refusal {
  readonly status: number;
  readonly error: string;
}

/** Why a machine refused a request, when it says so. */
export const refusalOf = (answered: Option.Option<Answer>) =>
  Option.flatMap(answered, (a) =>
    Option.map(
      Schema.decodeUnknownOption(Refused)(a.body),
      ({ error }) => ({ status: a.status, error }) satisfies Refusal
    )
  );

interface KnownRefusal {
  readonly status: number;
  readonly is: (error: string, action: SpokeAction) => boolean;
  readonly reply: number;
  readonly say: (name: string, action: SpokeAction) => string;
}

const saying = (text: string) => (error: string) => error === text;

const isFromAnOlderDevboxd =
  (...whys: readonly string[]) =>
  (error: string, action: SpokeAction) =>
    isRootOp(action) && whys.includes(error);

const DOING = {
  apply: "changing what it has",
  aside: "taking skills off",
  "backup-database": "backing a database up or restoring one",
  "backup-memory": "backing up what agents remember",
  "backup-project": "backing a project up",
  board: "showing its Board",
  clean: "clearing disk space",
  connections: "telling what it talks to",
  copy: "adding what another machine has",
  database: "setting up a database",
  deploy: "deploying",
  install: "installing devbox on another machine",
  journal: "showing a journal",
  leave: "leaving a hub",
  link: "linking skills for more accounts",
  log: "showing the log of a run",
  pair: "making a pairing link",
  project: "setting up a project",
  "project-log": "showing what a project printed",
  "project-secret": "writing a project's secrets",
  reboot: "rebooting",
  "remove-database": "removing a database",
  "remove-project": "removing a project",
  "restart-unit": "restarting a service",
  "sign-in": "signing in to an agent account",
  update: "updating itself",
  updates: "installing security updates",
} as const satisfies Record<SpokeAction, string>;

const olderDevboxd = (name: string, action: SpokeAction) =>
  `The devboxd on ${name} is too old for ${DOING[action]}, so nothing was done. Root on ${name} updates it with the install command, which docs/daemon.md has in full. Then try again.`;

/** Each refusal the hub knows from a machine, and what a person reads of it. */
export const KNOWN_REFUSALS: readonly KnownRefusal[] = [
  {
    status: CONFLICT,
    is: isFromAnOlderDevboxd(NO_WORKSPACE, AGENT_NOT_CONNECTED),
    reply: CONFLICT,
    say: olderDevboxd,
  },
  {
    status: FORBIDDEN,
    is: isFromAnOlderDevboxd(WORKSPACE_NOT_ALLOWED),
    reply: CONFLICT,
    say: olderDevboxd,
  },
  {
    status: BAD_REQUEST,
    is: saying(UNKNOWN_TO_AN_OLDER_SPOKE),
    reply: CONFLICT,
    say: (name, action) =>
      isRootOp(action)
        ? `${name} does not run devboxd, which a hub needs for ${DOING[action]}, so nothing was done. docs/daemon.md says how to install it.`
        : `${name} runs an older devbox. Update it, then try again.`,
  },
  {
    status: NOT_FOUND,
    is: saying(NO_ACCOUNT_TO_SIGN_IN),
    reply: NOT_FOUND,
    say: (name) =>
      `T3 Code on ${name} has no such account that this hub can sign in. One in a folder somebody chose is signed in on ${name} itself.`,
  },
  {
    status: NOT_FOUND,
    is: saying(NO_SIGN_IN),
    reply: NOT_FOUND,
    say: (name) => `That sign-in no longer waits on ${name}. Start it again.`,
  },
  {
    status: CONFLICT,
    is: saying(ALREADY_RUNNING),
    reply: CONFLICT,
    say: (name) =>
      `${name} is already running something this hub asked for. Activity on its page shows how that run goes.`,
  },
  {
    status: CONFLICT,
    is: saying(NOT_RECORDED),
    reply: CONFLICT,
    say: (name) =>
      `${name} has no record of how devbox up set it up. Run devbox up on ${name} once, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(CLEAN_LIST_OLD),
    reply: LIST_GONE,
    say: (name) =>
      `${name} has looked again since, so nothing went. Check what its new list says, then clear.`,
  },
  {
    status: CONFLICT,
    is: saying(CLEAN_NOT_LOOKED),
    reply: LIST_GONE,
    say: (name) => `${name} has no list yet. Look again, then clear.`,
  },
  {
    status: CONFLICT,
    is: saying(CLEAN_BUSY),
    reply: CONFLICT,
    say: (name) =>
      `${name} is looking or clearing already. Try again when it is done.`,
  },
  {
    status: CONFLICT,
    is: saying(CLEAN_NO_LINE),
    reply: LIST_GONE,
    say: (name) =>
      `The list of ${name} has no such line, so nothing went. Look again, then clear.`,
  },
  {
    status: BAD_REQUEST,
    is: saying(CLEAN_REFUSED),
    reply: CONFLICT,
    say: (name) =>
      `${name} runs another devbox than this hub and did nothing. Update it, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(SKILLS_CHANGED),
    reply: LIST_GONE,
    say: (name) =>
      `The skills of ${name} changed since, so nothing was done. Check its new list, then try again.`,
  },
  {
    status: BAD_REQUEST,
    is: saying(LINK_REFUSED),
    reply: CONFLICT,
    say: (name) =>
      `${name} runs another devbox than this hub and did nothing. Update it, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(LINKS_UNREADABLE),
    reply: CONFLICT,
    say: (name) =>
      `${name} cannot read which skills were linked from here, so nothing was done. That is in ~/.config/devbox/skill-links.json on it.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(LINKS_UNWRITTEN),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} could not write down which skills are linked from here, so it changed nothing. Its disk may be full.`,
  },
  {
    status: BAD_REQUEST,
    is: saying(ASIDE_REFUSED),
    reply: CONFLICT,
    say: (name) =>
      `${name} runs another devbox than this hub and did nothing. Update it, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(ASIDE_TAKEN),
    reply: CONFLICT,
    say: (name) =>
      `Something else on ${name} has that name now, so nothing was put back. It stays among the ones taken off. Take the other one off first, or rename it on ${name}.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(ASIDE_FAILED),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} could not move the skill, so everything is as it was. Its disk may be full, or the folder is not its own to move.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(ASIDE_HALFWAY),
    reply: BAD_GATEWAY,
    say: (name) =>
      `The disk of ${name} stopped it halfway. Nothing is lost: it puts that right by itself, and tries each minute.`,
  },
  {
    status: CONFLICT,
    is: saying(BACKUP_UNOPENED),
    reply: CONFLICT,
    say: (name) =>
      `${name} changed the key these settings were sealed to. This page gets the new one within a minute, then try again.`,
  },
  {
    status: BAD_REQUEST,
    is: saying(BACKUP_SETTINGS_REFUSED),
    reply: BAD_REQUEST,
    say: (name) =>
      `${name} opened the settings and found something in them a backup cannot use. Check each field, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_BACKUP_SETTINGS),
    reply: CONFLICT,
    say: (name) => `${name} has no backups set up.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_BACKUP_TIMER),
    reply: CONFLICT,
    say: (name) =>
      `Nothing on ${name} can start a backup for the hub, since devbox set up no systemd timer there. Run devbox backup run on it.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(BACKUP_NOT_STARTED),
    reply: BAD_GATEWAY,
    say: (name) =>
      `systemd on ${name} did not start the backup. Run devbox backup run on it to see why.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(BACKUP_STILL_ON),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} could not stop its backup timer, so its backups are still on. Try again.`,
  },
  {
    status: UNAUTHORIZED,
    is: () => true,
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} did not take this hub's signature. Check that its clock is right, then try again.`,
  },
  {
    status: FORBIDDEN,
    is: saying(NOT_IN_TIME),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name}'s clock and this hub's are more than a minute apart. Set the one that is wrong, then try again.`,
  },
  {
    status: FORBIDDEN,
    is: (error, action) => error === NOT_TRUSTED && isRootOp(action),
    reply: FORBIDDEN,
    say: (name) =>
      `${name} does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it.`,
  },
  {
    status: NOT_FOUND,
    is: saying(NO_SUCH_RUN),
    reply: NOT_FOUND,
    say: (name) => `${name} no longer keeps the log of that run.`,
  },
  {
    status: NOT_FOUND,
    is: (error, action) => error === notDone(action),
    reply: NOT_FOUND,
    say: olderDevboxd,
  },
  {
    status: FORBIDDEN,
    is: (error, action) => error === notAllowed(action),
    reply: FORBIDDEN,
    say: (name, action) =>
      `${name} does not allow ${DOING[action]}, so nothing was done. Root on ${name} can allow it: docs/daemon.md and the page of ${name} on this hub say how.`,
  },
  {
    status: CONFLICT,
    is: isNotRunning,
    reply: CONFLICT,
    say: (name) =>
      `devboxd on ${name} does not see that unit running a process or failed, and it restarts only a service that runs one or that failed. To run it again, restart it on ${name} yourself.`,
  },
  {
    status: CONFLICT,
    is: isOneshotRefused,
    reply: CONFLICT,
    say: (name) =>
      `${name} runs that unit as a one-off job, and a hub restarts services and runs no one-off jobs. If it should run again, run it on ${name} yourself.`,
  },
  {
    status: GATEWAY_TIMEOUT,
    is: saying(RESTART_UNFINISHED),
    reply: GATEWAY_TIMEOUT,
    say: (name) =>
      `${name} did not finish restarting the unit in time, and systemd there may still be working on it. Read its journal before you try again.`,
  },
  ...[
    ACCOUNTS_REFUSED,
    UNIT_REFUSED,
    SELF_RESTART,
    UPDATES_RESTART,
    LINES_REFUSED,
    PROJECT_REFUSED,
    PROJECT_NAME_REFUSED,
    RELEASE_REFUSED,
    PROJECT_LOG_REFUSED,
    SECRET_REFUSED,
    SECRET_EMPTY,
    SECRET_MANY_LINES,
    DATABASE_REFUSED,
    DATABASE_NAME_REFUSED,
    DATABASE_BACKUP_REFUSED,
  ].map(
    (why) =>
      ({
        status: BAD_REQUEST,
        is: saying(why),
        reply: BAD_REQUEST,
        say: () => sentence(why),
      }) satisfies KnownRefusal
  ),
  {
    status: UNAVAILABLE,
    is: saying(BUSY),
    reply: UNAVAILABLE,
    say: (name) =>
      `${name} is busy with as many requests as it takes at once, so it did nothing. Try again in a moment.`,
  },
  {
    status: TOO_MANY_REQUESTS,
    is: saying(ASKED_TOO_OFTEN),
    reply: TOO_MANY_REQUESTS,
    say: (name) =>
      `${name} was asked for more in a minute than it takes, so it did nothing. Try again in a minute.`,
  },
  {
    status: UNAVAILABLE,
    is: saying(NOT_LOOKED),
    reply: UNAVAILABLE,
    say: (name) =>
      `${name} has not looked at its connections yet. Try again in a minute.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(RUN_NOT_STARTED),
    reply: SERVER_ERROR,
    say: (name) =>
      `${name} could not start it, so nothing ran. Check that its disk is not full, then try again.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(LOG_UNWRITTEN),
    reply: SERVER_ERROR,
    say: (name) => `${name} could not write its action log, so it ran nothing.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_WORKSPACE),
    reply: CONFLICT,
    say: (name) =>
      `devboxd on ${name} does not know whose devbox to ask for that, so nothing was done. Root on ${name} names that user, and docs/daemon.md says how.`,
  },
  {
    status: FORBIDDEN,
    is: saying(WORKSPACE_NOT_ALLOWED),
    reply: FORBIDDEN,
    say: (name) =>
      `${name} lets this hub read its workspace's log and board, and ask nothing else of it, so nothing was done. Root on ${name} can allow the rest, and docs/daemon.md says how.`,
  },
  {
    status: CONFLICT,
    is: saying(AGENT_NOT_CONNECTED),
    reply: CONFLICT,
    say: (name) =>
      `The part of devbox that runs as your user on ${name} is not connected, so nothing was done. Run devbox up there as that user to start it.`,
  },
  {
    status: GATEWAY_TIMEOUT,
    is: saying(AGENT_TIMED_OUT),
    reply: GATEWAY_TIMEOUT,
    say: (name) =>
      `${name}'s workspace agent did not answer in time, and it may have acted on the request. Activity on its page shows whether a run started.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(AGENT_DROPPED),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name}'s workspace agent disconnected before it answered, and it may have acted on the request. Activity on its page shows whether a run started.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(AGENT_ANSWER_TOO_LONG),
    reply: BAD_GATEWAY,
    say: (name) =>
      `The answer from ${name} was too long to show. What you asked for may have run: Activity on its page shows whether it did.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(AGENT_BAD_STATUS),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} gave an answer this hub cannot read. What you asked for may have run: Activity on its page shows whether it did. Update devbox there if this goes on.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(LEAVE_UNWRITTEN),
    reply: SERVER_ERROR,
    say: (name) =>
      `${name} could not drop this hub's key from devboxd's settings, so it still trusts this hub and stays on the page.`,
  },
  {
    status: CONFLICT,
    is: saying(UPDATES_RUNNING),
    reply: CONFLICT,
    say: (name) =>
      `${name} is already installing security updates. The journal of ${UPDATES_UNIT} on it shows how they go.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_UNATTENDED),
    reply: CONFLICT,
    say: (name) =>
      `${name} has no unattended-upgrade. Install the unattended-upgrades package there, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_PACKAGE_MANAGER),
    reply: CONFLICT,
    say: (name) =>
      `${name} has neither apt nor dnf, so devboxd installs no security updates there.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_DOCKER),
    reply: CONFLICT,
    say: (name) =>
      `Docker does not answer on ${name}, so it runs no projects. Install Docker there, or start it, then try again.`,
  },
  {
    status: NOT_FOUND,
    is: saying(NO_PROJECT),
    reply: NOT_FOUND,
    say: (name) => `${name} has no project of that name.`,
  },
  {
    status: CONFLICT,
    is: saying(DEPLOY_RUNNING),
    reply: CONFLICT,
    say: (name) =>
      `${name} is already deploying that project. Its deploy log shows how that goes. Try again once it ends.`,
  },
  {
    status: CONFLICT,
    is: saying(DOMAIN_TAKEN),
    reply: CONFLICT,
    say: (name) =>
      `Another project on ${name} already answers on one of those domains. Take the domain off that project first, or use another.`,
  },
  {
    status: CONFLICT,
    is: saying(NOT_KEPT),
    reply: CONFLICT,
    say: (name) =>
      `${name} does not have that release any more. It keeps only the one before the live one to go back to.`,
  },
  {
    status: CONFLICT,
    is: saying(ALREADY_LIVE),
    reply: CONFLICT,
    say: (name) =>
      `Visitors of that project on ${name} already get that release.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(REMOVE_UNFINISHED),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} removed only part of that project. Remove it again to finish.`,
  },
  {
    status: CONFLICT,
    is: saying(SECRET_UNOPENED),
    reply: CONFLICT,
    say: (name) =>
      `${name} could not open that secret, so it changed nothing. Its key may have changed, so reload the page and try again.`,
  },
  {
    status: SERVER_ERROR,
    is: saying(SECRET_UNWRITTEN),
    reply: SERVER_ERROR,
    say: (name) =>
      `${name} could not write that project's env file, so it changed nothing. Check that its disk is not full, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_BACKUP),
    reply: CONFLICT,
    say: (name) =>
      `${name} has no backups of projects set up. Root on ${name} sets them up once.`,
  },
  {
    status: CONFLICT,
    is: saying(BACKUP_RUNNING),
    reply: CONFLICT,
    say: (name) => `${name} is already backing that project up.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_DATA),
    reply: CONFLICT,
    say: () => "That project keeps no folder, so there is no data to back up.",
  },
  {
    status: SERVER_ERROR,
    is: saying(PROJECT_UNWRITTEN),
    reply: SERVER_ERROR,
    say: (name) =>
      `${name} could not write that project down, so it changed nothing. Check that its disk is not full, then try again.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_DOCKER_FOR_DATABASES),
    reply: CONFLICT,
    say: (name) =>
      `Docker does not answer on ${name}, so it runs no databases. Install Docker there, or start it, then try again.`,
  },
  {
    status: NOT_FOUND,
    is: saying(NO_DATABASE),
    reply: NOT_FOUND,
    say: (name) => `${name} has no database of that name.`,
  },
  {
    status: CONFLICT,
    is: saying(DATABASE_TAKEN),
    reply: CONFLICT,
    say: (name) =>
      `${name} already has a database of that name. Choose another name.`,
  },
  {
    status: CONFLICT,
    is: saying(DATABASE_SETTLING),
    reply: CONFLICT,
    say: (name) =>
      `${name} still works on what was last asked of that database. Try again once that ends.`,
  },
  {
    status: CONFLICT,
    is: saying(VOLUME_OF_ANOTHER),
    reply: CONFLICT,
    say: (name) =>
      `${name} still holds the data of a removed database of that name, and it was of another version. Choose another name, or that version to get the data back.`,
  },
  {
    status: CONFLICT,
    is: saying(VOLUME_LEFT),
    reply: CONFLICT,
    say: (name) =>
      `${name} still holds the data of a removed database of that name. Choose another name to restore into.`,
  },
  {
    status: CONFLICT,
    is: saying(NO_DATABASE_BACKUP),
    reply: CONFLICT,
    say: (name) =>
      `${name} has no backups set up. Root on ${name} sets them up once.`,
  },
  {
    status: CONFLICT,
    is: saying(DATABASE_DUMPING),
    reply: CONFLICT,
    say: (name) =>
      `${name} is backing that database up now. Try again once that ends.`,
  },
  {
    status: BAD_GATEWAY,
    is: saying(DATABASE_REMOVE_UNFINISHED),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} removed only part of that database. Remove it again to finish.`,
  },
  {
    status: CONFLICT,
    is: saying(DATABASE_DOWN),
    reply: CONFLICT,
    say: (name) =>
      `That database does not run on ${name} now. Try again once it does.`,
  },
  {
    status: CONFLICT,
    is: saying(ALREADY_CONNECTED),
    reply: CONFLICT,
    say: () =>
      "That project is already connected to that database. For a new password, disconnect it and connect it again.",
  },
  {
    status: CONFLICT,
    is: saying(ENV_TAKEN),
    reply: CONFLICT,
    say: () =>
      "That project already has a value of that name. Choose another name, or say that this may replace it.",
  },
  {
    status: CONFLICT,
    is: saying(ENV_CONNECTED),
    reply: CONFLICT,
    say: () =>
      "Another database gives that project its address under that name. Disconnect that one first, or choose another name.",
  },
  {
    status: NOT_FOUND,
    is: saying(NOT_CONNECTED),
    reply: NOT_FOUND,
    say: () => "That project is not connected to that database.",
  },
  {
    status: BAD_GATEWAY,
    is: saying(CONNECT_UNFINISHED),
    reply: BAD_GATEWAY,
    say: (name) =>
      `${name} did only part of that. Try again to finish. The journal of devboxd there says what stopped it.`,
  },
  {
    status: CONFLICT,
    is: saying(DATABASE_CONNECTED),
    reply: CONFLICT,
    say: () =>
      "A project is connected to that database. Disconnect it first, then remove the database.",
  },
  {
    status: CONFLICT,
    is: saying(PROJECT_CONNECTED),
    reply: CONFLICT,
    say: () =>
      "That project is connected to a database. Disconnect it first, then remove the project.",
  },
  {
    status: SERVER_ERROR,
    is: saying(DATABASE_UNWRITTEN),
    reply: SERVER_ERROR,
    say: (name) =>
      `${name} could not write that database down, so it changed nothing. Check that its disk is not full, then try again.`,
  },
];

/**
 * The page's reply to a spoke's or devboxd's answer, or to none. Each refusal in `KNOWN_REFUSALS`
 * is told apart, in the hub's own words, with the status it lists. A machine's 401 reaches the
 * page as a 502, since the page takes a 401 to mean it is logged out. A leave refused because the
 * spoke no longer trusts this hub already happened, so asking twice answers the same. Any other
 * refusal is the hub's 502, so no text from a machine reaches the page.
 */
export const spokeReply = (
  action: SpokeAction,
  name: string,
  answered: Option.Option<Answer>
) => {
  const rule = SPOKE_ACTIONS[action];

  const refused = refusalOf(answered);

  if (
    action === "leave" &&
    Option.exists(
      refused,
      ({ status, error }) => status === FORBIDDEN && error === NOT_TRUSTED
    )
  ) {
    return json(200, { left: true, run: null });
  }

  const known = Option.flatMap(refused, ({ status, error }) =>
    Option.fromUndefinedOr(
      KNOWN_REFUSALS.find((k) => k.status === status && k.is(error, action))
    )
  );

  if (Option.isSome(known)) {
    return refuse(known.value.reply, known.value.say(name, action));
  }

  return Option.getOrElse(
    Option.flatMap(okBody(answered), (body) => rule.took(body, name)),
    () => refuse(502, rule.failed(name))
  );
};
