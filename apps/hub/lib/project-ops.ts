import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { jsonIn, opPath, settle } from "@/lib/ops";
import type { ProjectSpec } from "@/lib/project-spec";
import type { Project, ProjectName } from "@/lib/projects";
import { seal } from "@/lib/seal";
import { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_REFUSED = 400;
const HTTP_BROKEN = 500;

/** The most lines of a project's log one read takes, as MAX_PROJECT_LINES in packages/machine/src/project.ts. */
export const LOG_LINES = 200;

const takenSchema = z.object({ project: z.string(), release: z.string() });

const logSchema = z.object({
  cut: z.boolean(),
  lines: z.array(z.string()),
  log: z.string(),
  release: z.string(),
});

/** The last lines of one of a project's logs. */
export type ProjectLog = z.infer<typeof logSchema>;

const takenIn = (status: number, body: string) =>
  status === HTTP_ACCEPTED
    ? (takenSchema.safeParse(jsonIn(body)).data?.release ?? null)
    : null;

const isRefusal = (status: number | null) =>
  status !== null && status >= HTTP_REFUSED && status < HTTP_BROKEN;

const SEND_JSON = { "content-type": "application/json" };

/**
 * Asks for a deploy of a project: its newest version, or with `release` the one its machine kept.
 * The answer is the release's id, which comes before the release is live. `started` says whether
 * the machine may have started it after all: not when the hub refused, but when an answer was lost.
 */
export const requestDeploy = async (
  { machine, name }: ProjectName,
  release: string | null,
  request: FetchLike = askOnce
) => {
  let answered: number | null = null;

  const outcome = await settle(
    request(opPath(machine, "deploy"), {
      body: JSON.stringify(
        release === null ? { project: name } : { project: name, release }
      ),
      cache: "no-store",
      headers: SEND_JSON,
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.deploy),
    }),
    (status, _, body) => {
      answered = status;

      return takenIn(status, body);
    },
    `${machine} did not start the deploy.`,
    `${machine} may have started the deploy. The project's releases show whether it did.`
  );

  return outcome.ok
    ? outcome
    : {
        ...outcome,
        started: isRefusal(answered) ? ("no" as const) : ("maybe" as const),
      };
};

/** Which of a project's logs to read: of one deploy, or what its container says. */
export interface LogAsked {
  readonly log: "app" | "deploy";
  readonly release: string | null;
}

/** Asks for the last lines of one of a project's logs. */
export const requestProjectLog = async (
  { machine, name }: ProjectName,
  { log, release }: LogAsked,
  request: FetchLike = askOnce
) => {
  const query = new URLSearchParams({
    log,
    lines: String(LOG_LINES),
    project: name,
  });

  if (release !== null) {
    query.set("release", release);
  }

  return await settle(
    request(`${opPath(machine, "project-log")}?${query.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS["project-log"]),
    }),
    (status, _, body) =>
      status === HTTP_OK
        ? (logSchema.safeParse(jsonIn(body)).data ?? null)
        : null,
    `${machine} gave no log for ${name}.`
  );
};

/** Sets a project up on a machine, or changes it, and deploys it. The answer is the release's id. */
export const requestProject = async (
  machine: string,
  spec: ProjectSpec,
  request: FetchLike = askOnce
) =>
  await settle(
    request(opPath(machine, "project"), {
      body: JSON.stringify(spec),
      cache: "no-store",
      headers: SEND_JSON,
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.project),
    }),
    (status, _, body) => takenIn(status, body),
    `${machine} did not take the project.`,
    `${machine} may have started the deploy. Projects shows whether it did.`
  );

/** Takes a project off its machine. Its secrets and the folders it kept stay there. */
export const requestRemoval = async (
  { machine, name }: ProjectName,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      `${opPath(machine, "project")}?${new URLSearchParams({ project: name }).toString()}`,
      {
        cache: "no-store",
        method: "DELETE",
        signal: AbortSignal.timeout(WAIT_MS["remove-project"]),
      }
    ),
    (status) => (status === HTTP_OK ? name : null),
    `${machine} did not remove ${name}.`,
    `${machine} may have removed the project. It leaves this page once it is gone.`
  );

const sealedFor = async (
  { machine, name, sealTo }: ProjectName & Pick<Project, "sealTo">,
  secret: string,
  value: string | null
) => {
  if (value === null) {
    return null;
  }

  try {
    return await seal(sealTo, { name: secret, project: name }, value);
  } catch {
    return new Error(`This page could not seal it to ${machine}'s key.`);
  }
};

/**
 * Writes one of a project's secrets on its machine, or removes it where `value` is null. The value is
 * sealed here, so what leaves this page opens only on that machine.
 */
export const requestSecret = async (
  project: ProjectName & Pick<Project, "sealTo">,
  secret: string,
  value: string | null,
  request: FetchLike = askOnce
) => {
  const { machine, name } = project;
  const sealed = await sealedFor(project, secret, value);

  if (sealed instanceof Error) {
    return { message: sealed.message, ok: false, signedOut: false } as const;
  }

  return await settle(
    request(opPath(machine, "project-secret"), {
      body: JSON.stringify({ name: secret, project: name, sealed }),
      cache: "no-store",
      headers: SEND_JSON,
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS["project-secret"]),
    }),
    (status) => (status === HTTP_OK ? secret : null),
    `${machine} did not take ${secret}.`,
    `${machine} may have taken ${secret}. Sending it again does no harm.`
  );
};

/** A secret's name with the value to write. */
export interface SecretValue {
  readonly name: string;
  readonly value: string;
}

interface Lost {
  readonly name: string;
  readonly why: string;
}

/**
 * Writes `secrets` one after another, since each is a request of its own. One the machine does not
 * take leaves the others to be tried, unless the person was signed out, when none would be. The
 * answer has each one that may not be there, with why.
 */
export const requestSecrets = async (
  project: ProjectName & Pick<Project, "sealTo">,
  secrets: readonly SecretValue[],
  request: FetchLike = askOnce
) => {
  const from = async (
    [secret, ...rest]: readonly SecretValue[],
    lost: readonly Lost[]
  ): Promise<{
    readonly lost: readonly Lost[];
    readonly signedOut: boolean;
  }> => {
    if (secret === undefined) {
      return { lost, signedOut: false };
    }

    const { name, value } = secret;
    const outcome = await requestSecret(project, name, value, request);

    if (outcome.ok) {
      return await from(rest, lost);
    }

    const why = outcome.message;

    return outcome.signedOut
      ? {
          lost: [
            ...lost,
            ...[secret, ...rest].map((each) => ({ name: each.name, why })),
          ],
          signedOut: true,
        }
      : await from(rest, [...lost, { name, why }]);
  };

  return await from(secrets, []);
};

/** Asks for a backup of the folders a project keeps, now. */
export const requestBackup = async (
  { machine, name }: ProjectName,
  request: FetchLike = askOnce
) =>
  await settle(
    request(opPath(machine, "backup-project"), {
      body: JSON.stringify({ project: name }),
      cache: "no-store",
      headers: SEND_JSON,
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS["backup-project"]),
    }),
    (status) => (status === HTTP_ACCEPTED ? name : null),
    `${machine} did not start the backup.`,
    `${machine} may have started the backup. This page shows whether one runs.`
  );
