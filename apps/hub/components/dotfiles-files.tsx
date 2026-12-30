"use client";

import { useState } from "react";

import { AddFiles } from "@/components/dotfiles-adding";
import { PANEL, Section, WHOLE_LINK } from "@/components/frame";
import { ChevronIcon, PlusIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { withFile } from "@/lib/dotfiles-draft";
import { changeFile, changeSet } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import {
  fileRows,
  firstOf,
  homePath,
  saysOf,
  sizeText,
} from "@/lib/dotfiles-files";
import type { FileRow } from "@/lib/dotfiles-files";
import { isFirstVersion } from "@/lib/dotfiles-kept";
import { readDropped } from "@/lib/dotfiles-start";
import type { Dropped } from "@/lib/dotfiles-start";
import { hrefOf, router } from "@/lib/route";

import { visible } from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

const FIRST = 8;

const MARKS = {
  changed: "Changed",
  gone: "Taken out",
  new: "New",
  same: null,
} satisfies Record<FileRow["standing"], string | null>;

interface RowProps {
  editing: Editing;
  row: FileRow;
}

const Row = ({
  editing,
  row: {
    file: { path, text },
    standing,
  },
}: RowProps) => {
  const says = saysOf(path);
  const mark = isFirstVersion(editing.from) ? null : MARKS[standing];
  const isGone = standing === "gone";

  const name = (
    <span className={says === null ? "font-mono" : "font-heading"}>
      {says ?? visible(homePath(path))}
    </span>
  );

  return (
    <li
      className={`relative flex min-h-12 min-w-0 items-center gap-3 px-3 py-1 text-sm transition-[background-color] duration-(--speed-quick) ${isGone ? "text-muted" : "hover:bg-fg/4"}`}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        {isGone ? (
          <Clipped>{name}</Clipped>
        ) : (
          <PageLink
            className={`block ${WHOLE_LINK}`}
            href={hrefOf({ file: path, kind: "dotfiles", set: editing.id })}
          >
            <Clipped under="li">{name}</Clipped>
          </PageLink>
        )}
        {says === null ? null : (
          <Clipped className="text-muted font-mono text-xs" under="li">
            {visible(homePath(path))}
          </Clipped>
        )}
      </span>
      {mark === null ? null : (
        <span className="flex shrink-0 items-center gap-2 text-xs">
          <span
            aria-hidden="true"
            className="bg-fg size-1 shrink-0 rounded-full"
          />
          {mark}
        </span>
      )}
      {isGone ? (
        <button
          aria-label={`Put ${visible(path)} back`}
          className={`${TEXT_LINK} text-xs`}
          onClick={() => {
            const was = editing.base.files.find((file) => file.path === path);

            if (was !== undefined) {
              changeFile(editing, path, { runs: was.runs, text: was.text });
            }
          }}
          type="button"
        >
          Put it back
        </button>
      ) : (
        <>
          <span className="text-muted shrink-0 text-xs tabular-nums">
            {sizeText(text)}
          </span>
          <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
        </>
      )}
    </li>
  );
};

/** The files of a set, and the ways to add one. */
export const Files = ({ editing }: { editing: Editing }) => {
  const [isWhole, setIsWhole] = useState(false);
  const [dropped, setDropped] = useState<readonly Dropped[] | null>(null);
  const { base, canChange, content, edits, id } = editing;
  const rows = fileRows(base, content, edits);
  const few = firstOf(rows.length, FIRST);
  const shown = isWhole ? rows : rows.slice(0, few);

  const add = (files: readonly DotFile[]) => {
    const isOne = dropped?.length === 0;
    const [first] = files;
    const held = new Map(content.files.map((file) => [file.path, file]));
    setDropped(null);

    changeSet(editing, (was) => {
      let next = was;

      for (const { path, runs, text } of files) {
        const kept = isOne ? held.get(path) : undefined;
        next = withFile(base, next, path, kept ?? { runs, text });
      }

      return next;
    });

    if (isOne && first !== undefined) {
      router.navigate({ file: first.path, kind: "dotfiles", set: id });
    }
  };

  const take = async (files: FileList) => {
    const chosen = [...files];

    if (chosen.length > 0) {
      setDropped(await readDropped(chosen));
    }
  };

  return (
    <Section
      action={
        canChange ? (
          <span className="flex items-center gap-4">
            <label className="text-muted hover:text-fg rounded-chip relative cursor-pointer text-sm transition-[color] duration-(--speed-quick) has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--focus)">
              From this computer
              <input
                className="absolute inset-0 w-full cursor-pointer opacity-0"
                multiple
                onChange={({ target }) => {
                  if (target.files !== null) {
                    void take(target.files);
                  }

                  target.value = "";
                }}
                type="file"
              />
            </label>
            <button
              className="text-muted hover:text-fg relative flex cursor-pointer items-center gap-1 text-sm transition-[color] duration-(--speed-quick) pointer-coarse:after:absolute pointer-coarse:after:-inset-3 [&_svg]:size-3"
              onClick={() => {
                setDropped([]);
              }}
              type="button"
            >
              <PlusIcon />
              Add
            </button>
          </span>
        ) : undefined
      }
      count={rows.length === 0 ? undefined : rows.length}
      title="Files"
    >
      <ul className={`${PANEL} divide-line divide-y overflow-hidden`}>
        {rows.length === 0 ? (
          <li className="text-muted flex min-h-12 items-center px-3 text-sm">
            None yet. A machine keeps devbox’s own until you add yours.
          </li>
        ) : null}
        {shown.map((row) => (
          <Row editing={editing} key={row.file.path} row={row} />
        ))}
        {few < rows.length ? (
          <li className="px-3 py-3 text-sm">
            <button
              aria-expanded={isWhole}
              className={TEXT_LINK}
              onClick={() => {
                setIsWhole(!isWhole);
              }}
              type="button"
            >
              {isWhole ? "Show fewer" : `Show all ${rows.length}`}
            </button>
          </li>
        ) : null}
      </ul>
      {canChange ? (
        <p className="text-muted mt-3 text-xs">
          Whoever runs this hub can read these files, so keep secrets on the
          machine that needs them.
        </p>
      ) : null}
      {dropped === null ? null : (
        <AddFiles
          dropped={dropped}
          onAdd={add}
          onClose={() => {
            setDropped(null);
          }}
          taken={new Set(content.files.map(({ path }) => path))}
        />
      )}
    </Section>
  );
};
