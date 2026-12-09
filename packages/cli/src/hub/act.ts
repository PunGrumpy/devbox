import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import { BoardRead } from "@devbox/machine/board-read.ts";
import { logReadOf, RUN_ID, targetOf } from "@devbox/machine/fields.ts";
import { okBody } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import {
  ALREADY_RUNNING,
  NOT_RECORDED,
  NOT_TRUSTED,
  PAIR_MS,
} from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import { refsOfWord } from "@devbox/machine/skill-refs.ts";
import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { Option, Result, Schema } from "effect";

import { json, LOGGED_OUT, loggedIn, refuse } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";

export type Action = Do;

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
};

const MACHINE_PATH =
  /^\/api\/machines\/(?<name>[^/]+)\/(?<last>update|pair|tunnel|apply|install|log|board|leave)$/u;

const decoded = Option.liftThrowable(decodeURIComponent);

/**
 * The machine a path names, the action its method asks for (undefined for a method the path does
 * not take), and the methods it takes. Undefined when the path names no machine.
 */
export const machineAction = (pathname: string, method: string) => {
  const groups = MACHINE_PATH.exec(pathname)?.groups;
  const methods = groups?.last === undefined ? undefined : PATHS[groups.last];

  if (groups?.name === undefined || methods === undefined) {
    return;
  }

  const action = Object.hasOwn(methods, method) ? methods[method] : undefined;
  const allow = Object.keys(methods).join(", ");

  return {
    name: Option.getOrUndefined(decoded(groups.name)),
    action,
    allow,
  };
};

export const NO_LOGIN = refuse(
  409,
  "The hub has no Cloudflare login. Connect one under Settings on the hub page, or run devbox hub cloudflare token."
);

/** Publishing a machine or taking it off the internet, which needs a Cloudflare login. */
export const TUNNELS: ReadonlySet<Action> = new Set(["tunnel", "untunnel"]);

/**
 * The one step every request for a machine passes: the caller is logged in, the machine exists,
 * and its spoke trusts this hub. A tunnel also needs a Cloudflare login. A machine leaves the hub
 * only once it is off the internet, so its public address never outlives the hub's say over it.
 * The reply when it does not, or the machine.
 */
