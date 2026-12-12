"use client";

import { useEffect, useState } from "react";

import { EmptyCard, Frame, Panel } from "@/components/frame";
import {
  BOARD_POLL_MS,
  boardSentence,
  boardSilence,
  byChannel,
  claimOf,
  postedAgo,
  requestBoard,
} from "@/lib/board";
import type { BoardAnswer, BoardTask, BoardThread } from "@/lib/board";
import type { Machine } from "@/lib/machines";
import { markSignedOut } from "@/lib/store";

const ROW = "border-rule-half border-t py-2.5 first:border-t-0 first:pt-0";

const Note = ({ children }: { children: string }) => (
  <p className="text-nav text-soft max-w-(--measure)">{children}</p>
);

const Byline = ({ at, by, now }: { at: string; by: string; now: number }) => {
  const when = postedAgo(at, now);

  return (
    <span className="text-muted">{when === "" ? by : `${by}, ${when}`}</span>
  );
};

const Thread = ({ now, thread }: { now: number; thread: BoardThread }) => (
  <li className={ROW}>
    <p className="wrap-anywhere">{thread.text}</p>
    <p className="text-nav mt-0.5">
      <Byline at={thread.at} by={thread.by} now={now} />
      {thread.replies === 0 ? null : (
        <span className="text-muted">{` · ${thread.replies} ${thread.replies === 1 ? "reply" : "replies"}`}</span>
      )}
    </p>
    {thread.last === null ? null : (
      <p className="text-nav text-soft border-rule-half mt-1 border-l-2 pl-2 wrap-anywhere">
        {thread.last.text}{" "}
        <Byline at={thread.last.at} by={thread.last.by} now={now} />
      </p>
    )}
  </li>
);

const Task = ({ task }: { task: BoardTask }) => (
  <li className={ROW}>
    <p className="wrap-anywhere">{task.text}</p>
    <p className="text-nav text-muted mt-0.5 wrap-anywhere">
      {`${task.channel} · ${task.state} · ${claimOf(task)}`}
    </p>
  </li>
);

/** What one read of the Board shows, or the one line that says why it shows nothing. */
export const BoardView = ({
  answer,
  name,
  now,
}: {
  answer: BoardAnswer | null;
  name: string;
  now: number;
}) => {
  if (answer === null) {
    return <Note>{`Reading ${name}'s Board…`}</Note>;
  }

  if (!answer.ok) {
    return <Note>{answer.message}</Note>;
  }

  const { read } = answer;
  const sentence = boardSentence(name, read);

  if (sentence !== null || read.board !== "read") {
    return <Note>{sentence ?? ""}</Note>;
  }

  return (
    <div className="flex flex-col gap-4">
      {byChannel(read.threads).map(({ channel, threads }) => (
        <div key={channel}>
          <h3 className="text-nav text-soft mb-1.5 wrap-anywhere">{channel}</h3>
          <ul>
            {threads.map((thread) => (
              <Thread key={thread.id} now={now} thread={thread} />
            ))}
          </ul>
        </div>
      ))}
      {read.tasks.length === 0 ? null : (
        <div>
          <h3 className="text-nav text-soft mb-1.5">Open tasks</h3>
          <ul>
            {read.tasks.map((task) => (
              <Task key={task.id} task={task} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

interface BoardSectionProps {
  machine: Machine;
  now: number;
  /** Whether the section is on screen, so the page reads the Board only then. */
  shown: boolean;
}

/**
 * What the agents on a machine post to its Board, in a framed panel: the latest threads by channel
 * and the open tasks with who holds them, or one line on why there are none. The page reads it through the hub while the section shows, and
 * changes nothing on the Board.
 */
export const BoardSection = ({ machine, now, shown }: BoardSectionProps) => {
  const [answer, setAnswer] = useState<BoardAnswer | null>(null);
  const silence = boardSilence(machine);
  const { name } = machine;

  useEffect(() => {
    let live = true;
    let timer: number | undefined;

    const read = async () => {
      const answered = await requestBoard(name);

      if (!live) {
        return;
      }

      if (answered.ok || !answered.signedOut) {
        setAnswer(answered);
      } else {
        markSignedOut();
      }
    };

    if (shown && silence === null) {
      timer = window.setTimeout(
        () => {
          void read();
        },
        answer === null ? 0 : BOARD_POLL_MS
      );
    }

    return () => {
      live = false;

      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [answer, name, shown, silence]);

  return silence === null ? (
    <Panel icon="summary" title="Board">
      <BoardView answer={answer} name={name} now={now} />
    </Panel>
  ) : (
    <Frame icon="summary" title="Board">
      <EmptyCard>{silence}</EmptyCard>
    </Frame>
  );
};
