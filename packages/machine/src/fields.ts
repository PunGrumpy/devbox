import { Option, Result, Schema, SchemaTransformation } from "effect";

import type { Fields } from "./signed.ts";
import { DAEMON_UNIT, UPDATES_UNIT } from "./unit-names.ts";

// WARNING: these patterns keep shell words and ssh options out of an install's ssh and script, and SKILL_REF out of `npx skills` too; loosen none without a test in spoke-install.test.ts.
// WARNING: UNIT keeps shell words and options out of the systemctl and journalctl devboxd runs as root; loosen it none without a test in daemon-ops.test.ts.
const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;
const USER = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/u;
const HOST = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/u;

const HOP =
  /^(?:[A-Za-z_][A-Za-z0-9._-]{0,31}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,252}(?::\d{1,5})?$/u;

const PORT = /^\d{1,5}$/u;
const JOIN = /^[A-Za-z0-9_-]{16,128}$/u;

const SKILL_REF =
  /^(?<owner>[A-Za-z0-9][A-Za-z0-9-]{0,38})\/(?<name>[A-Za-z0-9._][A-Za-z0-9._-]{0,99})(?:@(?<skill>[a-z0-9][a-z0-9-]{0,63}))?$/u;

const UNIT = /^[A-Za-z0-9][A-Za-z0-9@_.:-]{0,246}\.service$/u;
const LINES = /^\d{1,3}$/u;

const MAX_PORT = 65_535;
export const MAX_HOPS = 4;

/** A run's id, as `beginRun` makes it: when it started, then six hex digits. */
export const RUN_ID = /^[0-9A-Z]{8,32}-[0-9a-f]{6}$/u;

const OFFSET = /^\d{1,12}$/u;

/** One skill in a repo, or every skill in it when `skill` is null. `repo` is `owner/name`. */
export interface SkillRef {
  readonly repo: string;
  readonly skill: string | null;
}

const isRepoName = (name: string) =>
  name !== "." && name !== ".." && !name.endsWith(".git");

/**
 * The ref `word` names, or why it names none: `owner/name` for every skill in a repo, or
 * `owner/name@skill` for one. The owner is a GitHub login, the name a repo's that is not `.`, `..`
 * or one ending in `.git`, and the skill a lowercase name. No character in a ref is a quote, a
 * space or anything else a shell reads, and no part of it starts with `-`.
 */
export const skillRefOf = (word: string) => {
  const groups = SKILL_REF.exec(word)?.groups;

  if (
    groups?.owner === undefined ||
    groups.name === undefined ||
    !isRepoName(groups.name)
  ) {
    return Result.fail<string>(
      `"${word}" is not owner/repo or owner/repo@skill`
    );
  }

  return Result.succeed<SkillRef>({
    repo: `${groups.owner}/${groups.name}`,
    skill: groups.skill ?? null,
  });
};

/** Where an install goes: the machine ssh reaches, the name it takes, and how it joins the hub. */
export interface Target {
  readonly name: string;
  readonly user: string;
  readonly host: string;
  readonly port: number;
  /** The hops ssh goes through, in order, none for a direct connection. */
  readonly jump: readonly string[];
  /** The one-time code the new machine joins a hub on Cloudflare with, or null for a hub on a machine. */
  readonly join: string | null;
}

const checked = (text: string | undefined, pattern: RegExp, why: string) =>
  text !== undefined && pattern.test(text)
    ? Result.succeed(text)
    : Result.fail(why);

const isPort = (port: number) => port >= 1 && port <= MAX_PORT;

const portOf = (text: string | undefined) => {
  const port = text !== undefined && PORT.test(text) ? Number(text) : 0;

  return isPort(port)
    ? Result.succeed(port)
    : Result.fail("an install names a port from 1 to 65535");
};

const hopFits = (hop: string) => {
  const [, port] = hop.split(":");

  return HOP.test(hop) && (port === undefined || isPort(Number(port)));
};

const jumpOf = (text: string | undefined) => {
  if (text === undefined || text === "") {
    return Result.succeed<readonly string[]>([]);
  }

  const hops = text.split(",");

  return hops.length <= MAX_HOPS && hops.every(hopFits)
    ? Result.succeed<readonly string[]>(hops)
    : Result.fail(
        `a jump host is [user@]host[:port], at most ${MAX_HOPS} of them with a comma between`
      );
};

const joinOf = (text: string | undefined) => {
  if (text === undefined) {
    return Result.succeed<string | null>(null);
  }

  return JOIN.test(text)
    ? Result.succeed<string | null>(text)
    : Result.fail("an install's join code is not one a hub makes");
};

