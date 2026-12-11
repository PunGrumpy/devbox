"use client";

import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { useEffect, useId, useRef, useState } from "react";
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

interface Pill {
  instant: boolean;
  left: number;
  width: number;
}

export interface CommandTab {
  label: string;
  lead?: string;
  text: string;
}

export const CommandTabs = ({ items }: { items: readonly CommandTab[] }) => {
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [selected, setSelected] = useState(0);
  const [pill, setPill] = useState<Pill | null>(null);
  const byKey = useRef(false);

  useEffect(() => {
    let settled = byKey.current;

    const observer = new ResizeObserver(() => {
      const tab = tabs.current[selected];

      if (tab) {
        setPill({
          instant: settled,
          left: tab.offsetLeft,
          width: tab.offsetWidth,
        });
        settled = true;
      }
    });

    for (const tab of tabs.current) {
      if (tab) {
        observer.observe(tab);
      }
    }

    return () => {
      observer.disconnect();
    };
  }, [selected]);

  const lead = items[selected]?.lead;

  return (
    <div className="mt-4">
      {lead === undefined ? null : (
        <p aria-live="polite" className="text-soft mb-4">
          {lead}
        </p>
      )}
      <Tabs
        onValueChange={(next, { reason }) => {
          const index = items.findIndex(({ label }) => label === next);

          if (index !== -1) {
            byKey.current = reason === "list-navigation";
            setSelected(index);
          }
        }}
        value={items[selected]?.label ?? null}
      >
        <TabsList className="text-nav relative -mx-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-1">
          {pill ? (
            <span
              aria-hidden="true"
              className={`bg-wash absolute inset-y-0 left-0 rounded-full ${pill.instant ? "" : "ease-spring transition-transform duration-250 motion-reduce:transition-none"}`}
              style={{
                transform: `translateX(${pill.left}px)`,
                width: pill.width,
              }}
            />
          ) : null}
          {items.map(({ label }, index) => {
            const active = index === selected;

            return (
              <TabsTab
                aria-controls={`${id}-panel`}
                className={`hover:text-ink relative shrink-0 cursor-pointer rounded-full px-3 py-1.5 whitespace-nowrap transition-[color,background-color] duration-(--speed-quick) ${active ? "text-ink" : "text-soft"} ${active && !pill ? "bg-wash" : ""}`}
                id={`${id}-tab-${index}`}
                key={label}
                ref={(tab: HTMLButtonElement | null) => {
                  tabs.current[index] = tab;
                }}
                value={label}
              >
                {label}
              </TabsTab>
            );
          })}
        </TabsList>
      </Tabs>
      <div
        aria-labelledby={`${id}-tab-${selected}`}
        className="-mt-2"
        id={`${id}-panel`}
        role="tabpanel"
      >
        <Command selected={selected} texts={items.map(({ text }) => text)} />
      </div>
    </div>
  );
};
