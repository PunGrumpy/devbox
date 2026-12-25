import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import { jsonIn, opPath, settle } from "@/lib/ops";
import type { ProjectSpec } from "@/lib/project-spec";
import { reportSchema } from "@/lib/projects";
import type { ProjectName } from "@/lib/projects";
import { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;

/** The most lines of a project's log one read takes, as MAX_PROJECT_LINES in packages/machine/src/project.ts. */
export const LOG_LINES = 200;

const takenSchema = z.object({ project: z.string(), release: z.string() });

const logSchema = z.object({
  cut: z.boolean(),
  lines: z.array(z.string()),
  log: z.string(),
  project: reportSchema,
  release: z.string(),
});

/** The last lines of one of a project's logs, with the project as its machine has it now. */
export type ProjectLog = z.infer<typeof logSchema>;

const SEND_JSON = { "content-type": "application/json" };

/**
 * Asks for a deploy of a project: its newest version, or with `release` the one its machine kept.
 * The answer is the release's id, which comes before the release is live.
 */
export const requestDeploy = async (
  { machine, name }: ProjectName,
  release: string | null,
  request: FetchLike = fetch
) =>
  await settle(
    request(opPath(machine, "deploy"), {
      body: JSON.stringify(
        release === null ? { project: name } : { project: name, release }
      ),
      cache: "no-store",
      headers: SEND_JSON,
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.deploy),
    }),
    (status, _, body) =>
      status === HTTP_ACCEPTED
        ? (takenSchema.safeParse(jsonIn(body)).data?.release ?? null)
        : null,
    `${machine} did not start the deploy.`,
    `${machine} may have started the deploy. The project's releases show whether it did.`
  );

/** Which of a project's logs to read: of one deploy, or what its container says. */
export interface LogAsked {
  readonly log: "app" | "deploy";
  readonly release: string | null;
}

/** Asks for the last lines of one of a project's logs. */
export const requestProjectLog = async (
  { machine, name }: ProjectName,
  { log, release }: LogAsked,
  request: FetchLike = fetch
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

/**
 * Sets a project up on a machine, or changes it, and deploys it. The answer has the project as its
 * machine now has it, where the page may read that, since the hub's list is up to a minute behind.
 */
export const requestProject = async (
  named: ProjectName,
  spec: ProjectSpec,
  readable: boolean,
  request: FetchLike = fetch
) => {
  const { machine, name } = named;

  const outcome = await settle(
    request(opPath(machine, "project"), {
      body: JSON.stringify(spec),
      cache: "no-store",
      headers: SEND_JSON,
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.project),
    }),
    (status, _, body) =>
      status === HTTP_ACCEPTED
        ? (takenSchema.safeParse(jsonIn(body)).data?.release ?? null)
        : null,
    `${machine} did not take the project.`,
    `${machine} may have started the deploy. Projects shows whether it did.`
  );

  if (!outcome.ok) {
    return outcome;
  }

  const release = outcome.value;

  const read = readable
    ? await requestProjectLog(
        { machine, name },
        { log: "deploy", release },
        request
      )
    : null;

  return {
    ok: true,
    value: { release, report: read?.ok === true ? read.value.project : null },
  } as const;
};

/** Takes a project off its machine. Its secrets stay there, as no request can touch them. */
export const requestRemoval = async (
  { machine, name }: ProjectName,
  request: FetchLike = fetch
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
