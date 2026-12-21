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
  text: string;
}

/**
 * A command to copy: mono in a bordered block on the page's ground, the whole command scrolling
 * sideways, with its operators and flags muted and a copy button over its right end.
 */
export const Command = ({ copyRef, text }: CommandProps) => {
  const { copied, copy } = useCopied(text);

  return (
    <div className="bg-page rounded-frame mt-4 p-1">
      <div className="relative">
        <pre className="edge rounded-panel text-fg overflow-x-hidden px-4 py-2">
          <code className="block [scrollbar-width:none] overflow-x-auto font-mono text-xs">
            {shellTokens(text).map(({ at, kind, text: piece }) => (
              <span className={TOKEN_CLASS[kind]} key={at}>
                {piece}
              </span>
            ))}
          </code>
        </pre>
        <button
          aria-label={copied ? "Copied" : "Copy command"}
          className="text-muted hover:text-fg bg-surface absolute top-1.5 right-1.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[color] duration-(--speed-quick)"
          onClick={() => {
            void copy();
          }}
          ref={copyRef}
          type="button"
        >
          <CopyIcon className="size-4" copied={copied} />
        </button>
      </div>
    </div>
  );
};
