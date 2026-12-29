"use client";

import "./dotfiles.css";
import { useState } from "react";

import { ChangesPage, NoSuchVersion } from "@/components/dotfiles-changes";
import {
  BESIDE,
  DotfilesSkeleton,
  NoSuchSet,
} from "@/components/dotfiles-frame";
import {
  PageHead,
  SetHead,
  VersionOf,
  VersionSaid,
} from "@/components/dotfiles-head";
import { SetPage } from "@/components/dotfiles-set";
import { NoStoreKey } from "@/components/dotfiles-start";
import { DotColumn } from "@/components/dotfiles-tab";
import { UsePage } from "@/components/dotfiles-use";
import { SetMachines, SetVersions } from "@/components/dotfiles-versions";
import { EmptyCard } from "@/components/frame";
import { Retry } from "@/components/list";
import { RoleNote } from "@/components/role";
import { DEVBOX_ID } from "@/lib/dotfiles";
import type { SetRow, Shelf } from "@/lib/dotfiles";
import { NEW_SET } from "@/lib/dotfiles-kept";
import { shelfStore, versions } from "@/lib/dotfiles-store";
import { useTab } from "@/lib/files-tab";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { devboxOf, useDevbox, useShelf } from "@/lib/use-dotfiles";

type DotfilesRoute = Extract<Route, { kind: "dotfiles" }>;

interface DotfilesPageProps {
  machines: readonly Machine[];
  now: number;
  route: DotfilesRoute;
}

interface SeenProps extends DotfilesPageProps {
  row: SetRow;
  shelf: Shelf;
}

const Watching = () => (
  <RoleNote ask="read-dotfiles" what="Reading and changing files">
    You see their versions, and which machines have them.
  </RoleNote>
);

const NoFiles = () => (
  <DotColumn>
    <Watching />
    <EmptyCard>This setup has no files yet.</EmptyCard>
  </DotColumn>
);

const SeenSet = ({
  machines,
  now,
  route: { part, version },
  row,
  shelf,
}: SeenProps) => {
  const { id, name, versions: all } = row;
  const asked = all.find(({ n }) => n === version);
  const shown = asked ?? all[0];

  if (part === "changes" && version !== undefined && asked === undefined) {
    return <NoSuchVersion row={row} version={version} />;
  }

  return (
    <DotColumn>
      {part === undefined ? (
        <SetHead now={now} row={row} version={shown} />
      ) : (
        <PageHead
          meta={
            part === "changes" ? (
              <VersionSaid now={now} version={shown} />
            ) : (
              <VersionOf now={now} row={row} version={shown} />
            )
          }
          title={
            part === "changes" ? `${name}, version ${shown.n}` : `Use ${name}`
          }
        />
      )}
      <Watching />
      <div className={BESIDE}>
        {id === DEVBOX_ID ? null : (
          <SetVersions isOwner={false} now={now} row={row} />
        )}
        <SetMachines machines={machines} now={now} row={row} shelf={shelf} />
      </div>
    </DotColumn>
  );
};

const NotSeen = ({ isNew }: { isNew: boolean }) =>
  useTab() === null ? <NoSuchSet isNew={isNew} /> : <NoFiles />;

interface ContentsProps extends DotfilesPageProps {
  onSaved: (id: string, n: number) => void;
  saved: { readonly id: string; readonly n: number } | null;
  shelf: Shelf;
}

const Contents = ({
  machines,
  now,
  onSaved,
  route,
  saved,
  shelf,
}: ContentsProps) => {
  const isOwner = useMay()("read-dotfiles");
  const read = useDevbox(shelf, isOwner);
  const devbox = read?.kind === "there" ? read.whole : null;
  const { file, part, set, since, version } = route;
  const row = shelf.sets.find(({ id }) => id === set);

  if (read?.kind === "failed" && part === undefined) {
    return (
      <DotColumn>
        <Retry
          onRetry={() => {
            versions.again(DEVBOX_ID, devboxOf(shelf)?.versions[0].n ?? 1);
          }}
        >
          {read.why}
        </Retry>
      </DotColumn>
    );
  }

  if (set === undefined) {
    return <NoSuchSet />;
  }

  if (!isOwner) {
    return row === undefined ? (
      <NotSeen isNew={set === NEW_SET && part === undefined} />
    ) : (
      <SeenSet
        machines={machines}
        now={now}
        route={route}
        row={row}
        shelf={shelf}
      />
    );
  }

  if (part === undefined) {
    return (
      <SetPage
        devbox={devbox}
        file={file}
        id={set}
        key={set}
        machines={machines}
        now={now}
        onSaved={onSaved}
        saved={saved?.id === set ? saved.n : null}
        shelf={shelf}
      />
    );
  }

  if (row === undefined) {
    return <NoSuchSet />;
  }

  return part === "use" ? (
    <UsePage
      key={`${set} ${version}`}
      machines={machines}
      now={now}
      row={row}
      shelf={shelf}
      version={version}
    />
  ) : (
    <ChangesPage
      now={now}
      onSaved={(id, n) => {
        onSaved(id, n);
        router.navigate({ kind: "dotfiles", set: id });
      }}
      row={row}
      shelf={shelf}
      since={since}
      version={version}
    />
  );
};

/** The files of a setup, what a version of them changed, and the line that puts one on a machine. */
export const DotfilesPage = (props: DotfilesPageProps) => {
  const { shelf, why } = useShelf();
  const isOwner = useMay()("read-dotfiles");
  const [saved, setSaved] = useState<ContentsProps["saved"]>(null);
  const { part, set } = props.route;

  if (saved !== null && set !== NEW_SET && set !== saved.id) {
    setSaved(null);
  }

  return (
    <>
      <output className="sr-only">
        {saved === null ? null : `Saved as version ${saved.n}.`}
      </output>
      {why === null ? null : (
        <DotColumn>
          <Retry
            onRetry={() => {
              void shelfStore.refresh();
            }}
          >
            {why}
          </Retry>
        </DotColumn>
      )}
      {shelf === null && why === null ? (
        <div aria-busy="true" inert>
          <DotfilesSkeleton isOwner={isOwner} part={part} />
        </div>
      ) : null}
      {shelf?.canSave === false && isOwner && part === undefined ? (
        <DotColumn>
          <NoStoreKey />
        </DotColumn>
      ) : null}
      {shelf === null ? null : (
        <Contents
          {...props}
          onSaved={(id, n) => {
            setSaved({ id, n });
          }}
          saved={saved}
          shelf={shelf}
        />
      )}
    </>
  );
};
