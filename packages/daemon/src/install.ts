import { targetOf } from "@devbox/machine/fields.ts";
import type { Target } from "@devbox/machine/fields.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import type { Installing } from "@devbox/machine/vitals.ts";
import { Option, Result } from "effect";

import { choicesOf } from "./apply.ts";
import type { Choices } from "./apply.ts";

/** What a new machine runs to install devbox, as the README and the hub page give it. */
export const INSTALL_URL =
  "https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh";

const KEY = /^[A-Za-z0-9_-]{43}$/u;
const ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/u;

/** An install a hub asked for: where it goes, each value checked by `targetOf`, and what it chooses. */
export interface Install extends Target {
  readonly choices: Choices;
}

const fail = (why: string) => Result.fail<string>(why);

/**
 * What an install asks for, or why it is refused. Each value passes its pattern and each list is
 * rebuilt from the ids and refs it parses to, so nothing the hub sent reaches ssh or a shell as it
 * was sent.
 */
export const installOf = (fields: Fields) =>
  Result.map(
    Result.all({ target: targetOf(fields), choices: choicesOf(fields) }),
    ({ target, choices }) => ({ ...target, choices }) satisfies Install
  );

const idsOf = (listed: string) => (listed === "none" ? [] : listed.split(","));

/** What the run record keeps of an install: where it went and what it chose, and no code. */
export const installingOf = (install: Install) => {
  const record = {
    name: install.name,
    user: install.user,
    host: install.host,
    port: install.port,
    jump: install.jump.length === 0 ? null : install.jump.join(","),
    agents: idsOf(install.choices.agents),
    apps: idsOf(install.choices.apps),
    tools: idsOf(install.choices.tools),
  } satisfies Installing;

  if (install.choices.skills === null) {
    return record;
  }

  return {
    ...record,
    skills: idsOf(install.choices.skills),
  } satisfies Installing;
};

/**
 * The ssh that reaches the new machine and runs a shell there that reads its script from ssh's
 * input. BatchMode keeps ssh from ever asking for a password or a passphrase: it signs in with this
 * machine's own keys or agent, or fails. A host it has never seen is added to known_hosts, and one
 * whose key changed is refused.
 */
export const sshArgv = (install: Install) => [
  "ssh",
  "-T",
  "-o",
  "BatchMode=yes",
  "-o",
  "StrictHostKeyChecking=accept-new",
  "-o",
  "ConnectTimeout=20",
  "-o",
  "ServerAliveInterval=30",
  "-p",
  String(install.port),
  ...(install.jump.length === 0 ? [] : ["-J", install.jump.join(",")]),
  `${install.user}@${install.host}`,
  "sh",
  "-s",
];

/** Where the new machine reports, besides trusting the key: this spoke's own hub on Cloudflare. */
export interface Joining {
  /** The hub key that signed the install, which the new machine trusts. */
  readonly trust: string;
  /** The hub this spoke dials, or none. */
  readonly hubUrl: Option.Option<string>;
}

const quoted = (value: string) => `'${value}'`;

/**
 * The script the new machine's shell reads from ssh: it downloads devbox's installer and runs
 * `devbox up` with the chosen agents, apps, tools and any skills, trusting the hub that asked. A
 * join code goes in the environment of `devbox up`, so no process list there or here shows it. The
 * braces make the shell read the whole script before it runs any of it. Every value passed its
 * pattern, the skills `SKILL_REF` in fields.ts, or was rebuilt from ids devbox lists, and none
 * allows a quote, so quoting each one is safe.
 */
export const scriptOf = (install: Install, joining: Joining) => {
  if (!KEY.test(joining.trust)) {
    return fail("this spoke cannot pass on the key that signed the install");
  }

  const hubUrl = Option.getOrUndefined(joining.hubUrl);

  if (install.join !== null && hubUrl === undefined) {
    return fail(
      "a join code came, and this spoke reports to no hub on Cloudflare for the new machine to join"
    );
  }

  if (install.join !== null && hubUrl !== undefined && !ORIGIN.test(hubUrl)) {
    return fail("this spoke's hub address cannot be passed on");
  }

  const up = [
    "up",
    "--name",
    quoted(install.name),
    "--agents",
    quoted(install.choices.agents),
    "--apps",
    quoted(install.choices.apps),
    "--tools",
    quoted(install.choices.tools),
    ...(install.choices.skills === null
      ? []
      : ["--skills", quoted(install.choices.skills)]),
    "--spoke",
    `--trust=${quoted(joining.trust)}`,
    ...(install.join === null || hubUrl === undefined
      ? []
      : ["--hub-url", quoted(hubUrl)]),
  ].join(" ");

  const env =
    install.join === null ? "" : `DEVBOX_JOIN=${quoted(install.join)} `;

  return Result.succeed(
    `${[
      "{",
      "installer=$(mktemp) || exit 1",
      `if ! curl -fsSL ${INSTALL_URL} -o "$installer"; then rm -f "$installer"; exit 1; fi`,
      `${env}sh "$installer" ${up} </dev/null`,
      "code=$?",
      'rm -f "$installer"',
      'exit "$code"',
      "}",
    ].join("\n")}\n`
  );
};
