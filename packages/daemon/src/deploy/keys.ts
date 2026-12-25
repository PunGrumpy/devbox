import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { isSshRepo } from "@devbox/machine/project.ts";
import type { ProjectSource } from "@devbox/machine/project.ts";
import { newSealKey } from "@devbox/machine/seal.ts";
import type { SealKey } from "@devbox/machine/seal.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { DockerError, NO_PROMPT } from "./docker.ts";
import type { GitEnv } from "./docker.ts";
import type { ProjectPlaces } from "./files.ts";

const keysDir = ({ state }: ProjectPlaces) => path.join(state, "keys");

const deployKeyFile = (places: ProjectPlaces, project: string) =>
  path.join(keysDir(places), project);

const knownHosts = (places: ProjectPlaces) =>
  path.join(keysDir(places), "known_hosts");

const SealKeyJson = Schema.fromJsonString(
  Schema.Struct({ key: Schema.String, sealTo: Schema.String })
);

/**
 * What this machine opens secrets with, made the first time it is asked for and kept in a file root
 * alone reads. Where that file cannot be written, the key lasts as long as this devboxd does.
 */
export const sealKeyHere = ({ state }: ProjectPlaces) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = path.join(state, "seal.json");

    const kept = Option.flatMap(
      yield* fs.readFileString(file).pipe(Effect.option),
      Schema.decodeUnknownOption(SealKeyJson)
    );

    if (Option.isSome(kept)) {
      return kept.value satisfies SealKey;
    }

    const made = yield* Effect.promise(newSealKey);
    yield* writeWhole(
      file,
      `${Schema.encodeSync(SealKeyJson)(made)}\n`,
      Option.some(0o600)
    ).pipe(Effect.ignore);

    return made;
  });

const isPrivate = (source: ProjectSource) =>
  source.kind === "repo" && isSshRepo(source.url);

const publicHalf = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(`${deployKeyFile(places, project)}.pub`)
      .pipe(Effect.orElseSucceed(() => ""));

    return text.trim();
  });

/**
 * The public half of the key this machine reads the repo of `source` with, or null for a source it
 * reads with none, and before the key is made.
 */
export const deployKeyOf = (
  places: ProjectPlaces,
  project: string,
  source: ProjectSource
) =>
  isPrivate(source)
    ? Effect.map(publicHalf(places, project), (line) =>
        line === "" ? null : line
      )
    : Effect.succeed(null);

const settleKey = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    if ((yield* publicHalf(places, project)) !== "") {
      return;
    }

    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const file = deployKeyFile(places, project);
    yield* fs.makeDirectory(keysDir(places), { recursive: true, mode: 0o700 });
    yield* fs.remove(file, { force: true });

    const { code } = yield* host.run([
      "ssh-keygen",
      "-q",
      "-t",
      "ed25519",
      "-N",
      "",
      "-C",
      `devbox-${project}`,
      "-f",
      file,
    ]);

    if (code !== 0) {
      return yield* Effect.fail("ssh-keygen failed");
    }
  }).pipe(
    Effect.mapError(
      () =>
        new DockerError({
          message:
            "devboxd could not make the project's deploy key. Is openssh-client installed?",
        })
    )
  );

/**
 * What git needs in its environment to read the repo of `source`: nothing asked at a terminal, and
 * for a private one the project's own key, made here the first time, and no other key or setting of
 * root's. The git host's own key is taken the first time and held to from then on.
 */
export const gitEnvOf = (
  places: ProjectPlaces,
  project: string,
  source: ProjectSource
) =>
  Effect.gen(function* () {
    if (!isPrivate(source)) {
      return NO_PROMPT;
    }

    yield* settleKey(places, project);

    return {
      ...NO_PROMPT,
      GIT_SSH_COMMAND: [
        "ssh -F /dev/null",
        `-i '${deployKeyFile(places, project)}'`,
        "-o IdentitiesOnly=yes",
        "-o BatchMode=yes",
        "-o ConnectTimeout=10",
        "-o StrictHostKeyChecking=accept-new",
        `-o UserKnownHostsFile='${knownHosts(places)}'`,
      ].join(" "),
    } satisfies GitEnv;
  });

/** Forgets the key of a project that is gone. */
export const forgetKey = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = deployKeyFile(places, project);
    yield* fs.remove(`${file}.pub`, { force: true });
    yield* fs.remove(file, { force: true });
  }).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not remove its key" })
    )
  );
