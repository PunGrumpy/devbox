"use client";

import { useId, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

import { ADD, TAKE_OFF } from "@/components/dotfiles-head";
import { PANEL, Section } from "@/components/frame";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  ALIAS_IDEAS,
  aliasesIn,
  aliasNameTrouble,
  aliasRunsTrouble,
  withAlias,
  withNewAlias,
  withoutAlias,
} from "@/lib/aliases";
import type { Alias } from "@/lib/aliases";
import { fileAt, writeFile } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import { keepFocusNear } from "@/lib/focus-near";
import { hrefOf } from "@/lib/route";

import { RULES_FILE, visible } from "../../../packages/machine/src/dotfiles";

const ZSHRC = ".zshrc";

const FEW_COMMANDS = 2;

const troubleOf = ({ name, runs }: Pick<Alias, "name" | "runs">) =>
  aliasNameTrouble(name) ?? aliasRunsTrouble(runs);

const FIELDS = {
  autoCapitalize: "off",
  autoComplete: "off",
  autoCorrect: "off",
  spellCheck: false,
} as const;

interface CommandRowProps {
  alias: Alias;
  canChange: boolean;
  onOff: (row: HTMLElement | null) => void;
  onWrite: (alias: Alias) => void;
}

const CommandRow = ({ alias, canChange, onOff, onWrite }: CommandRowProps) => {
  const id = useId();
  const row = useRef<HTMLLIElement>(null);

  const [typed, setTyped] = useState<Pick<Alias, "name" | "runs"> | null>(null);

  const { name, runs } = typed ?? alias;
  const trouble = typed === null ? null : troubleOf(typed);

  const type = (next: Pick<Alias, "name" | "runs">) => {
    setTyped(next);

    if (troubleOf(next) === null) {
      onWrite({ ...next, line: alias.line });
    }
  };

  const field = {
    ...FIELDS,
    "aria-describedby": trouble === null ? undefined : id,
    "aria-invalid": trouble !== null,
    onBlur: ({ relatedTarget }: FocusEvent) => {
      if (trouble === null && row.current?.contains(relatedTarget) !== true) {
        setTyped(null);
      }
    },
    readOnly: !canChange,
  } as const;

  return (
    <li className="dot-command" ref={row}>
      <input
        {...field}
        aria-label="You type"
        onChange={({ target }) => {
          type({ runs, name: target.value });
        }}
        value={name}
      />
      <input
        {...field}
        aria-label={`${name} runs`}
        onChange={({ target }) => {
          type({ name, runs: target.value });
        }}
        value={runs}
      />
      {canChange ? (
        <button
          aria-label={`Take out ${visible(alias.name)}`}
          className={TAKE_OFF}
          onClick={() => {
            onOff(row.current);
          }}
          type="button"
        >
          <CloseIcon className="size-3" />
        </button>
      ) : null}
      {trouble === null ? null : (
        <p className="basis-full px-3 pb-2 text-xs" id={id} role="alert">
          {trouble}
        </p>
      )}
    </li>
  );
};

interface NewCommandProps {
  onAdd: (alias: Omit<Alias, "line">) => void;
  onClose: () => void;
}

const NewCommand = ({ onAdd, onClose }: NewCommandProps) => {
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState({ name: "", runs: "" });
  const [isAsked, setIsAsked] = useState(false);
  const trouble = isAsked ? troubleOf(typed) : null;

  const field = {
    ...FIELDS,
    "aria-describedby": trouble === null ? undefined : id,
    onKeyDown: ({ key }: KeyboardEvent) => {
      if (key === "Escape") {
        onClose();
      }
    },
  } as const;

  return (
    <li>
      <form
        className="dot-command"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setIsAsked(true);

          if (troubleOf(typed) === null) {
            onAdd(typed);
            setTyped({ name: "", runs: "" });
            setIsAsked(false);
            first.current?.focus();
          }
        }}
      >
        <input
          {...field}
          aria-invalid={
            trouble !== null && aliasNameTrouble(typed.name) !== null
          }
          aria-label="You type"
          autoFocus
          onChange={({ target }) => {
            setTyped({ ...typed, name: target.value });
          }}
          placeholder="name"
          ref={first}
          value={typed.name}
        />
        <input
          {...field}
          aria-invalid={
            trouble !== null && aliasRunsTrouble(typed.runs) !== null
          }
          aria-label="It runs"
          onChange={({ target }) => {
            setTyped({ ...typed, runs: target.value });
          }}
          placeholder="it runs"
          value={typed.runs}
        />
        <button className={`${ADD} px-3`} type="submit">
          Add
        </button>
        {trouble === null ? null : (
          <p className="basis-full px-3 pb-2 text-xs" id={id} role="alert">
            {trouble}
          </p>
        )}
      </form>
    </li>
  );
};