/** Where an install asks to go, or why it is refused, each value checked against its pattern. */
export const targetOf = (fields: Fields) =>
  Result.all({
    name: checked(
      fields.name,
      NAME,
      "an install names the new machine with letters, digits, '.' and '-', starting with a letter or digit"
    ),
    user: checked(
      fields.user,
      USER,
      "an install's user is letters, digits, '.', '_' and '-', starting with a letter"
    ),
    host: checked(
      fields.host,
      HOST,
      "an install's host is a name or an address, starting with a letter or digit"
    ),
    port: portOf(fields.port),
    jump: jumpOf(fields.jump),
    join: joinOf(fields.join),
  }) satisfies Result.Result<Target, string>;

/** A read of the run `run`'s log from byte `from`. */
export interface LogRead {
  readonly run: string;
  readonly from: number;
}

/** What a log read asks for, or why it is refused: a run id as `beginRun` makes them, and a byte. */
export const logReadOf = (fields: Fields) => {
  if (fields.run === undefined || !RUN_ID.test(fields.run)) {
    return Result.fail<string>("a log read names a run this spoke recorded");
  }

  if (fields.from === undefined || !OFFSET.test(fields.from)) {
    return Result.fail<string>("a log read names the byte it starts from");
  }

  return Result.succeed<LogRead>({
    run: fields.run,
    from: Number(fields.from),
  });
};

/** Why devboxd refuses a unit, and why the hub does before it signs. */
export const UNIT_REFUSED =
  "a unit is a name that ends in .service, of letters, digits and @ _ . : -, starting with a letter or digit";

/** Why devboxd refuses to restart its own unit, which would cut off its answer. */
export const SELF_RESTART = `restarting ${DAEMON_UNIT} would cut off devboxd's answer, so a hub cannot ask for it`;

/** Why devboxd refuses to restart the unit security updates run in, which only `updates` starts. */
export const UPDATES_RESTART = `restarting ${UPDATES_UNIT} would stop the security updates it runs, so a hub cannot ask for it`;

const REFUSED_RESTARTS: ReadonlyMap<string, string> = new Map([
  [DAEMON_UNIT, SELF_RESTART],
  [UPDATES_UNIT, UPDATES_RESTART],
]);

/** The most lines of a unit's journal one read asks for. */
export const MAX_JOURNAL_LINES = 500;

/** Why devboxd refuses a journal read's lines, and why the hub does before it signs. */
export const LINES_REFUSED = `a journal read asks for 1 to ${MAX_JOURNAL_LINES} lines`;

/** A system service, by a name no shell, systemctl or journalctl reads as anything but a unit. */
export const Unit = Schema.String.check(Schema.isPattern(UNIT));

/** How many lines of a journal to read, as a request carries it, from 1 to `MAX_JOURNAL_LINES`. */
export const JournalLines = Schema.String.check(Schema.isPattern(LINES)).pipe(
  Schema.decodeTo(
    Schema.Int.check(
      Schema.isBetween({ minimum: 1, maximum: MAX_JOURNAL_LINES })
    ),
    SchemaTransformation.numberFromString
  )
);

const decoded = <T>(
  schema: Schema.Codec<T, string>,
  text: string | undefined,
  why: string
) =>
  Option.match(Schema.decodeUnknownOption(schema)(text), {
    onNone: () => Result.fail(why),
    onSome: (value) => Result.succeed(value),
  });

/** A restart of one unit. */
export interface Restart {
  readonly unit: string;
}

/**
 * What a restart asks for, or why it is refused: a unit by `Unit`, and never devboxd's own or the
 * one security updates run in. Names compare as systemd compares them, case and all.
 */
export const restartOf = (fields: Fields) =>
  Result.flatMap(decoded(Unit, fields.unit, UNIT_REFUSED), (unit) => {
    const refused = REFUSED_RESTARTS.get(unit);

    return refused === undefined
      ? Result.succeed<Restart>({ unit })
      : Result.fail<string>(refused);
  });

/** A read of the last `lines` lines of a unit's journal. */
export interface JournalRead {
  readonly unit: string;
  readonly lines: number;
}

/** What a journal read asks for, or why it is refused: a unit by `Unit`, and its lines. */
export const journalReadOf = (fields: Fields) =>
  Result.all({
    unit: decoded(Unit, fields.unit, UNIT_REFUSED),
    lines: decoded(JournalLines, fields.lines, LINES_REFUSED),
  }) satisfies Result.Result<JournalRead, string>;
