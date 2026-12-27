import path from "node:path";

import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Semaphore } from "effect";

import {
  DockerError,
  exists,
  unlessNaming,
  untag,
  whileNaming,
} from "./docker.ts";
import type { ProjectPlaces } from "./files.ts";

type Places = Pick<ProjectPlaces, "state">;

const pulledFile = ({ state }: Places) => path.join(state, "pulled");

const pulledIn = (places: Places) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(pulledFile(places))
      .pipe(Effect.orElseSucceed(() => ""));

    return text.split("\n").filter((line) => line !== "");
  });

const write = (places: Places, names: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = pulledFile(places);

    yield* names.length === 0
      ? fs.remove(file, { force: true })
      : writeWhole(
          file,
          names.map((name) => `${name}\n`).join(""),
          Option.some(0o600)
        );
  });

const noting = Semaphore.makeUnsafe(1);

const note = (
  places: Places,
  to: (names: readonly string[]) => readonly string[]
) =>
  noting
    .withPermit(
      Effect.flatMap(pulledIn(places), (names) => write(places, to(names)))
    )
    .pipe(
      Effect.mapError(
        () =>
          new DockerError({ message: "devboxd could not note what it pulls" })
      )
    );

/**
 * Has `names`, which images were pulled as, go with what `dropLeft` drops: at once, or while an
 * image is pulled once that pull ends, so what no longer needs them does not wait for it.
 */
export const willDrop = (places: Places, names: readonly string[]) =>
  names.length === 0
    ? Effect.void
    : note(places, (noted) => [...new Set([...noted, ...names])]);

/**
 * Writes down that `name` is about to be pulled, unless an image has it already, so it goes again
 * once a release or a database has the image under a name of its own, also when devboxd stops first.
 */
export const willPull = (places: Places) => (name: string) =>
  Effect.gen(function* () {
    if (yield* exists(["image", "inspect", name])) {
      return;
    }

    yield* willDrop(places, [name]);
  });

const dropPulled = (places: Places) =>
  Effect.gen(function* () {
    const names = yield* pulledIn(places);

    if (names.length > 0) {
      const gone = new Set(yield* Effect.filter(names, untag));
      yield* note(places, (noted) => noted.filter((name) => !gone.has(name)));
    }
  }).pipe(Effect.ignore);

/**
 * Does `run`, which pulls images, while no other image is pulled or removed by the name it was
 * pulled as. What an earlier pull left goes first, since a tag that moves leaves its old image
 * behind under a digest nobody wrote down.
 */
export const pulling = <A, E, R>(places: Places, run: Effect.Effect<A, E, R>) =>
  whileNaming(
    Effect.andThen(dropPulled(places), Effect.ensuring(run, dropPulled(places)))
  );

/**
 * Takes off the machine what a devboxd that stopped while it pulled left there, unless a pull is on
 * its way, which does so itself once it ends.
 */
export const dropLeft = (places: Places) =>
  Effect.gen(function* () {
    if ((yield* pulledIn(places)).length > 0) {
      yield* unlessNaming(dropPulled(places));
    }
  });
