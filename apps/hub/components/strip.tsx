import { BAR_COUNT } from "@/lib/machines";
import type { BarState } from "@/lib/machines";

const BAR_IDS = Array.from({ length: BAR_COUNT }, (_, bar) => `bar-${bar}`);

const BAR_CLASS = {
  offline: "bg-rule",
  online: "bg-soft",
  t3: "bg-accent",
  unknown: "shadow-[inset_0_-1px_0_var(--rule)]",
} satisfies Record<BarState, string>;

interface StripProps {
  bars: readonly BarState[];
  /** The bar a popover reads out, marked with a ring, or null. */
  shown?: number | null;
}

const ringed = (bar: number, shown: number | null) =>
  bar === shown ? "outline outline-offset-1 outline-ink" : "";

export const Strip = ({ bars, shown = null }: StripProps) => (
  <div aria-hidden="true">
    <div className="grid h-2 grid-cols-[repeat(48,minmax(0,1fr))] gap-0.5">
      {BAR_IDS.map((id, bar) => (
        <span
          className={`rounded-[1px] ${BAR_CLASS[bars[bar] ?? "unknown"]} ${ringed(bar, shown)}`}
          key={id}
        />
      ))}
    </div>
    <div className="text-muted mt-1.5 flex justify-between text-xs">
      <span>24h ago</span>
      <span>now</span>
    </div>
  </div>
);

export const MiniStrip = ({ bars, shown = null }: StripProps) => (
  <span aria-hidden="true" className="inline-flex gap-px align-middle">
    {bars.map((state, bar) => (
      <span
        className={`h-3.5 w-0.5 rounded-[1px] ${BAR_CLASS[state]} ${ringed(bar, shown)}`}
        key={BAR_IDS[bar]}
      />
    ))}
  </span>
);

export const TallStrip = ({ bars, shown = null }: StripProps) => (
  <div
    aria-hidden="true"
    className="grid h-full grid-cols-[repeat(48,minmax(0,1fr))] gap-0.5"
  >
    {bars.map((state, bar) => (
      <span
        className={`rounded-[1px] ${BAR_CLASS[state]} ${ringed(bar, shown)}`}
        key={BAR_IDS[bar]}
      />
    ))}
  </div>
);
