"use client";

import { useEffect, useRef, useState } from "react";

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
    await copyText(text);
    clearTimeout(timer.current);
    setCopied(true);
    timer.current = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
  };

  return { copied, copy };
};

const SHOWN =
  "[grid-area:1/1] transition-[opacity,visibility] duration-(--speed-quick)";

/**
 * A copy button's label, which reads Copied for a moment after a copy. Both words share one grid
 * cell, so the button keeps the width of the wider one and nothing beside it moves. Copied is drawn
 * by CSS, so the text a person finds or copies on the page stays the label. An underline on the
 * button does not reach into a grid by itself, so the grid takes the button's.
 */
export const CopyLabel = ({
  children,
  copied,
}: {
  children: string;
  copied: boolean;
}) => (
  <span className="inline-grid justify-items-center [text-decoration:inherit]">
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

export const CopyLink = ({ text }: CopyProps) => {
  const { copied, copy } = useCopied(text);

  return (
    <button
      aria-label={copied ? "Copied" : `Copy ${text}`}
      className="text-ink decoration-muted cursor-copy underline underline-offset-[0.2em] transition-[text-decoration-color] duration-(--speed-quick) hover:decoration-current"
      onClick={() => {
        void copy();
      }}
      type="button"
    >
      <CopyLabel copied={copied}>{text}</CopyLabel>
    </button>
  );
};
