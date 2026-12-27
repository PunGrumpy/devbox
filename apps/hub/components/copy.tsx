"use client";

import { useEffect, useRef, useState } from "react";

import { CopyIcon } from "@/components/icons";
import { copyText } from "@/lib/clipboard";

const COPIED_MS = 1500;

export const useCopied = (text: string) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    []
  );

  const copy = async () => {
    if (!(await copyText(text))) {
      return false;
    }

    clearTimeout(timer.current);
    setCopied(true);
    timer.current = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);

    return true;
  };

  return { copied, copy };
};

const SHOWN =
  "[grid-area:1/1] transition-[opacity,visibility] duration-(--speed-quick)";

/**
 * A copy button's label, which reads Copied for a moment after a copy. Both words share one grid
 * cell, so the button keeps the width of the wider one and nothing beside it moves. Copied is drawn
 * by CSS, so the text a person finds or copies on the page stays the label.
 */
export const CopyLabel = ({
  children,
  copied,
}: {
  children: string;
  copied: boolean;
}) => (
  <span className="inline-grid justify-items-center">
    <span className={`${SHOWN} ${copied ? "invisible opacity-0" : ""}`}>
      {children}
    </span>
    <span
      aria-hidden="true"
      className={`${SHOWN} before:content-['Copied'] ${copied ? "" : "invisible opacity-0"}`}
    />
  </span>
);

interface CopyProps {
  text: string;
}

const UNDERLINED =
  "decoration-muted underline underline-offset-[0.2em] transition-[text-decoration-color] duration-(--speed-quick) group-hover/copy:decoration-current";

const CHARACTERS_KEPT_WITH_ICON = 4;

/**
 * Text you press to copy, underlined, with a copy icon after it that turns into a check for a
 * moment after a copy. The text itself never changes. The icon shares a line with the text's last
 * characters, so a text that wraps never leaves it on a line by itself.
 */
export const CopyLink = ({ text }: CopyProps) => {
  const { copied, copy } = useCopied(text);
  const cut = Math.max(0, text.length - CHARACTERS_KEPT_WITH_ICON);

  return (
    <button
      aria-label={copied ? "Copied" : `Copy ${text}`}
      className="group/copy text-fg cursor-copy"
      onClick={() => {
        void copy();
      }}
      type="button"
    >
      {cut === 0 ? null : (
        <span className={UNDERLINED}>{text.slice(0, cut)}</span>
      )}
      <span className="whitespace-nowrap">
        <span className={UNDERLINED}>{text.slice(cut)}</span>
        <CopyIcon
          className="text-muted group-hover/copy:text-fg ml-1 inline-block size-3.5 align-[-0.125em] transition-colors duration-(--speed-quick)"
          copied={copied}
        />
      </span>
    </button>
  );
};
