"use client";

import "./dotfiles.css";
import { useMemo } from "react";
import type { CSSProperties, PropsWithChildren, ReactNode } from "react";

import { aliasesIn } from "@/lib/aliases";
import { hueOf } from "@/lib/dotfiles-hue";
import { promptOf } from "@/lib/dotfiles-prompt";
import type { Prompt } from "@/lib/dotfiles-prompt";
import { glyphsOf, hasOddSymbol } from "@/lib/nerd-font";
import { isPromptPart } from "@/lib/prompt-edit";
import type { PromptPart } from "@/lib/prompt-edit";
import { drawPrompt } from "@/lib/starship";
import type { Drawn, Span } from "@/lib/starship";
import type { Session } from "@/lib/starship-modules";
import { INKS, PAPER, PLAIN } from "@/lib/starship-style";
import type { Look } from "@/lib/starship-style";
import { readToml } from "@/lib/toml";
import type { Toml } from "@/lib/toml";

import { visible } from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

const STATUS = "git status -sb";

const NOW = {
  ahead: 2,
  branch: "main",
  code: 0,
  modified: 1,
  path: "~/Developments/shop",
  took: 0,
  untracked: 1,
} satisfies Omit<Session, "host">;

const FAILED = { ...NOW, code: 1, took: 48 } satisfies Omit<Session, "host">;

const styleOf = (look: Look | null) => {
  const { ground, ink, marks } = look ?? PLAIN;
  const on = new Set(marks);
  const isTurned = on.has("inverted");

  const lines = [
    on.has("underline") ? "underline" : "",
    on.has("strikethrough") ? "line-through" : "",
  ].filter(Boolean);

  return {
    backgroundColor: (isTurned ? (ink ?? PAPER.ink) : ground) ?? undefined,
    color: (isTurned ? (ground ?? PAPER.ground) : ink) ?? undefined,
    fontStyle: on.has("italic") ? "italic" : undefined,
    fontWeight: on.has("bold") ? 700 : undefined,
    opacity: on.has("dimmed") ? 0.65 : undefined,
    textDecorationLine: lines.length === 0 ? undefined : lines.join(" "),
    visibility: on.has("hidden") ? "hidden" : undefined,
  } satisfies CSSProperties;
};

const Glyphs = ({ text }: { text: string }) =>
  glyphsOf(text).map((glyph) =>
    glyph.kind === "symbol" ? (
      <i
        className="dot-symbol"
        data-outline={glyph.outline ?? "none"}
        key={glyph.at}
      />
    ) : (
      glyph.says
    )
  );

const MOST_REPEATS = 240;

const Piece = ({ span }: { span: Span }) => {
  if (span.kind === "box") {
    return (
      <span className="dot-box">
        <Glyphs text={span.says} />
      </span>
    );
  }

  return (
    <span
      className={span.kind === "fill" ? "dot-fill" : undefined}
      style={styleOf(span.look)}
    >
      <Glyphs
        text={
          span.kind === "fill"
            ? span.says.repeat(
                Math.ceil(MOST_REPEATS / Math.max(span.says.length, 1))
              )
            : span.says
        }
      />
    </span>
  );
};

interface Run {
  readonly at: number;
  readonly part: string | null;
  readonly spans: readonly Span[];
  readonly tail: string;
}

const runsOf = (spans: readonly Span[]) => {
  const runs: Run[] = [];

  for (const [at, span] of spans.entries()) {
    const last = runs.at(-1);

    if (last !== undefined && last.part === span.part && span.kind !== "fill") {
      runs[runs.length - 1] = { ...last, spans: [...last.spans, span] };
    } else {
      runs.push({ at, part: span.part, spans: [span], tail: "" });
    }
  }

  return runs.map((run) => {
    const last = run.spans.at(-1);
    const says = last?.says.trimEnd() ?? "";

    return last?.kind === "text" && last.look?.ground === null && says !== ""
      ? ({
          ...run,
          spans: [...run.spans.slice(0, -1), { ...last, says }],
          tail: last.says.slice(says.length),
        } satisfies Run)
      : run;
  });
};

interface Picking {
  readonly onPick: (part: PromptPart) => void;
  readonly picked: PromptPart | null;
}

