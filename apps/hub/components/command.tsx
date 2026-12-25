"use client";

import type { Ref } from "react";

import { useCopied } from "@/components/copy";
import { CopyIcon } from "@/components/icons";
import { shellTokens } from "@/lib/shell";
import type { TokenKind } from "@/lib/shell";

const TOKEN_CLASS = {
  function: "",
  operator: "text-muted",
  plain: "",
  property: "text-muted",
} satisfies Record<TokenKind, string>;

interface CommandProps {
  copyRef?: Ref<HTMLButtonElement>;
  /** What the copy button is called, for a text that is not a command. */
  label?: string;
  text: string;
}

/**
 * A command to copy: mono in one bordered block, the whole command scrolling sideways, with its
 * operators and flags muted and a copy button at its right end.
 */
export const Command = ({
  copyRef,
  label = "Copy command",
  text,
}: CommandProps) => {
  const { copied, copy } = useCopied(text);

  return (
    <div className="edge rounded-panel text-fg flex items-start gap-2 py-1 pr-2 pl-4">
      <pre className="min-w-0 flex-1 py-1">
        <code className="block [scrollbar-width:none] overflow-x-auto font-mono text-xs">
          {shellTokens(text).map(({ at, kind, text: piece }) => (
            <span className={TOKEN_CLASS[kind]} key={at}>
              {piece}
            </span>
          ))}
        </code>
      </pre>
      <button
        aria-label={copied ? "Copied" : label}
        className="text-muted hover:text-fg hover:bg-fg/8 relative grid size-6 shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
        onClick={() => {
          void copy();
        }}
        ref={copyRef}
        type="button"
      >
        <CopyIcon className="size-4" copied={copied} />
      </button>
    </div>
  );
};
