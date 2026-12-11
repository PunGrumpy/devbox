import { PANEL, Unknown } from "@/components/frame";
import { Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import type { Stat } from "@/lib/uptime";

const CELL =
  "border-rule-half flex min-w-0 flex-col px-4 pt-4 pb-4 even:border-l nth-[n+3]:border-t side:nth-[n+3]:border-t-0 side:not-first:border-l";

const LINK =
  "hover:text-soft transition-[color] duration-(--speed-quick) ease-out";

const NO_ICONS = {};

interface StatCellsProps {
  /** The 14 px glyph before each label, by the stat's key. A stat with none has no glyph. */
  icons?: Readonly<Partial<Record<string, SolidName>>>;
  stats: readonly Stat[];
}

/**
 * Headline numbers as ServerOS's Overview cells, four across from the `side` breakpoint and two by
 * two below it: a label that links to where the number comes from, with its glyph, then a 24 px
 * value with muted words after it, then a 12 px line under it. It draws no card, so it goes in a
 * flush `Card` or `Panel`.
 */
export const StatCells = ({ icons = NO_ICONS, stats }: StatCellsProps) => (
  <dl className="side:grid-cols-4 grid grid-cols-2">
    {stats.map(({ href, key, label: name, note, of, value }) => {
      const icon = icons[key];

      return (
        <div className={CELL} key={key}>
          <dt className="text-ink flex min-w-0 items-center gap-2 text-[0.8125rem]">
            {icon === undefined ? null : (
              <Solid className="text-soft size-3.5 shrink-0" name={icon} />
            )}
            {href === null ? (
              name
            ) : (
              <PageLink className={LINK} href={href}>
                {name}
              </PageLink>
            )}
          </dt>
          <dd className="mt-2.5 flex min-w-0 items-baseline gap-1.5">
            <span className="text-2xl leading-[1.15] tracking-[-0.02em] tabular-nums">
              {value ?? <Unknown />}
            </span>
            {of === null ? null : (
              <span className="text-soft text-nav tabular-nums">{of}</span>
            )}
          </dd>
          {note === "" ? null : (
            <dd className="text-soft mt-auto truncate pt-5 text-xs">{note}</dd>
          )}
        </div>
      );
    })}
  </dl>
);

/** `StatCells` in a card of their own, named `label` for assistive tech. */
export const Stats = ({
  label,
  stats,
}: {
  /** What the card is called for assistive tech. */
  label: string;
  stats: readonly Stat[];
}) => (
  <section aria-label={label} className={`${PANEL} overflow-hidden`}>
    <StatCells stats={stats} />
  </section>
);
