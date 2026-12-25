"use client";

import { useEffect, useRef, useState } from "react";

import { CopyIcon } from "@/components/icons";

const COPIED_MS = 1600;

const SAID = {
  copied: "Copied the install command",
  failed: "Could not copy. Select the command and copy it.",
  nothing: "",
} as const;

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
 * so a screen reader hears it. A sighted person sees the icon turn into a check, or reads that the
 * copy failed until the next press.
 */
export const CopyCommand = ({ className = "", command }: CopyCommandProps) => {
  const [said, setSaid] = useState<keyof typeof SAID>("nothing");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    []
  );

  const copy = async () => {
    if (said === "failed") {
      setSaid("nothing");
    }

    const done = await copyText(command);

    clearTimeout(timer.current);
    setSaid(done ? "copied" : "failed");

    if (done) {
      timer.current = setTimeout(() => {
        setSaid("nothing");
      }, COPIED_MS);
    }
  };

  return (
    <div
      className={`bg-surface rounded-panel border-line flex flex-wrap items-center gap-3 border py-2 pr-2 pl-6 ${className}`}
    >
      <pre className="text-fg min-w-0 flex-1 py-2 font-mono text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
        <code>
          <span className="text-muted select-none">$ </span>
          {command}
        </code>
      </pre>
      <button
        aria-label="Copy the install command"
        className="text-muted hover:text-fg hover:bg-line grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-200"
        onClick={() => {
          void copy();
        }}
        type="button"
      >
        <CopyIcon className="size-4" copied={said === "copied"} />
      </button>
      <output
        aria-live="polite"
        className={
          said === "failed" ? "text-fg basis-full pr-4 pb-2 text-sm" : "sr-only"
        }
      >
        {SAID[said]}
      </output>
    </div>
  );
};
