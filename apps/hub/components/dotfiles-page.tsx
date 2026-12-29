"use client";

import "./dotfiles.css";
import { useEffect, useState } from "react";

import { ChangesPage, NoSuchVersion } from "@/components/dotfiles-changes";
import {
  BESIDE,
  DOT_COLUMN,
  DotfilesSkeleton,
  NoSuchSet,
} from "@/components/dotfiles-frame";
import { PageHead, VersionOf, VersionSaid } from "@/components/dotfiles-head";
import { DotfilesList } from "@/components/dotfiles-list";
import { SetPage } from "@/components/dotfiles-set";
import { UsePage } from "@/components/dotfiles-use";
import { SetMachines, SetVersions } from "@/components/dotfiles-versions";
import { Retry } from "@/components/list";
import { RoleNote } from "@/components/role";
import { DEVBOX_ID } from "@/lib/dotfiles";
import type { SetRow, Shelf } from "@/lib/dotfiles";
import { NEW_SET } from "@/lib/dotfiles-kept";
import { setNames } from "@/lib/dotfiles-names";
import { shelfStore, versions } from "@/lib/dotfiles-store";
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

  const titles = {
    changes: `${name}, version ${shown.n}`,
    use: `Use ${name}`,
  };

  return (
    <div className={DOT_COLUMN}>
      <PageHead
        meta={
          part === "changes" ? (
            <VersionSaid now={now} version={shown} />
          ) : (
            <VersionOf now={now} row={row} version={shown} />
          )
        }
        title={part === undefined ? name : titles[part]}
      />
      <RoleNote ask="read-dotfiles" what="Reading and changing dotfiles">
        You see their versions, and which machines have them.
      </RoleNote>
      <div className={BESIDE}>
        {id === DEVBOX_ID ? null : (
          <SetVersions isOwner={false} now={now} row={row} />
        )}
        <SetMachines machines={machines} now={now} row={row} shelf={shelf} />
      </div>
    </div>
  );
};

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
      <div className={DOT_COLUMN}>
        <Retry
          onRetry={() => {
            versions.again(DEVBOX_ID, devboxOf(shelf)?.versions[0].n ?? 1);
          }}
        >
          {read.why}
        </Retry>
      </div>
    );
  }

  if (set === undefined) {
    return (
      <DotfilesList
        devbox={devbox}
        isOwner={isOwner}
        machines={machines}
        now={now}
        shelf={shelf}
      />
    );
  }

  if (!isOwner) {
    return row === undefined ? (
      <NoSuchSet isNew={set === NEW_SET && part === undefined} />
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

/** The dotfiles pages: every set, one of them, what a version changed, and the line for a machine. */
export const DotfilesPage = (props: DotfilesPageProps) => {
  const { shelf, why } = useShelf();
  const [saved, setSaved] = useState<ContentsProps["saved"]>(null);
  const { part, set } = props.route;

  useEffect(() => {
    if (shelf !== null) {
      setNames.know(shelf.sets);
    }
  }, [shelf]);

  if (saved !== null && set !== NEW_SET && set !== saved.id) {
    setSaved(null);
  }

  return (
    <>
      <output className="sr-only">
        {saved === null ? null : `Saved as version ${saved.n}.`}
      </output>
      {why === null ? null : (
        <div className={DOT_COLUMN}>
          <Retry
            onRetry={() => {
              void shelfStore.refresh();
            }}
          >
            {why}
          </Retry>
        </div>
      )}
      {shelf === null && why === null ? (
        <div aria-busy="true" inert>
          <DotfilesSkeleton part={part} set={set} />
        </div>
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
