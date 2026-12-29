"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { Code } from "@/components/dotfiles-code";
import type { CodeHandle } from "@/components/dotfiles-code";
import { DotDialog } from "@/components/dotfiles-dialog";
import { ACTION, PRIMARY, SMALL_ACTION } from "@/components/frame";
import { checkFile } from "@/lib/dotfiles-check";
import type { Found } from "@/lib/dotfiles-check";
import { saidFine } from "@/lib/dotfiles-draft";
import { changeFile, changeSet, fileAt } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import { homePath, saysOf } from "@/lib/dotfiles-files";
import { isFirstVersion } from "@/lib/dotfiles-kept";
import { drafts } from "@/lib/dotfiles-store";

import { pathTrouble, visible } from "../../../packages/machine/src/dotfiles";

const PAUSE_MS = 250;

const CRLF = "\r\n";

interface FoundBarProps {
  found: readonly Found[];
  onFine: (line: number) => void;
  onShow: (line: number) => void;
  onTakeOut: (line: number) => void;
}

const FoundBar = ({ found, onFine, onShow, onTakeOut }: FoundBarProps) => {
  const [first] = found;

  if (first === undefined) {
    return null;
  }

  const { isAsked, isStop, line, says, why } = first;

  return (
    <div
      className="dot-found border-line flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-sm"
      role="alert"
    >
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-heading wrap-anywhere">{says}</p>
        <p className="text-muted text-xs wrap-anywhere">
          {why}
          {found.length > 1 ? ` ${found.length - 1} more after this one.` : ""}
        </p>
      </div>
      {line === null ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={SMALL_ACTION}
            onClick={() => {
              onShow(line);
            }}
            type="button"
          >
            Show it
          </button>
          {isAsked ? (
            <button
              className={SMALL_ACTION}
              onClick={() => {
                onFine(line);
              }}
              type="button"
            >
              It is not one
            </button>
          ) : null}
          {isStop ? (
            <button
              className={SMALL_ACTION}
              onClick={() => {
                onTakeOut(line);
              }}
              type="button"
            >
              Take the line out
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
};

interface EditorProps {
  editing: Editing;
  onClose: () => void;
  /** Closes the editor and goes on to save the set. */
  onSave: () => void;
  path: string;
}

/**
 * One file of a set, whole, over the page. What is typed goes to what the set has unsaved a moment
 * after the last key, and at once when the editor or the page goes away.
 */
export const Editor = ({ editing, onClose, onSave, path }: EditorProps) => {
  const { base, canChange, content, devbox, edits, from } = editing;
  const own = fileAt(content.files, path);
  const was = fileAt(base.files, path)?.text;
  const start = own?.text ?? fileAt(devbox, path)?.text ?? "";

  const [keys, setKeys] = useState(0);

  const look = (text: string) =>
    checkFile({ path, text, was, fine: edits.fine.get(path) ?? [] });

  const [found, setFound] = useState<readonly Found[]>(() => look(start));
  const code = useRef<CodeHandle>(null);
  const typed = useRef<string | null>(null);

  const written = (text: string) =>
    start.includes(CRLF) ? text.replaceAll("\n", CRLF) : text;

  const send = () => {
    const text = typed.current;
    typed.current = null;

    if (text !== null && canChange) {
      changeFile(editing, path, {
        runs: own?.runs ?? text.startsWith("#!"),
        text: written(text),
      });
    }

    setFound(look(text ?? own?.text ?? start));
  };

  const push = useEffectEvent((typedKeys: number) => {
    if (typedKeys > 0) {
      send();
    }
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      push(keys);
    }, PAUSE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [keys]);

  const pushNow = useEffectEvent(send);

  useEffect(() => {
    const leave = () => {
      pushNow();
      drafts.flush();
    };

    window.addEventListener("beforeunload", leave, { capture: true });
    window.addEventListener("pagehide", leave, { capture: true });

    return () => {
      window.removeEventListener("beforeunload", leave, { capture: true });
      window.removeEventListener("pagehide", leave, { capture: true });
      pushNow();
    };
  }, []);

  const lines = useMemo(
    () =>
      was === undefined || isFirstVersion(from)
        ? null
        : new Set(was.split("\n")),
    [from, was]
  );

  const bad = useMemo(
    () => new Set(found.flatMap(({ line }) => (line === null ? [] : [line]))),
    [found]
  );

  const isChanged = keys > 0 || edits.files.has(path);
  const trouble = pathTrouble(path);

  if (trouble !== null) {
    return (
      <DotDialog
        foot={
          <button className={PRIMARY} onClick={onClose} type="button">
            Close
          </button>
        }
        onClose={onClose}
        title="No such file"
      >
        <p className="p-4 pt-2 text-sm wrap-anywhere">
          {`${visible(homePath(path))} cannot be in a setup: ${trouble}.`}
        </p>
      </DotDialog>
    );
  }

  const about = () => {
    if (own !== undefined || !canChange) {
      return saysOf(path) ?? "";
    }

    return start === ""
      ? "This setup has no such file yet. Type, and it does."
      : "This is devbox's own. What you change here is yours.";
  };

  return (
    <DotDialog
      beside={
        isChanged && !isFirstVersion(from) ? (
          <span className="text-muted shrink-0 text-xs">Changed</span>
        ) : null
      }
      foot={
        <>
          <p className="text-muted min-w-0 flex-[1_1_12rem] text-xs">
            {about()}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {canChange && own !== undefined ? (
              <button
                className={ACTION}
                onClick={() => {
                  typed.current = null;
                  changeFile(editing, path, null);
                  onClose();
                }}
                type="button"
              >
                Take it out
              </button>
            ) : null}
            {canChange ? (
              <button
                aria-disabled={!isChanged}
                className={PRIMARY}
                onClick={() => {
                  if (isChanged) {
                    send();
                    onSave();
                  }
                }}
                type="button"
              >
                Save
              </button>
            ) : (
              <button className={PRIMARY} onClick={onClose} type="button">
                Close
              </button>
            )}
          </div>
        </>
      }
      isPath
      isWide
      onClose={() => {
        send();
        onClose();
      }}
      title={visible(homePath(path))}
    >
      <Code
        bad={bad}
        isReadOnly={!canChange}
        label={`What ${visible(homePath(path))} says`}
        onText={(text) => {
          typed.current = text;
          setKeys(keys + 1);
        }}
        path={path}
        ref={code}
        startText={start}
        was={lines}
      />
      <FoundBar
        found={canChange ? found : []}
        onFine={(line) => {
          const says = (code.current?.read() ?? "").split("\n")[line - 1] ?? "";

          changeSet(editing, (all) => saidFine(all, path, says));
          setFound((all) => all.filter((each) => each.line !== line));
        }}
        onShow={(line) => {
          code.current?.show(line);
        }}
        onTakeOut={(line) => {
          code.current?.takeOut(line);
          send();
        }}
      />
    </DotDialog>
  );
};
