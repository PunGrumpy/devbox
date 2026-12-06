import { createHash } from "node:crypto";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import {
  BOARD_NAME_CHARS,
  BOARD_REPLY_BYTES,
  BOARD_TASKS,
  BOARD_TEXT_CHARS,
  BOARD_THREADS,
} from "@devbox/machine/board-read.ts";
import type {
  BoardRead,
  BoardTask,
  BoardThread,
} from "@devbox/machine/board-read.ts";
import { BOARD_URL } from "@devbox/machine/board.ts";
import { Http } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { withoutLinks } from "./runs.ts";

const BOARD_MS = 3000;

/**
 * Where `vb serve` signs the token for the board at `BOARD_URL`: `~/.config/board/local/`, named
 * by the first 32 hex digits of the SHA-256 of the board's URL, as `vb` itself looks for it. devbox
 * runs the board with the user's HOME and no XDG_CONFIG_HOME.
 */
export const boardTokenFile = (home: string) =>
  path.join(
    home,
    ".config",
    "board",
    "local",
    `${createHash("sha256").update(BOARD_URL).digest("hex").slice(0, 32)}.json`
  );

const Saved = Schema.fromJsonString(
  Schema.Struct({ url: Schema.String, token: Schema.String })
);

const Message = Schema.Struct({
  id: Schema.String,
  channel: Schema.String,
  text: Schema.String,
  createdAt: Schema.String,
  deleted: Schema.optionalKey(Schema.Boolean),
  by: Schema.Struct({ actor: Schema.String }),
  author: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ handle: Schema.String }))
  ),
  task: Schema.optionalKey(
    Schema.Struct({
      state: Schema.String,
      claim: Schema.NullOr(Schema.Struct({ actor: Schema.String })),
    })
  ),
});

type Message = typeof Message.Type;

const Summary = Schema.Struct({
  message: Message,
  replies: Schema.Number,
  last: Schema.NullOr(Message),
});

const Threads = Schema.fromJsonString(
  Schema.Struct({ threads: Schema.Array(Summary) })
);

const Tasks = Schema.fromJsonString(
  Schema.Struct({ tasks: Schema.Array(Summary) })
);

const OFF: BoardRead = { v: 1, board: "off" };
const UNREADABLE: BoardRead = { v: 1, board: "unreadable" };

const oneLine = (text: string, chars: number) =>
  withoutLinks(
    stripVTControlCharacters(text)
      .replaceAll(/\p{Cc}+/gu, " ")
      .replaceAll(/\s+/gu, " ")
      .trim()
  ).slice(0, chars);

const handles = (messages: readonly Message[]) =>
  new Map(
    messages.flatMap(({ author, by }) =>
      author === undefined || author === null
        ? []
        : [[by.actor, author.handle] as const]
    )
  );

const textOf = (message: Message) =>
  message.deleted === true ? "" : oneLine(message.text, BOARD_TEXT_CHARS);

const replyBytes = (read: BoardRead) =>
  Buffer.byteLength(JSON.stringify(JSON.stringify(read)));

const fitted = (threads: BoardThread[], tasks: BoardTask[]) => {
  const read = { v: 1, board: "read", threads, tasks } satisfies BoardRead;

  while (
    replyBytes(read) > BOARD_REPLY_BYTES &&
    threads.length + tasks.length > 0
  ) {
    if (threads.length >= tasks.length) {
      threads.pop();
    } else {
      tasks.pop();
    }
  }

  return read satisfies BoardRead;
};

const decoded = <A>(schema: Schema.Codec<A, string>, answer: Answer) =>
  answer.status >= 200 && answer.status <= 299
    ? Schema.decodeUnknownOption(schema)(answer.body)
    : Option.none<A>();

/**
 * What this machine's board shows: its latest threads, newest first, and its open tasks, oldest
 * first, each as text alone. It makes only GET requests, to the board at `BOARD_URL` with the token
 * `vb serve` signed for this user, and the token goes nowhere else.
 */
export const readBoard = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const http = yield* Http;

    const saved = Option.filter(
      Option.flatMap(
        yield* fs.readFileString(boardTokenFile(home)).pipe(Effect.option),
        Schema.decodeUnknownOption(Saved)
      ),
      ({ url }) => url === BOARD_URL
    );

    if (Option.isNone(saved)) {
      return OFF;
    }

    const get = (pathname: string) =>
      http.request(
        `${BOARD_URL}${pathname}`,
        {
          method: "GET",
          headers: { authorization: `Bearer ${saved.value.token}` },
        },
        BOARD_MS
      );

    const [threadsAnswer, tasksAnswer] = yield* Effect.all(
      [
        get(`/threads?limit=${BOARD_THREADS}`),
        get(`/tasks?limit=${BOARD_TASKS}`),
      ],
      { concurrency: 2 }
    );

    if (Option.isNone(threadsAnswer) || Option.isNone(tasksAnswer)) {
      return OFF;
    }

    const threads = decoded(Threads, threadsAnswer.value);
    const tasks = decoded(Tasks, tasksAnswer.value);

    if (Option.isNone(threads) || Option.isNone(tasks)) {
      return UNREADABLE;
    }

    const summaries = [...threads.value.threads, ...tasks.value.tasks];

    const handleOf = handles(
      summaries.flatMap(({ last, message }) =>
        last === null ? [message] : [message, last]
      )
    );

    const byOf = (message: Message) =>
      oneLine(
        handleOf.get(message.by.actor) ?? message.by.actor,
        BOARD_NAME_CHARS
      );

    const shownThreads = threads.value.threads
      .slice(-BOARD_THREADS)
      .toReversed()
      .map(
        ({ last, message, replies }) =>
          ({
            channel: oneLine(message.channel, BOARD_NAME_CHARS),
            id: oneLine(message.id, BOARD_NAME_CHARS),
            text: textOf(message),
            by: byOf(message),
            at: oneLine(message.createdAt, BOARD_NAME_CHARS),
            replies: Math.max(0, Math.trunc(replies)),
            last:
              last === null
                ? null
                : {
                    text: textOf(last),
                    by: byOf(last),
                    at: oneLine(last.createdAt, BOARD_NAME_CHARS),
                  },
          }) satisfies BoardThread
      );

    const shownTasks = tasks.value.tasks
      .slice(0, BOARD_TASKS)
      .flatMap(({ message }) => {
        const claim = message.task?.claim ?? null;

        return message.task === undefined
          ? []
          : [
              {
                channel: oneLine(message.channel, BOARD_NAME_CHARS),
                id: oneLine(message.id, BOARD_NAME_CHARS),
                text: textOf(message),
                state: oneLine(message.task.state, BOARD_NAME_CHARS),
                claimedBy:
                  claim === null
                    ? null
                    : oneLine(
                        handleOf.get(claim.actor) ?? claim.actor,
                        BOARD_NAME_CHARS
                      ),
              } satisfies BoardTask,
            ];
      });

    return fitted(shownThreads, shownTasks);
  });
