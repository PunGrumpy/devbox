"use client";

import {
  DOT_COLUMN,
  SET_CARD,
  SET_FOOT,
  SET_PICTURE,
  SETS,
} from "@/components/dotfiles-frame";
import { Ground, SmallShell } from "@/components/dotfiles-shell";
import { FirstUse, NoStoreKey, Starts } from "@/components/dotfiles-start";
import { EmptyCard, WHOLE_LINK } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { RoleNote } from "@/components/role";
import { Skeleton } from "@/components/skeleton-parts";
import { When } from "@/components/when";
import { DEVBOX_ID } from "@/lib/dotfiles";
import type { SetRow, Shelf, Whole } from "@/lib/dotfiles";
import { applied, isEdited, NOTHING } from "@/lib/dotfiles-draft";
import { NEW_SET } from "@/lib/dotfiles-kept";
import type { Draft } from "@/lib/dotfiles-kept";
import { standingsOf } from "@/lib/dotfiles-standing";
import type { Standing } from "@/lib/dotfiles-standing";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { hostOf, useDraft, useVersion } from "@/lib/use-dotfiles";

import { visible } from "../../../packages/machine/src/dotfiles";

const CHIPS = 2;

const besides = ({ behind, changed, more }: Standing) => {
  if (behind === null) {
    return "older";
  }

  if (behind > 0) {
    return `${behind} behind`;
  }

  return changed.length + more > 0 ? "changed there" : null;
};

const Chip = ({ standing }: { standing: Standing }) => {
  const says = besides(standing);

  return (
    <span className="border-line rounded-chip flex h-6 min-w-0 items-center gap-1 border px-2">
      {says === null ? null : <SeverityMark severity="warning" />}
      <span className="min-w-0 truncate">{standing.name}</span>
      {says === null ? null : (
        <span className="text-muted shrink-0">{says}</span>
      )}
    </span>
  );
};

const Machines = ({ standings }: { standings: readonly Standing[] }) =>
  standings.length === 0 ? (
    <span className="text-muted text-xs">Not in use</span>
  ) : (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
      {standings.slice(0, CHIPS).map((standing) => (
        <Chip key={standing.name} standing={standing} />
      ))}
      {standings.length > CHIPS ? (
        <span className="text-muted">{`${standings.length - CHIPS} more`}</span>
      ) : null}
    </div>
  );

interface PictureProps {
  hasKey: boolean;
  devbox: Whole | null;
  host: string;
  row: SetRow;
}

const Picture = ({ hasKey, devbox, host, row }: PictureProps) => {
  const read = useVersion(row.id, row.versions[0].n);

  if (read?.kind === "failed") {
    return (
      <Ground
        className={`${SET_PICTURE} flex items-center justify-center p-6 text-center`}
        id={row.id}
      >
        <p className="text-fg text-sm">
          {hasKey ? read.why : "The hub cannot open it without its key."}
        </p>
      </Ground>
    );
  }

  return read?.kind === "there" && devbox !== null ? (
    <Ground
      className={`${SET_PICTURE} px-4 pt-4 @lg:px-6 @lg:pt-6`}
      id={row.id}
    >
      <SmallShell devbox={devbox.files} files={read.whole.files} host={host} />
    </Ground>
  ) : (
    <Skeleton className={`w-full rounded-none ${SET_PICTURE}`} />
  );
};

interface SetCardProps {
  devbox: Whole | null;
  isOwner: boolean;
  machines: readonly Machine[];
  now: number;
  row: SetRow;
  shelf: Shelf;
}

const SetCard = ({
  devbox,
  isOwner,
  machines,
  now,
  row,
  shelf,
}: SetCardProps) => {
  const draft = useDraft(row.id);
  const [newest] = row.versions;

  return (
    <li
      className={`${SET_CARD} transition-[border-color] duration-(--speed-quick) hover:[--edge-line:var(--muted)]`}
    >
      {isOwner ? (
        <Picture
          hasKey={shelf.canSave}
          devbox={devbox}
          host={hostOf(row, shelf, machines)}
          row={row}
        />
      ) : null}
      <div className={`${SET_FOOT} ${isOwner ? "" : "border-t-0"}`}>
        <div className="min-w-0 flex-[1_1_12rem] text-sm">
          <h2 className="font-heading wrap-anywhere">
            <PageLink
              className={WHOLE_LINK}
              href={hrefOf({ kind: "dotfiles", set: row.id })}
            >
              {row.name}
            </PageLink>
          </h2>
          <p className="text-muted text-xs">
            {newest.at === null ? (
              "Comes with devbox"
            ) : (
              <>
                {`Version ${newest.n}, `}
                <When at={newest.at} now={now} />
              </>
            )}
            {draft !== null && isEdited(draft.edits)
              ? ", with changes you did not save"
              : null}
          </p>
        </div>
        <Machines standings={standingsOf(row, shelf, machines)} />
      </div>
    </li>
  );
};

