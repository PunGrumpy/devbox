"use client";

import { useEffect, useRef, useState } from "react";

import { CopyIcon } from "@/components/icons";

const COPIED_MS = 1600;

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
};

interface CopyCommandProps {
  className?: string;
  command: string;
}

/**
 * A command in a block with a button that copies it. What the copy did is said in a live region,
 * so a screen reader hears it and a sighted person sees the icon turn into a check.
 */
export const CopyCommand = ({ className = "", command }: CopyCommandProps) => {
  const [said, setSaid] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    []
  );

  const copy = async () => {
    const done = await copyText(command);
    clearTimeout(timer.current);
    setSaid(
      done
        ? "Copied the install command"
        : "Could not copy. Select the command and copy it."
    );
    timer.current = setTimeout(() => {
      setSaid("");
    }, COPIED_MS);
  };

  const copied = said.startsWith("Copied");

  return (
    <div
      className={`bg-card rounded-panel border-edge flex items-center gap-3 border py-2 pr-2 pl-5 ${className}`}
    >
      <pre className="text-fg min-w-0 flex-1 py-2 font-mono text-[13px] leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap md:text-[14px]">
        <code>
          <span className="text-fg-2 select-none">$ </span>
          {command}
        </code>
      </pre>
      <button
        aria-label="Copy the install command"
        className="text-fg-2 hover:text-fg hover:bg-edge-strong grid size-10 shrink-0 place-items-center rounded-full transition-colors duration-200"
        onClick={() => {
          void copy();
        }}
        type="button"
      >
        <CopyIcon className="size-4" copied={copied} />
      </button>
      <output aria-live="polite" className="sr-only">
        {said}
      </output>
    </div>
  );
};
