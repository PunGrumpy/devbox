import { Card, EmptyCard, Frame } from "@/components/frame";
import { PERCENT_AXIS, TOP_COUNT, topByCpu } from "@/lib/home";
import type { Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const BAR = {
  high: "bg-destructive",
  ok: "bg-ink",
  warning: "bg-severity-warning",
} satisfies Record<Level, string>;

const QUIET =
  "text-soft hover:text-ink transition-[color] duration-(--speed-quick) ease-out";

/**
 * ServerOS's Top 5 by CPU: the busiest machines as bars on a 0 to 100% axis, each under its
 * figure and over its name, which opens the machine. A bar takes the page's colour for its level.
 */
export const TopByCpu = ({ machines }: { machines: readonly Machine[] }) => {
  const bars = topByCpu(machines);

  return (
    <Frame
      icon="machines"
      meta="now"
      title={`Top ${bars.length === 0 ? TOP_COUNT : bars.length} by CPU`}
    >
      {bars.length === 0 ? (
        <EmptyCard>No machine that is online reports its CPU.</EmptyCard>
      ) : (
        <Card className="flex-1 justify-end">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
            <ol
              aria-hidden="true"
              className="text-muted -my-[0.6em] flex h-[calc(13rem+1.2em)] flex-col justify-between text-right text-xs tabular-nums"
            >
              {PERCENT_AXIS.map((mark) => (
                <li key={mark}>{mark === 0 ? "0" : `${mark}%`}</li>
              ))}
            </ol>
            <ol className="border-rule-half grid h-52 auto-cols-fr grid-flow-col border-b">
              {bars.map(({ height, level, name, text }) => (
                <li
                  className="flex h-full min-w-0 items-end justify-center px-1.5"
                  key={name}
                >
                  <span
                    className="relative flex w-full max-w-15 justify-center"
                    style={{ height: `${height}%` }}
                  >
                    <span className="text-soft absolute bottom-full mb-1 text-xs tabular-nums">
                      <span className="sr-only">{`${name}: `}</span>
                      {text}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`w-full rounded-t-xs ${BAR[level]}`}
                    />
                  </span>
                </li>
              ))}
            </ol>
            <ol className="col-start-2 grid auto-cols-fr grid-flow-col pt-2 text-xs">
              {bars.map(({ name }) => (
                <li className="min-w-0 truncate text-center" key={name}>
                  <a
                    className={QUIET}
                    href={hrefOf({ name, kind: "machine", tab: "overview" })}
                  >
                    {name}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      )}
    </Frame>
  );
};