const NewCard = ({
  devbox,
  draft,
  host,
}: {
  devbox: Whole | null;
  draft: Draft;
  host: string;
}) => {
  const { files, name } = applied(NOTHING, draft.edits);

  return (
    <li
      className={`${SET_CARD} transition-[border-color] duration-(--speed-quick) hover:[--edge-line:var(--muted)]`}
    >
      {devbox === null ? (
        <Skeleton className={`w-full rounded-none ${SET_PICTURE}`} />
      ) : (
        <Ground
          className={`${SET_PICTURE} px-4 pt-4 @lg:px-6 @lg:pt-6`}
          id={NEW_SET}
        >
          <SmallShell devbox={devbox.files} files={files} host={host} />
        </Ground>
      )}
      <div className={SET_FOOT}>
        <div className="min-w-0 flex-1 text-sm">
          <h2 className="font-heading wrap-anywhere">
            <PageLink
              className={WHOLE_LINK}
              href={hrefOf({ kind: "dotfiles", set: NEW_SET })}
            >
              {name === "" ? "New dotfiles" : visible(name)}
            </PageLink>
          </h2>
          <p className="text-muted text-xs">Not saved yet</p>
        </div>
      </div>
    </li>
  );
};

const goneOf = ({ machines, sets }: Shelf) => {
  const known = new Set(sets.map(({ id }) => id));

  return machines.flatMap(({ name, set }) => (known.has(set) ? [] : [name]));
};

const Gone = ({ names }: { names: readonly string[] }) => (
  <EmptyCard>
    <span className="max-w-(--measure)">
      {names.length === 1
        ? `${names[0]} has dotfiles this hub no longer keeps. They stay there until it uses others.`
        : `${names.join(", ")} have dotfiles this hub no longer keeps. They stay there until those machines use others.`}
    </span>
  </EmptyCard>
);

const ownFirst = (sets: readonly SetRow[]) => [
  ...sets.filter(({ id }) => id !== DEVBOX_ID),
  ...sets.filter(({ id }) => id === DEVBOX_ID),
];

interface DotfilesListProps {
  devbox: Whole | null;
  isOwner: boolean;
  machines: readonly Machine[];
  now: number;
  shelf: Shelf;
}

/** Every set this hub keeps, and the ways to start one. */
export const DotfilesList = ({
  devbox,
  isOwner,
  machines,
  now,
  shelf,
}: DotfilesListProps) => {
  const draft = useDraft(NEW_SET);
  const isFirst = shelf.sets.length === 1 && draft === null;
  const gone = goneOf(shelf);
  const host = machines[0]?.name ?? "box-1";

  return (
    <div className={DOT_COLUMN}>
      <h1 className="font-heading text-lg">Dotfiles</h1>
      {isOwner && !shelf.canSave ? <NoStoreKey /> : null}
      {isOwner ? null : (
        <RoleNote ask="read-dotfiles" what="Reading and changing dotfiles">
          You see which there are, and which machines have them.
        </RoleNote>
      )}
      {isOwner && isFirst && shelf.canSave ? (
        <FirstUse devbox={devbox} host={host} shelf={shelf} />
      ) : (
        <ul className={SETS}>
          {isOwner && draft !== null ? (
            <NewCard devbox={devbox} draft={draft} host={host} />
          ) : null}
          {ownFirst(shelf.sets).map((row) => (
            <SetCard
              devbox={devbox}
              isOwner={isOwner}
              key={row.id}
              machines={machines}
              now={now}
              row={row}
              shelf={shelf}
            />
          ))}
        </ul>
      )}
      {gone.length === 0 ? null : <Gone names={gone} />}
      {isOwner && shelf.canSave ? (
        <Starts devbox={devbox} isFirst={isFirst} shelf={shelf} />
      ) : null}
    </div>
  );
};
