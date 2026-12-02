import type { PropsWithChildren, ReactNode } from "react";

import type { MachineState } from "@/lib/machines";

export const PILL =
  "edge text-ink inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap [&_svg]:size-3.5";

export const PANEL = "edge squircle rounded-panel min-w-0";

/** A quiet button or link that does one thing to a machine. */
export const ACTION =
  "edge text-nav text-soft hover:text-ink press shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 whitespace-nowrap [--fill:var(--paper)] disabled:cursor-default disabled:opacity-50";

export const PRIMARY =
  "press bg-ink text-nav text-paper shrink-0 cursor-pointer rounded-full px-4 py-1.5 hover:opacity-80 disabled:cursor-default disabled:opacity-40";

const DOT_CLASS = {
  offline: "bg-rule",
  online: "bg-soft",
  t3: "bg-accent",
} satisfies Record<MachineState, string>;

export const Dot = ({ state }: { state: MachineState }) => (
  <span
    aria-hidden="true"
    className={`inline-block size-[7px] shrink-0 rounded-full ${DOT_CLASS[state]}`}
  />
);

export const Badge = ({ children }: PropsWithChildren) => (
  <span className="bg-wash text-soft inline-block shrink-0 rounded-full px-2 text-xs/[1.45]">
    {children}
  </span>
);

interface PageHeadProps extends PropsWithChildren {
  title: ReactNode;
}

export const PageHead = ({ children, title }: PageHeadProps) => (
  <div className="mb-2 flex items-center gap-2">
    <h1 className="text-title mr-auto min-w-0">{title}</h1>
    {children}
  </div>
);

export interface TileProps {
  label: string;
  of?: ReactNode;
  state?: MachineState;
  value: ReactNode;
}

export const Tiles = ({ tiles }: { tiles: readonly TileProps[] }) => (
  <dl className={`${PANEL} side:grid-cols-4 grid grid-cols-2 overflow-hidden`}>
    {tiles.map(({ label, of, state, value }, index) => (
      <div
        className={`border-rule-half flex flex-col gap-1.5 px-4 pt-3.5 pb-4 ${index % 2 === 1 ? "border-l" : ""} ${index >= 2 ? "max-side:border-t side:border-l" : ""}`}
        key={label}
      >
        <dt className="text-label flex items-center gap-1.5 text-[0.8125rem]">
          {state === undefined ? null : <Dot state={state} />}
          {label}
        </dt>
        <dd className="text-[1.75rem] leading-[1.1] tracking-[-0.02em] tabular-nums">
          {value}
          {of === undefined ? null : (
            <small className="text-soft ml-1 text-sm tracking-normal">
              {of}
            </small>
          )}
        </dd>
      </div>
    ))}
  </dl>
);

interface PanelProps extends PropsWithChildren {
  aside?: ReactNode;
  title: ReactNode;
}

export const Panel = ({ aside, children, title }: PanelProps) => (
  <section className={`${PANEL} px-4 pt-3.5 pb-3`}>
    <header className="text-label mb-2 flex items-center gap-3 text-[0.8125rem]">
      <h2>{title}</h2>
      {aside}
    </header>
    {children}
  </section>
);
