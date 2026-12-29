"use client";

import { useId, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { FIELD } from "@/components/form";
import { ACTION, PRIMARY } from "@/components/frame";
import type { Dropped } from "@/lib/dotfiles-start";

import {
  MAX_FILES,
  pathTrouble,
  visible,
} from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

const said = (path: string, why: string) =>
  `~/${visible(path)} cannot be in a setup: ${why}.`;

const troubleOf = (path: string, others: readonly string[]) => {
  if (path === "") {
    return "Say where it goes.";
  }

  const why = pathTrouble(path);

  if (why !== null) {
    return said(path, why);
  }

  return others.includes(path) ? "Two of these go to one place." : null;
};

const EMPTY: Dropped = { name: "", path: "", runs: false, text: "", why: null };

const countOf = (files: number) => (files === 1 ? "it" : `${files} files`);

const underHome = (typed: string) =>
  typed.trim().replace(/^(?:~|\$HOME)?\/+/u, "");

interface RowProps {
  file: Dropped;
  isFirst: boolean;
  isShown: boolean;
  isTaken: boolean;
  onPath: (path: string) => void;
  trouble: string | null;
}

const Row = ({
  file: { name, path, why },
  isFirst,
  isShown,
  isTaken,
  onPath,
  trouble,
}: RowProps) => {
  const id = useId();
  const note = why === null && isShown ? trouble : null;

  const under = () => {
    if (why !== null) {
      return `It stays out: ${why}.`;
    }

    return isTaken && trouble === null ? (
      <span className="text-muted">
        It takes the place of the one these dotfiles have.
      </span>
    ) : (
      note
    );
  };

  return (
    <li className="flex min-w-0 flex-col gap-2">
      <label className="text-muted min-w-0 truncate text-sm" htmlFor={id}>
        {name === "" ? "Where it goes" : visible(name)}
      </label>
      {why === null ? (
        <div className="dot-prefix">
          <span aria-hidden="true" className="text-muted font-mono text-sm">
            ~/
          </span>
          <input
            aria-describedby={`${id}-note`}
            aria-invalid={note !== null}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className={`${FIELD} pl-8`}
            data-first={isFirst ? "" : undefined}
            id={id}
            onChange={({ target }) => {
              onPath(underHome(target.value));
            }}
            placeholder=".config/bat/config"
            spellCheck={false}
            value={path}
          />
        </div>
      ) : null}
      <p className="min-h-4 text-xs wrap-anywhere" id={`${id}-note`}>
        {under()}
      </p>
    </li>
  );
};

interface AddFilesProps {
  /** What a person dropped or chose, or nothing for a new empty file. */
  dropped: readonly Dropped[];
  onAdd: (files: readonly DotFile[]) => void;
  onClose: () => void;
  /** Where the set has a file already. */
  taken: ReadonlySet<string>;
}

/** Asks where files go under home, before a set has them. */
export const AddFiles = ({ dropped, onAdd, onClose, taken }: AddFilesProps) => {
  const isNew = dropped.length === 0;
  const [files, setFiles] = useState(isNew ? [EMPTY] : dropped);
  const [isShown, setIsShown] = useState(!isNew);
  const form = useId();
  const fit = files.filter(({ why }) => why === null);

  const troubleAt = (index: number) =>
    troubleOf(
      files[index]?.path ?? "",
      files.flatMap(({ path, why }, at) =>
        at === index || why !== null ? [] : [path]
      )
    );

  const isWell =
    fit.length > 0 &&
    files.every(({ why }, index) => why !== null || troubleAt(index) === null);

  const isTooMany =
    new Set([...taken, ...fit.map(({ path }) => path)]).size > MAX_FILES;

  return (
    <DotDialog
      foot={
        <>
          <button className={ACTION} onClick={onClose} type="button">
            Cancel
          </button>
          <button
            aria-disabled={fit.length === 0 || isTooMany}
            className={PRIMARY}
            form={form}
            type="submit"
          >
            {isNew ? "Write it" : `Add ${countOf(fit.length)}`}
          </button>
        </>
      }
      onClose={onClose}
      staysBeside
      title={isNew ? "Add a file" : "Where these files go"}
    >
      <form
        className="min-h-0 overflow-y-auto overscroll-contain p-4 pt-2"
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setIsShown(true);

          if (isWell && !isTooMany) {
            onAdd(fit.map(({ path, runs, text }) => ({ path, runs, text })));
          }
        }}
      >
        <ul className="flex flex-col gap-2">
          {files.map((file, index) => (
            <Row
              file={file}
              isFirst={index === 0}
              isShown={isShown}
              isTaken={taken.has(file.path)}
              key={`${file.name} ${files.length - index}`}
              onPath={(path) => {
                setFiles(files.with(index, { ...file, path }));
              }}
              trouble={troubleAt(index)}
            />
          ))}
        </ul>
        {isTooMany ? (
          <p className="text-sm" role="alert">
            {`A setup holds ${MAX_FILES} files at most.`}
          </p>
        ) : null}
      </form>
    </DotDialog>
  );
};
