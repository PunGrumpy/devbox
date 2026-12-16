import { PLAIN_LINK, Unknown } from "@/components/frame";
import { Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import type { Stat } from "@/lib/uptime";

const CELL =
  "border-rule-half flex min-w-0 flex-col px-4 pt-4 pb-4 even:border-l nth-[n+3]:border-t @2xl:nth-[n+3]:border-t-0 @2xl:not-first:border-l";

const NO_ICONS = {};

interface StatCellsProps {
  /** The 14 px glyph before each label, by the stat's key. A stat with none has no glyph. */
  icons?: Readonly<Partial<Record<string, SolidName>>>;
  stats: readonly Stat[];
}

/**
 * Headline numbers as ServerOS's Overview cells, four across a wide frame and two by two in a
 * narrower one: a label that links to where the number comes from, with its glyph, then a 24 px
 * value with muted words after it, then a 12 px line under it. It draws no card, so it goes in a
 * flush `Card` or `Panel`.
 */
export const StatCells = ({ icons = NO_ICONS, stats }: StatCellsProps) => (
  <dl className="grid grid-cols-2 @2xl:grid-cols-4">
    {stats.map(({ href, key, label: name, note, of, value }) => {
      const icon = icons[key];

      return (
        <div className={CELL} key={key}>
          <dt className="text-ink flex min-w-0 items-start gap-2 text-[0.8125rem]">
            {icon === undefined ? null : (
              <Solid
                className="text-soft mt-[3px] size-3.5 shrink-0"
                name={icon}
              />
            )}
            {href === null ? (
              name
            ) : (
              <PageLink className={PLAIN_LINK} href={href}>
                {name}
              </PageLink>
            )}
          </dt>
          <dd className="mt-auto flex min-w-0 items-baseline gap-1.5 pt-2.5">
            <span className="text-2xl leading-[1.15] tracking-[-0.02em] tabular-nums">
              {value ?? <Unknown />}
            </span>
            {of === null ? null : (
              <span className="text-soft text-nav tabular-nums">{of}</span>
            )}
          </dd>
          {note === "" ? null : (
            <dd className="text-soft truncate pt-5 text-xs">{note}</dd>
          )}
        </div>
      );
    })}
  </dl>
);
