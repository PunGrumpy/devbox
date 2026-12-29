import { useEffect, useMemo, useState } from "react";

import { hub } from "@/components/factory-hub";
import type { BoardTask } from "@/lib/board";
import type { MachineTask } from "@/lib/factory";
import type { Machine } from "@/lib/machines";

const EVERY_MS = 30_000;

const runsBoard = (machine: Machine) =>
  hub().boardSilence(machine) === null &&
  (machine.chosen !== null || machine.apps.some(({ id }) => id === "board"));

type Boards = ReadonlyMap<string, readonly BoardTask[]>;

const NO_BOARDS: Boards = new Map();

/**
 * The open tasks on the Board of each machine that runs one, read every 30 seconds while the page is
 * in front. A Board that does not answer has none until it does. Also says whether there is a Board
 * at all.
 */
export const useBoards = (machines: readonly Machine[]) => {
  const [boards, setBoards] = useState(NO_BOARDS);

  const names = machines
    .flatMap((machine) => (runsBoard(machine) ? [machine.name] : []))
    .join("\n");

  useEffect(() => {
    const { markSignedOut, requestBoard } = hub();
    const asked = names === "" ? [] : names.split("\n");
    let isLive = true;

    const readOne = async (name: string) => {
      const answer = await requestBoard(name);

      if (!isLive) {
        return;
      }

      if (!answer.ok && answer.signedOut) {
        markSignedOut();

        return;
      }

      const tasks =
        answer.ok && answer.read.board === "read" ? answer.read.tasks : [];

      setBoards((before) =>
        JSON.stringify(before.get(name)) === JSON.stringify(tasks)
          ? before
          : new Map([...before, [name, tasks]])
      );
    };

    const readAll = () => {
      if (!document.hidden) {
        for (const name of asked) {
          void readOne(name);
        }
      }
    };

    readAll();

    const timer = setInterval(readAll, EVERY_MS);

    return () => {
      isLive = false;
      clearInterval(timer);
    };
  }, [names]);

  const tasks = useMemo(
    () =>
      names
        .split("\n")
        .flatMap((machine) =>
          (boards.get(machine) ?? []).map(
            (task) => ({ machine, task }) satisfies MachineTask
          )
        ),
    [boards, names]
  );

  return { hasBoard: names !== "", tasks };
};
