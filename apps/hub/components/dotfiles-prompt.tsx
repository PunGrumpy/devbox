"use client";

import { useId } from "react";

import { PART_ROW } from "@/components/dotfiles-frame";
import type { Drawing } from "@/components/dotfiles-shell";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { writeFile } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import {
  colorOf,
  isPartOn,
  markOf,
  PART_LABEL,
  PROMPT_MARKS,
  PROMPT_PARTS,
  SWATCHES,
  withBold,
  withMark,
  withPart,
  withSwatch,
} from "@/lib/prompt-edit";
import type { PromptPart, Swatch } from "@/lib/prompt-edit";
import { hrefOf } from "@/lib/route";
import { INKS, PAPER } from "@/lib/starship-style";
import type { Toml } from "@/lib/toml";

import { visible } from "../../../packages/machine/src/dotfiles";

const inkOf = (swatch: Swatch) =>
  swatch === "none" ? PAPER.ink : INKS[swatch];

interface PartProps {
  onOpen: (part: PromptPart | null) => void;
  onWrite: (text: string) => void;
  open: PromptPart | null;
  part: PromptPart;
  toml: Toml;
}

const Marks = ({ onWrite, toml }: Pick<PartProps, "onWrite" | "toml">) => {
  const now = markOf(toml);

  return (
    <div className="flex flex-wrap items-center gap-1 pb-3">
      {PROMPT_MARKS.map(({ says }) => (
        <button
          aria-label={`Type after ${says}`}
          aria-pressed={now === says}
          className="dot-key min-w-10 font-mono"
          key={says}
          onClick={() => {
            onWrite(withMark(toml, says));
          }}
          type="button"
        >
          {says}
        </button>
      ))}
      {PROMPT_MARKS.some(({ says }) => says === now) ? null : (
        <span className="text-muted ml-1 text-xs">Your own</span>
      )}
    </div>
  );
};

const Colors = ({
  onWrite,
  part,
  toml,
}: Pick<PartProps, "onWrite" | "part" | "toml">) => {
  const color = colorOf(toml, part);

  if (color === null) {
    return (
      <p className="text-muted pb-3 text-xs">
        Its color is in the format of the file.
      </p>
    );
  }

  return (
    <div className="pb-3">
      <div className="flex flex-wrap items-center gap-1">
        {SWATCHES.map(({ label, name }) => (
          <button
            aria-label={label}
            aria-pressed={color.swatch === name}
            className="dot-swatch"
            key={name}
            onClick={() => {
              onWrite(withSwatch(toml, part, name));
            }}
            style={{ color: inkOf(name) }}
            type="button"
          />
        ))}
        <button
          aria-pressed={color.isBold}
          className="dot-key ml-auto font-sans font-bold"
          onClick={() => {
            onWrite(withBold(toml, part, !color.isBold));
          }}
          type="button"
        >
          Bold
        </button>
      </div>
      {color.swatch === null ? (
        <p className="text-muted mt-2 text-xs">
          <Clipped>
            Your own: <span className="font-mono">{visible(color.style)}</span>
          </Clipped>
        </p>
      ) : null}
    </div>
  );
};

const Dot = ({ part, toml }: Pick<PartProps, "part" | "toml">) => {
  const swatch = colorOf(toml, part)?.swatch ?? null;

  return (
    <span
      aria-hidden="true"
      className="dot-ink"
      data-own={swatch === null ? "" : undefined}
      style={swatch === null ? undefined : { color: inkOf(swatch) }}
    />
  );
};

interface PartNameProps extends Pick<PartProps, "part" | "toml"> {
  controls: string;
  isOpen: boolean;
  onToggle: () => void;
}

