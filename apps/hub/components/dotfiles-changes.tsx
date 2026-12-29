"use client";

import { useMemo } from "react";

import { Changes } from "@/components/dotfiles-diff";
import { BESIDE } from "@/components/dotfiles-frame";
import { PageHead, VersionSaid } from "@/components/dotfiles-head";
import { DotColumn } from "@/components/dotfiles-tab";
import { GoBack, SetVersions } from "@/components/dotfiles-versions";
import { ACTION, PANEL } from "@/components/frame";
import { Retry } from "@/components/list";
import { NoSuch } from "@/components/no-such";
import { PageLink } from "@/components/page-link";
import { Skeleton } from "@/components/skeleton-parts";
import type { SetRow, Shelf } from "@/lib/dotfiles";
import { contentOf, NOTHING } from "@/lib/dotfiles-draft";
import { versions } from "@/lib/dotfiles-store";
import { hrefOf } from "@/lib/route";
import { useVersion } from "@/lib/use-dotfiles";

interface ChangesPageProps {
  now: number;
  onSaved: (id: string, n: number) => void;
  row: SetRow;
  shelf: Shelf;
  /** The version to compare with, or the one before where it is left out. */
  since: number | undefined;
  /** The version the page is about, or the newest where it is left out. */
  version: number | undefined;
}

interface BetweenProps {
  id: string;
  n: number;
  was: number | null;
}

const Between = ({ id, n, was }: BetweenProps) => {
  const read = useVersion(id, n);
  const older = useVersion(id, was);

  const now = useMemo(
    () => (read?.kind === "there" ? contentOf(read.whole) : null),
    [read]
  );

  const before = useMemo(() => {
    if (was === null) {
      return NOTHING;
    }

    return older?.kind === "there" ? contentOf(older.whole) : null;
  }, [older, was]);

  const failed = [
    { n, read },
    { n: was ?? n, read: older },
  ].find((each) => each.read?.kind === "failed");

  if (failed?.read?.kind === "failed") {
    return (
      <Retry
        onRetry={() => {
          versions.again(id, failed.n);
        }}
      >
        {failed.read.why}
      </Retry>
    );
  }

  return now === null || before === null ? (
    <div data-coming="">
      <Skeleton className={`${PANEL} h-48 w-full`} />
    </div>
  ) : (
    <Changes now={now} was={before} />
  );
};

/** What an address of a version that the hub does not keep shows. */
export const NoSuchVersion = ({
  row: { id, name },
  version,
}: Pick<ChangesPageProps, "row" | "version">) => (
  <DotColumn>
    <NoSuch
      list={{
        href: hrefOf({ kind: "dotfiles", set: id }),
        label: "See the ones it has",
      }}
      title="No such version"
    >
      {`This hub has no version ${version} of ${name}. It keeps the newest 50.`}
    </NoSuch>
  </DotColumn>
);

/** What one version of a set changed, line by line, with the way back to it. */
export const ChangesPage = ({
  now,
  onSaved,
  row,
  shelf,
  since,
  version,
}: ChangesPageProps) => {
  const { id, name, versions: all } = row;
  const at = all.findIndex(({ n }) => n === (version ?? all[0].n));
  const shown = all[at];
  const before = all[at + 1];

  if (shown === undefined) {
    return <NoSuchVersion row={row} version={version} />;
  }

  const isKept = all.some(({ n }) => n === since);
  const was = isKept && since !== undefined ? since : (before?.n ?? null);
  const isAll = was === null && shown.n > 1;

  return (
    <DotColumn>
      <PageHead
        meta={<VersionSaid now={now} version={shown} />}
        title={`${name}, version ${shown.n}`}
      >
        <PageLink
          className={ACTION}
          href={hrefOf({
            kind: "dotfiles",
            part: "use",
            set: id,
            version: shown.n,
          })}
        >
          Use on a machine
        </PageLink>
        {at === 0 ? null : (
          <GoBack
            key={shown.n}
            onSaved={onSaved}
            row={row}
            shelf={shelf}
            to={shown}
          />
        )}
      </PageHead>
      <div className={BESIDE}>
        <section
          aria-label={
            was === null
              ? `What version ${shown.n} holds`
              : `What changed since version ${was}`
          }
          className="flex min-w-0 flex-col gap-3"
        >
          <p className="text-muted text-sm">
            {was === null
              ? "All it holds"
              : `What changed since version ${was}`}
            {isAll ? ", since this hub no longer has the one before it" : null}
          </p>
          <Between id={id} key={`${shown.n} ${was}`} n={shown.n} was={was} />
        </section>
        <div className="min-w-0">
          <SetVersions current={shown.n} isOwner now={now} row={row} />
        </div>
      </div>
    </DotColumn>
  );
};
