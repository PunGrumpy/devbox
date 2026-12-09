import { PANEL, Unknown } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import type { Stat } from "@/lib/uptime";

const CELL =
  "border-rule-half min-w-0 px-4 pt-3.5 pb-3 even:border-l nth-[n+3]:border-t side:nth-[n+3]:border-t-0 side:not-first:border-l";

const LINK =
  "hover:text-ink transition-[color] duration-(--speed-quick) ease-out";

/**
 * Headline numbers in one card, four across from the `side` breakpoint and two by two below it,
 * each a label, a large value with muted words after it, and a line under it.
 */
export const Stats = ({
  label,
  stats,
}: {
  /** What the card is called for assistive tech. */
  label: string;
  stats: readonly Stat[];
}) => (
  <section aria-label={label} className={`${PANEL} overflow-hidden`}>
    <dl className="side:grid-cols-4 grid grid-cols-2">
      {stats.map(({ href, key, label: name, note, of, value }) => (
        <div className={CELL} key={key}>
          <dt className="text-label text-[0.8125rem]">
            {href === null ? (
              name
            ) : (
              <PageLink className={LINK} href={href}>
                {name}
              </PageLink>
            )}
          </dt>
          <dd className="mt-1.5 flex min-w-0 items-baseline gap-1.5">
            <span className="text-2xl leading-[1.15] tracking-[-0.02em] tabular-nums">
              {value ?? <Unknown />}
            </span>
            {of === null ? null : (
              <span className="text-soft text-nav tabular-nums">{of}</span>
            )}
          </dd>
          {note === "" ? null : (
            <dd className="text-muted text-nav mt-1 truncate">{note}</dd>
          )}
        </div>
      ))}
    </dl>
  </section>
);