const Spans = ({
  picking,
  spans,
}: {
  picking: Picking | null;
  spans: readonly Span[];
}) =>
  runsOf(spans).map(({ at, part, spans: own, tail }) => {
    const pieces = own.map((span, index) => (
      <Piece key={`${at} ${own.length - index}`} span={span} />
    ));

    return picking !== null && isPromptPart(part) ? (
      <span key={at}>
        <button
          className="dot-part"
          data-picked={part === picking.picked ? "" : undefined}
          onClick={() => {
            picking.onPick(part);
          }}
          tabIndex={-1}
          type="button"
        >
          {pieces}
        </button>
        {tail}
      </span>
    ) : (
      <span key={at}>
        {pieces}
        {tail}
      </span>
    );
  });

const Caret = () => <i className="dot-caret" />;

const Line = ({
  children,
  isFilled = false,
}: PropsWithChildren<{ isFilled?: boolean }>) => (
  <p className="dot-line" data-filled={isFilled ? "" : undefined}>
    {children}
  </p>
);

const hasFill = (spans: readonly Span[]) =>
  spans.some(({ kind }) => kind === "fill");

interface AskingProps {
  drawn: Drawn | null;
  isFirst?: boolean;
  picking?: Picking | null;
  typed?: string;
}

const Asking = ({
  drawn,
  isFirst = false,
  picking = null,
  typed,
}: AskingProps) => {
  const after = typed ?? <Caret />;

  if (drawn === null) {
    return <Line>{after}</Line>;
  }

  const { isApart, lines, right } = drawn;

  return (
    <>
      {isApart && !isFirst ? <Line> </Line> : null}
      {lines.map((spans, index) => {
        const isLast = index === lines.length - 1;

        return (
          <Line
            isFilled={hasFill(spans)}
            key={`${lines.length - index} to the end`}
          >
            {isLast && right.length > 0 ? (
              <span className="dot-right">
                <Spans picking={picking} spans={right} />
              </span>
            ) : null}
            <Spans picking={picking} spans={spans} />
            {isLast ? after : null}
          </Line>
        );
      })}
    </>
  );
};

const GREEN = { color: INKS.green };
const RED = { color: INKS.red };

const Status = () => (
  <>
    <Line>
      {"## "}
      <span style={GREEN}>main</span>...
      <span style={RED}>origin/main</span>
      {" [ahead "}
      <span style={GREEN}>2</span>]
    </Line>
    <Line>
      <span style={RED}>{" M"}</span> app/cart.tsx
    </Line>
    <Line>
      <span style={RED}>??</span> app/gift.tsx
    </Line>
  </>
);

const Tests = () => (
  <>
    <Line>
      <span style={RED}>✗</span> cart keeps the gift
    </Line>
    <Line>
      {" 41 pass, "}
      <span style={RED}>1 fail</span>
    </Line>
  </>
);

/** A window of a terminal, `host` at its top. What is in it is a picture, so nothing in it is read out. */
export const Terminal = ({
  children,
  host,
  size = "full",
}: PropsWithChildren<{ host: string; size?: "card" | "full" }>) => (
  <div aria-hidden="true" className="dot-term" data-size={size}>
    <div className="dot-top">
      <i />
      <i />
      <i />
      <span>{host}</span>
    </div>
    <div className="dot-lines">{children}</div>
  </div>
);

const textOf = (spans: readonly Span[]) =>
  spans.map(({ kind, says }) => (kind === "fill" ? " " : says)).join("");

const heard = ({ lines, right }: Drawn) =>
  [...lines, right]
    .flatMap((spans) => {
      const line = visible(textOf(spans)).trim();

      return line === "" ? [] : [line];
    })
    .join(", ");

const typedOf = (files: readonly DotFile[]) => {
  const zshrc = files.find(({ path }) => path === ".zshrc")?.text ?? "";

  return aliasesIn(zshrc).find(({ runs }) => runs === STATUS)?.name ?? STATUS;
};

/** What draws a set's prompt and, where that is Starship, its file as read and the prompt it makes. */
export interface Drawing {
  readonly failed: Drawn | null;
  readonly now: Drawn | null;
  readonly prompt: Prompt;
  readonly toml: Toml | null;
}

