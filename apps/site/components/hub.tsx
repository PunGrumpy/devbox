import type { PropsWithChildren } from "react";

import { CheckIcon } from "@/components/icons";
import { during } from "@/lib/story";
import type { Beat } from "@/lib/story";

type Styled = PropsWithChildren<{ className?: string }>;

/**
 * A piece of the hub's page, drawn in a card and cropped by its edge. It carries `data-mock`, so the
 * colours that say a state resolve inside it and nowhere else. The card says in words what it shows.
 */
export const Panel = ({ children, className = "" }: Styled) => (
  <div
    aria-hidden="true"
    className={`bg-surface border-line rounded-panel overflow-hidden border text-sm ${className}`}
    data-mock
  >
    {children}
  </div>
);

interface BandProps extends PropsWithChildren {
  count: number;
}

/** The head of a group in one of the hub's lists: its title and how many rows it holds. */
export const Band = ({ children, count }: BandProps) => (
  <p className="bg-fg/4 rounded-chip mb-1 flex h-9 items-center gap-2 px-3 font-medium">
    {children}
    <span className="text-muted font-normal tabular-nums">{count}</span>
  </p>
);

const PILLS = {
  primary: "bg-fg text-page data-pressed:bg-fg/80",
  quiet: "text-fg ring-line ring-1 ring-inset data-pressed:bg-fg/8",
} as const;

interface PressProps extends Styled {
  look?: keyof typeof PILLS;
  target?: string;
}

/** A button as the hub draws one. It is a picture of it, so nothing here can be pressed. */
export const Press = ({
  children,
  className = "",
  look = "quiet",
  target,
}: PressProps) => (
  <span
    className={`inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium whitespace-nowrap ${PILLS[look]} ${className}`}
    data-target={target}
  >
    {children}
  </span>
);

export const Chip = ({ children, className = "" }: Styled) => (
  <span
    className={`bg-fg/5 text-muted inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs whitespace-nowrap ${className}`}
  >
    {children}
  </span>
);

const DOTS = { bad: "bg-(--state-bad)", warn: "bg-(--state-warn)" } as const;

export type Severity = keyof typeof DOTS;

export const Dot = ({ severity }: { severity: Severity }) => (
  <span
    className={`inline-block size-2 shrink-0 rounded-full ${DOTS[severity]}`}
  />
);

export const Working = () => (
  <span className="inline-flex shrink-0 gap-px">
    {["", "[animation-delay:150ms]", "[animation-delay:300ms]"].map((late) => (
      <span
        className={`bg-muted size-1 animate-[working_1200ms_ease-in-out_infinite] rounded-full ${late}`}
        key={late}
      />
    ))}
  </span>
);

export const Monogram = ({ name }: { name: string }) => (
  <span className="border-line text-muted rounded-chip grid size-6 shrink-0 place-items-center border text-xs uppercase">
    {name.slice(0, 1)}
  </span>
);

/** Words that change in one place: each shows for its own beats, and the widest keeps the room. */
export const Turns = ({
  className = "",
  turns,
}: {
  className?: string;
  turns: readonly (readonly [words: string, from: Beat, to: Beat])[];
}) => (
  <span className={`inline-grid *:col-start-1 *:row-start-1 ${className}`}>
    {turns.map(([words, from, to]) => (
      <span key={words} {...during(from, to)}>
        {words}
      </span>
    ))}
  </span>
);

/** The tick beside a step or an option that is done or chosen. */
export const Tick = () => <CheckIcon className="size-3.5 shrink-0" />;
