import { readFileSync, readlinkSync } from "node:fs";
import path from "node:path";

import { lockFile } from "@devbox/machine/lock.ts";
import { skillLinksFile } from "@devbox/machine/skills.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, Option, Result, Schedule, Schema } from "effect";

import { orNull } from "../clean/folder.ts";
import { defaultClaudeHome } from "./instructions.ts";
import { attempt } from "./skill-folders.ts";
import { skillsDir } from "./skill-links.ts";

const isAbsolute = (text: string) =>
  path.isAbsolute(text) && !text.includes("\0");

const isName = (text: string) =>
  path.basename(text) === text && !text.startsWith(".") && !text.includes("\0");

const Absolute = Schema.String.check(Schema.makeFilter(isAbsolute));

const LinksFile = Schema.fromJsonString(
  Schema.Struct({
    homes: Schema.Array(
      Schema.Struct({
        home: Absolute,
        links: Schema.Array(
          Schema.Struct({
            name: Schema.NonEmptyString.check(Schema.makeFilter(isName)),
            to: Absolute,
          })
        ),
      })
    ),
  })
);

/** What a press linked: for each Claude home, by its real path, the text of each link by its name. */
export type Pressed = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** No link by a press. */
export const NONE_PRESSED: Pressed = new Map();

const pressedIn = ({ homes }: typeof LinksFile.Type) =>
  new Map(
    homes.map(({ home, links }) => [
      home,
      new Map(links.map(({ name, to }) => [name, to])),
    ])
  ) satisfies Pressed;

/** What `skill-links.json` holds, or why nothing can be done by it. */
export const readPressed = (data: string) =>
  Result.match(
    attempt(() => readFileSync(skillLinksFile(data), "utf-8")),
    {
      onFailure: (why) =>
        why === "gone"
          ? Result.succeed(NONE_PRESSED)
          : Result.fail("unread" as const),
      onSuccess: (text) =>
        Result.fromOption(
          Option.map(Schema.decodeUnknownOption(LinksFile)(text), pressedIn),
          () => "unread" as const
        ),
    }
  );

/** Writes `pressed` whole. A home without a link is left out. */
export const writePressed = (data: string, pressed: Pressed) => {
  const homes = [...pressed].flatMap(([home, links]) =>
    links.size === 0
      ? []
      : [{ home, links: [...links].map(([name, to]) => ({ name, to })) }]
  );

  return writeWhole(
    skillLinksFile(data),
    `${Schema.encodeSync(LinksFile)({ homes })}\n`,
    Option.some(0o600)
  );
};

/** `pressed` without the links `isLeftOut` names. */
export const pressedWithout = (
  pressed: Pressed,
  isLeftOut: (home: string, name: string, to: string) => boolean
) =>
  new Map(
    [...pressed].map(([home, links]) => [
      home,
      new Map([...links].filter(([name, to]) => !isLeftOut(home, name, to))),
    ])
  ) satisfies Pressed;

const LOCK_EVERY_MS = 50;

const LOCK_TRIES = 200;

/**
 * Holds the file of pressed links for as long as the scope lasts. Null where it does, else why not:
 * another process holds it, or it cannot be held at all. With `waits`, it tries for up to 10 s.
 */
export const holdPressed = (data: string, waits: boolean) =>
  Effect.map(
    Effect.acquireRelease(
      lockFile(`${skillLinksFile(data)}.lock`).pipe(
        Effect.retry({
          while: ({ held }) => held,
          times: waits ? LOCK_TRIES : 0,
          schedule: Schedule.spaced(LOCK_EVERY_MS),
        }),
        Effect.result
      ),
      Result.match({
        onFailure: () => Effect.void,
        onSuccess: (lock) =>
          Effect.sync(() => {
            lock.close();
          }),
      }),
      { interruptible: true }
    ),
    Result.match({
      onFailure: ({ held }) => (held ? ("busy" as const) : ("failed" as const)),
      onSuccess: () => null,
    })
  );

/**
 * What a link a press makes says, so that it ends at `folder`, the real path of a skill. A devbox from
 * before there were such links takes every link off that says a name right below `skills` of the
 * default Claude home, unless it chose that skill. So a link to a skill there says `skills/./<name>`.
 */
export const pressedText = (data: string, folder: string) => {
  const { base, dir } = path.parse(folder);

  return dir === skillsDir(defaultClaudeHome(data))
    ? `${dir}/./${base}`
    : folder;
};

/** What the link at `file` says, or null where there is no link. */
export const linkAt = (file: string) => orNull(() => readlinkSync(file));