/** Draws the prompt of `files` on a machine called `host`, by the words of the files alone. */
export const useDrawing = (
  files: readonly DotFile[],
  devbox: readonly DotFile[],
  host: string
) =>
  useMemo(() => {
    const prompt = promptOf(files, devbox);

    const toml =
      prompt.kind === "starship" && prompt.text !== null
        ? readToml(prompt.text)
        : null;

    return {
      prompt,
      toml,
      failed: toml === null ? null : drawPrompt(toml, { ...FAILED, host }),
      now: toml === null ? null : drawPrompt(toml, { ...NOW, host }),
    } satisfies Drawing;
  }, [devbox, files, host]);

const Undrawn = ({ prompt }: { prompt: Prompt }) => (
  <p className="dot-line dot-said">
    {prompt.kind === "other"
      ? `${prompt.by} draws this prompt, so the page cannot.`
      : `The settings of this prompt are in ~/${visible(prompt.path)}, which these dotfiles do not have.`}
  </p>
);

const NAMED = 3;

const listed = (names: readonly string[]) =>
  names.length > NAMED
    ? `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`
    : names.join(", ").replace(/, (?<last>[^,]*)$/u, " and $<last>");

const notesOf = ({ now, prompt, toml }: Drawing) => {
  if (now === null || toml === null || prompt.kind !== "starship") {
    return [];
  }

  const { broken, lines, odd, right } = now;
  const spans = [...lines.flat(), ...right];

  return [
    ...(toml.trouble === null
      ? []
      : [
          `Line ${toml.trouble} of the file is not right, so Starship leaves the whole file out until it is.`,
        ]),
    ...(broken.length === 0
      ? []
      : [`A bracket has no end in ${listed(broken.map(visible))}.`]),
    ...(odd.length === 0
      ? []
      : [
          `The page cannot draw ${listed(odd.map(visible))}. The machine does.`,
        ]),
    ...(spans.some(({ says }) => hasOddSymbol(says))
      ? [
          "A small square is a symbol your terminal's font has and this page has not.",
        ]
      : []),
  ];
};

interface PictureProps {
  children?: ReactNode;
  className?: string;
  /** The id of the set, which decides the color behind the terminal. */
  id: string;
}

/** The colored ground a terminal stands on. */
export const Ground = ({ children, className = "", id }: PictureProps) => (
  <div className={`dot-ground ${className}`} style={{ color: hueOf(id) }}>
    {children}
  </div>
);

interface ShellProps {
  drawing: Drawing;
  files: readonly DotFile[];
  host: string;
  onPick?: (part: PromptPart) => void;
  picked?: PromptPart | null;
}

/** A made-up moment in the shell of a set: its prompt three times, and what was typed at it. */
export const Shell = ({
  drawing,
  files,
  host,
  onPick,
  picked = null,
}: ShellProps) => {
  const { failed, now, prompt } = drawing;
  const notes = notesOf(drawing);

  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <figcaption className="sr-only">
        {now === null
          ? "The page cannot draw this prompt."
          : `The prompt reads: ${heard(now)}`}
      </figcaption>
      <Terminal host={host}>
        {now === null ? <Undrawn prompt={prompt} /> : null}
        <Asking drawn={now} isFirst typed={typedOf(files)} />
        <Status />
        <Asking drawn={now} typed="bun test" />
        <Tests />
        <Asking
          drawn={failed}
          picking={onPick === undefined ? null : { onPick, picked }}
        />
      </Terminal>
      {notes.map((note) => (
        <p className="text-fg text-xs" key={note}>
          {note}
        </p>
      ))}
    </figure>
  );
};

/** The same shell as small as a card shows it, cut off by the card's foot. */
export const SmallShell = ({
  devbox,
  files,
  host,
}: Pick<ShellProps, "files" | "host"> & { devbox: readonly DotFile[] }) => {
  const { now, prompt } = useDrawing(files, devbox, host);

  return (
    <Terminal host={host} size="card">
      {now === null ? <Undrawn prompt={prompt} /> : null}
      <Asking drawn={now} isFirst typed={typedOf(files)} />
      <Status />
      <Asking drawn={now} />
    </Terminal>
  );
};

/** The whole shell of files that nothing on the page changes. */
export const WholeShell = ({
  devbox,
  files,
  host,
}: Pick<ShellProps, "files" | "host"> & { devbox: readonly DotFile[] }) => (
  <Shell drawing={useDrawing(files, devbox, host)} files={files} host={host} />
);
