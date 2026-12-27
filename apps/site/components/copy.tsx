import { CheckIcon, CopyIcon } from "@/components/icons";

/**
 * A command in a block with a button that copies it. `lib/behave.ts` copies, and says what the copy
 * did in the live region, so a screen reader hears it. A sighted person sees the icon turn into a
 * check, or reads that the copy failed until the next press. The button keeps its room but does not
 * show until the script is there to answer it.
 */
export const CopyCommand = ({ command }: { command: string }) => (
  <div
    className="group/copy bg-page rounded-panel border-line flex flex-wrap items-center gap-3 border py-2 pr-2 pl-4"
    data-copy
  >
    <pre className="text-fg min-w-0 flex-1 py-2 font-mono text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
      <code>
        <span className="text-muted select-none">$ </span>
        <span data-command>{command}</span>
      </code>
    </pre>
    <button
      aria-label="Copy the install command"
      className="text-muted hover:text-fg hover:bg-line grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-200 group-not-data-ready/copy:invisible"
      type="button"
    >
      <CopyIcon className="size-4 group-data-[said=copied]/copy:hidden" />
      <CheckIcon className="hidden size-4 group-data-[said=copied]/copy:block" />
    </button>
    <output
      aria-live="polite"
      className="text-fg basis-full pr-4 pb-2 text-sm group-not-data-[said=failed]/copy:sr-only"
    />
  </div>
);
