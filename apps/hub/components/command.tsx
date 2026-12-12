"use client";

import { useEffect, useRef, useState } from "react";
import type { Ref } from "react";

import { useCopied } from "@/components/copy";
import { CopyIcon } from "@/components/icons";
import { shine } from "@/lib/sheen";
import { shellTokens } from "@/lib/shell";
import type { TokenKind } from "@/lib/shell";

const TOKEN_CLASS = {
  function: "text-code-function",
  operator: "text-code-operator",
  plain: "",
  property: "text-code-property",
} satisfies Record<TokenKind, string>;

interface CommandProps {
  copyRef?: Ref<HTMLButtonElement>;
  selected: number;
  texts: readonly string[];
}

/**
 * A command to copy, as Rex's docs draw one: mono in ink at 13.125 px on a 22.5 px line, in a
 * white block with Rex's edge on a paper ground so the edge shows, the whole command scrolling
 * sideways, and a white copy button over its right end. Copying lights the block with Rex's sweep.
 * With several `texts`, the one `selected` shows and the block eases to its height.
 */
export const Command = ({ copyRef, selected, texts }: CommandProps) => {
  const text = texts[selected] ?? "";
  const { copied, copy } = useCopied(text);
  const overlay = useRef<HTMLSpanElement>(null);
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

  const handleCopy = async () => {
    await copy();

    if (overlay.current) {
      shine(overlay.current);
    }
  };

  return (
    <div className="bg-paper rounded-frame mt-4 p-1.25">
      <div className="relative">
        <pre className="edge rounded-panel text-ink overflow-x-hidden px-[calc(0.9375rem-1px)] py-[calc(0.625rem-1px)]">
          <span
            className="command-stack grid overflow-y-clip"
            style={{ height: height ?? undefined }}
          >
            {texts.map((line, index) => {
              const active = index === selected;

              return (
                <code
                  className={`col-start-1 row-start-1 block [scrollbar-width:none] self-start overflow-x-auto font-mono text-[0.8203125rem] leading-[1.40625rem] transition-opacity ease-linear ${active ? "delay-50 duration-250" : "pointer-events-none opacity-0 duration-(--speed-quick)"}`}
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
          className="press text-muted hover:text-ink bg-surface absolute top-1.5 right-1.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[color] duration-(--speed-quick)"
          onClick={() => {
            void handleCopy();
          }}
          ref={copyRef}
          type="button"
        >
          <CopyIcon className="size-4" copied={copied} />
        </button>
        <span aria-hidden="true" className="sheen" ref={overlay}>
          <span className="sheen-band" />
          <span className="sheen-edge" />
        </span>
      </div>
    </div>
  );
};