const PartName = ({
  controls,
  isOpen,
  onToggle,
  part,
  toml,
}: PartNameProps) => {
  const isMark = part === "character";

  return (
    <button
      aria-controls={isOpen ? controls : undefined}
      aria-expanded={isOpen}
      className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
      onClick={onToggle}
      type="button"
    >
      {isMark ? null : <Dot part={part} toml={toml} />}
      <span className="min-w-0 truncate">{PART_LABEL[part]}</span>
      {isMark ? (
        <Clipped className="text-muted ml-auto max-w-24 font-mono">
          {visible(markOf(toml))}
        </Clipped>
      ) : null}
    </button>
  );
};

const Part = ({ onOpen, onWrite, open, part, toml }: PartProps) => {
  const id = useId();
  const isMark = part === "character";
  const isOn = isPartOn(toml, part);
  const opens = part !== "line_break" && (isOn || isMark);
  const isOpen = open === part && opens;

  return (
    <li
      className={`rounded-panel px-2 transition-[background-color] duration-(--speed-quick) ${isOpen ? "bg-fg/4" : ""}`}
    >
      <div className={PART_ROW}>
        {opens ? (
          <PartName
            controls={id}
            isOpen={isOpen}
            onToggle={() => {
              onOpen(isOpen ? null : part);
            }}
            part={part}
            toml={toml}
          />
        ) : (
          <span
            className={`min-w-0 flex-1 truncate ${isOn ? "" : "text-muted"}`}
          >
            {PART_LABEL[part]}
          </span>
        )}
        {isMark ? null : (
          <button
            aria-checked={isOn}
            aria-label={PART_LABEL[part]}
            className="dot-switch"
            onClick={() => {
              onWrite(withPart(toml, part, !isOn));
            }}
            role="switch"
            type="button"
          />
        )}
      </div>
      {isOpen ? (
        <div id={id}>
          {isMark ? (
            <Marks onWrite={onWrite} toml={toml} />
          ) : (
            <Colors onWrite={onWrite} part={part} toml={toml} />
          )}
        </div>
      ) : null}
    </li>
  );
};

const nameOf = (path: string) => path.split("/").at(-1) ?? path;

interface PromptControlsProps extends Pick<PartProps, "onOpen" | "open"> {
  drawing: Drawing;
  editing: Editing;
}

/**
 * The parts of a prompt and their colors. Each writes one place of the prompt's own file and leaves
 * the rest of it as it is.
 */
export const PromptControls = ({
  drawing: { prompt, toml },
  editing,
  onOpen,
  open,
}: PromptControlsProps) => {
  if (prompt.kind === "other") {
    return null;
  }

  const file = (
    <PageLink
      className="text-muted hover:text-fg min-w-0 font-mono text-xs transition-[color] duration-(--speed-quick)"
      href={hrefOf({ file: prompt.path, kind: "dotfiles", set: editing.id })}
    >
      <Clipped>{visible(nameOf(prompt.path))}</Clipped>
    </PageLink>
  );

  return (
    <section
      aria-label="Prompt"
      className="border-line max-@3xl:border-t min-w-0 px-2 pt-3 pb-2 text-sm @3xl:border-l"
    >
      <header className="flex h-8 items-center justify-between gap-4 px-2">
        <h2 className="font-heading">Prompt</h2>
        {file}
      </header>
      {toml === null || toml.trouble !== null ? (
        <p className="text-muted px-2 py-2">
          {toml === null
            ? "Its settings are in a file these dotfiles do not have. "
            : `Line ${toml.trouble} of its file is not right, so nothing here can change it. `}
          <PageLink
            className={TEXT_LINK}
            href={hrefOf({
              file: prompt.path,
              kind: "dotfiles",
              set: editing.id,
            })}
          >
            {toml === null ? "Write it" : "Open the file"}
          </PageLink>
        </p>
      ) : (
        <ul>
          {PROMPT_PARTS.map((part) => (
            <Part
              key={part}
              onOpen={onOpen}
              onWrite={(text) => {
                writeFile(editing, prompt.path, text);
              }}
              open={open}
              part={part}
              toml={toml}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