export const admit = (
  request: HubRequest,
  wanted: { readonly name: string | undefined; readonly action: Action },
  snapshot: Omit<Snapshot, "machines"> & {
    readonly machines: readonly (Machine & {
      readonly tunnel: { readonly url: string } | null;
    })[];
    readonly cloudflare: { readonly zone: string } | null;
  },
  token: string,
  now: number
) => {
  if (!loggedIn(request, token, now)) {
    return LOGGED_OUT;
  }

  const named = snapshot.machines.filter((m) => m.name === wanted.name);

  if (named.length === 0) {
    return refuse(404, "No machine has that name.");
  }

  const trusted = named.filter((m) => m.spoke === "trusted");

  if (trusted.length !== 1 || trusted[0] === undefined) {
    return refuse(
      409,
      named.some((m) => m.spoke === "untrusted")
        ? `${wanted.name} does not trust this hub's key.`
        : `${wanted.name} has no devbox spoke that answers.`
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
    readonly ask: Action;
    readonly machine: Machine;
  };
};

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
export const WITH_BODY: ReadonlySet<Action> = new Set(["apply", "install"]);

const Applying = Schema.fromJsonString(
  Schema.Struct({
    agents: Schema.Array(Schema.Literals(AGENT_IDS)),
    apps: Schema.Array(Schema.Literals(APP_IDS)),
    tools: Schema.Array(Schema.Literals(TOOL_IDS)),
    skills: Schema.optionalKey(Schema.Array(Schema.String)),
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
    tools: Schema.Array(Schema.Literals(TOOL_IDS)),
    skills: Schema.optionalKey(Schema.Array(Schema.String)),
  })
);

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

const TOO_LONG = refuse(413, "The hub does not read that much.", {
  connection: "close",
});

const STRICT = { onExcessProperty: "error" } as const;

const sentence = (why: string) =>
  `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;

const applyFields = (body: string) =>
  Option.match(Schema.decodeUnknownOption(Applying)(body, STRICT), {
    onNone: () =>
      Result.fail(
        refuse(
          400,
          'Send {"agents": [...], "apps": [...], "tools": [...], "skills": [...]}, the first three naming only ids devbox knows. "skills" may be left out.'
        )
      ),
    onSome: ({ agents, apps, skills, tools }) =>
      withSkills(
        { agents: listed(agents), apps: listed(apps), tools: listed(tools) },
        skills
      ),
  });

const installFields = (body: string) =>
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
        tools: listed(tools),
      };

      const target =
        jump === null || jump === "" ? direct : { ...direct, jump };

      return Result.match(targetOf(target), {
        onFailure: (why) => Result.fail(refuse(400, sentence(why))),
        onSuccess: () => withSkills(target, skills),
      });
    },
  });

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
 * What the spoke is sent for an action, from the page's request, or the reply that refuses it. An
 * apply's body names agents, apps and tools devbox lists, and maybe skills on GitHub. An install's
 * names those and where to reach the new machine, each value as narrow as the page allows. Each
 * skill is a ref by `skillRefOf` in fields.ts or an id devbox took before refs, and they go on as
 * sent in one comma list of at most `MAX_SKILLS_CHARS` characters, which the spoke parses again. A
 * log read names a run and a byte in its query. Anything else is refused before anything is signed.
 */
export const fieldsFor = (
  action: Action,
  request: { readonly body: string | null; readonly url: string }
) => {
  if (action === "log") {
    return logFields(request.url);
  }

  if (!WITH_BODY.has(action)) {
    return Result.succeed<Fields>({});
  }

  if (request.body === null) {
    return Result.fail(TOO_LONG);
  }

  return action === "install"
    ? installFields(request.body)
    : applyFields(request.body);
};

/** An action a spoke answers by itself, with no Cloudflare step around it. */
export type SpokeAction = Extract<
  Action,
  "update" | "pair" | "apply" | "install" | "log" | "board" | "leave"
>;

interface SpokeRule {
  /** How long the hub waits for the spoke's answer to the signed request. */
  readonly timeoutMs: number;
  readonly took: (body: string) => Option.Option<Reply>;
  readonly failed: (name: string) => string;
}

const Started = Schema.fromJsonString(
  Schema.Struct({
    run: Schema.String.pipe(Schema.check(Schema.isPattern(RUN_ID))),
  })
);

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

const Left = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ left: Schema.Literal(true) }),
    Schema.Struct({
      asked: Schema.Literal(true),
      run: Schema.String.pipe(Schema.check(Schema.isPattern(RUN_ID))),
    }),
  ])
);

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
};

const Refused = Schema.fromJsonString(Schema.Struct({ error: Schema.String }));

const UNKNOWN_TO_AN_OLDER_SPOKE = "this spoke does not do that";

const BAD_REQUEST = 400;

const FORBIDDEN = 403;

const CONFLICT = 409;

const refusedWith = (
  answered: Option.Option<Answer>,
  status: number,
  error: string
) =>
  Option.exists(
    answered,
    (a) =>
      a.status === status &&
      Option.exists(
        Schema.decodeUnknownOption(Refused)(a.body),
        (r) => r.error === error
      )
  );

const KNOWN_REFUSALS = [
  {
    status: BAD_REQUEST,
    error: UNKNOWN_TO_AN_OLDER_SPOKE,
    say: (name: string) =>
      `${name} runs an older devbox. Update it, then try again.`,
  },
  {
    status: CONFLICT,
    error: ALREADY_RUNNING,
    say: (name: string) =>
      `${name} is already running something this hub asked for. Activity on its page shows how that run goes.`,
  },
  {
    status: CONFLICT,
    error: NOT_RECORDED,
    say: (name: string) =>
      `${name} has no record of how devbox up set it up. Run devbox up on ${name} once, then try again.`,
  },
];

/**
 * The page's reply to a spoke's answer, or to none. A spoke too old for the action, one already
 * running devbox up, and one with no record of how to run it are told apart, each as a 409 in the
 * hub's own words. A leave refused because the spoke no longer trusts this hub already happened, so
 * asking twice answers the same. Any other refusal is the hub's 502, so no text from a spoke reaches
 * the page.
 */
export const spokeReply = (
  action: SpokeAction,
  name: string,
  answered: Option.Option<Answer>
) => {
  const rule = SPOKE_ACTIONS[action];

  if (action === "leave" && refusedWith(answered, FORBIDDEN, NOT_TRUSTED)) {
    return json(200, { left: true, run: null });
  }

  const known = KNOWN_REFUSALS.find(({ status, error }) =>
    refusedWith(answered, status, error)
  );

  if (known !== undefined) {
    return refuse(CONFLICT, known.say(name));
  }

  return Option.getOrElse(Option.flatMap(okBody(answered), rule.took), () =>
    refuse(502, rule.failed(name))
  );
};
