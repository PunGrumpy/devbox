"use client";

import { useEffect, useState } from "react";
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
  selected: number;
  texts: readonly string[];
}

/**
 * A command to copy: mono in a bordered block on the page's ground, the whole command scrolling
 * sideways, with its operators and flags muted and a copy button over its right end.
 * With several `texts`, the one `selected` shows and the block eases to its height.
 */
export const Command = ({ copyRef, selected, texts }: CommandProps) => {
  const text = texts[selected] ?? "";
  const { copied, copy } = useCopied(text);
  const [code, setCode] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.target instanceof HTMLElement) {
        setHeight(entry.target.offsetHeight);
      }
    });

    if (code) {
      observer.observe(code);
    }

    return () => {
      observer.disconnect();
    };
  }, [code]);

  return (
    <div className="bg-page rounded-frame mt-4 p-1">
      <div className="relative">
        <pre className="edge rounded-panel text-fg overflow-x-hidden px-4 py-2">
          <span
            className="command-stack grid overflow-y-clip"
            style={{ height: height ?? undefined }}
          >
            {texts.map((line, index) => {
              const active = index === selected;

              return (
                <code
                  className={`col-start-1 row-start-1 block [scrollbar-width:none] self-start overflow-x-auto font-mono text-xs transition-opacity ease-linear ${active ? "delay-50 duration-250" : "pointer-events-none opacity-0 duration-(--speed-quick)"}`}
                  inert={!active}
                  key={line}
                  ref={active ? setCode : undefined}
                >
                  {shellTokens(line).map(({ at, kind, text: piece }) => (
                    <span className={TOKEN_CLASS[kind]} key={at}>
                      {piece}
                    </span>
                  ))}
                </code>
              );
            })}
          </span>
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