/** The short commands of a set's `.zshrc`, each on the line it stands on there. */
export const ShortCommands = ({ editing }: { editing: Editing }) => {
  const [isAdding, setIsAdding] = useState(false);
  const { canChange, content, devbox } = editing;

  const text =
    fileAt(content.files, ZSHRC)?.text ?? fileAt(devbox, ZSHRC)?.text ?? "";

  const own = aliasesIn(text);
  const names = new Set(own.map(({ name }) => name));

  const ideas =
    canChange && own.length < FEW_COMMANDS
      ? ALIAS_IDEAS.filter(({ name }) => !names.has(name))
      : [];

  const write = (next: string) => {
    writeFile(editing, ZSHRC, next);
  };

  if (!canChange && own.length === 0) {
    return null;
  }

  return (
    <Section
      action={
        canChange ? (
          <button
            aria-expanded={isAdding}
            className={ADD}
            onClick={() => {
              setIsAdding(!isAdding);
            }}
            type="button"
          >
            <PlusIcon />
            Add
          </button>
        ) : undefined
      }
      title="Short commands"
    >
      <ul className={`${PANEL} dot-pairs`}>
        {own.map((alias) => (
          <CommandRow
            alias={alias}
            canChange={canChange}
            key={alias.line}
            onOff={(row) => {
              keepFocusNear(row);
              write(withoutAlias(text, alias.line));
            }}
            onWrite={(next) => {
              write(withAlias(text, next));
            }}
          />
        ))}
        {isAdding ? (
          <NewCommand
            onAdd={(alias) => {
              write(withNewAlias(text, alias));
            }}
            onClose={() => {
              setIsAdding(false);
            }}
          />
        ) : null}
        {ideas.map((idea) => (
          <li className="dot-command text-muted" key={idea.name}>
            <code>{idea.name}</code>
            <code>
              <Clipped>{idea.runs}</Clipped>
            </code>
            <button
              aria-label={`Add ${idea.name}, which runs ${idea.runs}`}
              className={`${ADD} px-3`}
              onClick={() => {
                write(withNewAlias(text, idea));
              }}
              type="button"
            >
              Add
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
};

const FIRST_RULES = 5;

const rulesIn = (text: string) =>
  text.split("\n").flatMap((line) => {
    const rule = /^\s*[-*]\s+(?<says>\S.*)$/u.exec(line)?.groups?.says;

    return rule === undefined ? [] : [rule];
  });

/** The rules a set gives every agent on a machine, from its `AGENTS.md`. */
export const Rules = ({ editing }: { editing: Editing }) => {
  const text = fileAt(editing.content.files, RULES_FILE)?.text ?? null;
  const rules = rulesIn(text ?? "");

  if (!editing.canChange && text === null) {
    return null;
  }

  return (
    <Section
      action={
        <PageLink
          className={ADD}
          href={hrefOf({
            file: RULES_FILE,
            kind: "dotfiles",
            set: editing.id,
          })}
        >
          {text === null ? "Write them" : "Open"}
        </PageLink>
      }
      title="Rules for your agents"
    >
      <div className={`${PANEL} px-4 py-3 text-sm`}>
        {rules.length === 0 ? (
          <p className="text-muted">
            {text === null
              ? "None yet. They reach every agent on a machine that uses this."
              : "They are in the file, in no list."}
          </p>
        ) : (
          <ul className="dot-rules">
            {rules.slice(0, FIRST_RULES).map((rule, index) => (
              <li className="wrap-anywhere" key={`${rules.length - index}`}>
                {visible(rule)}
              </li>
            ))}
          </ul>
        )}
        {rules.length > FIRST_RULES ? (
          <p className="text-muted mt-2">
            {`${rules.length - FIRST_RULES} more in the file`}
          </p>
        ) : null}
      </div>
    </Section>
  );
};
