"use client";

import type { ReactNode } from "react";

import { EmptyCard, PANEL, PRIMARY, WHOLE_LINK } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { RoleNote } from "@/components/role";
import { DEVBOX_ID } from "@/lib/dotfiles";
import { NEW_SET } from "@/lib/dotfiles-kept";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";
import { manyNamed } from "@/lib/setups-lines";
import { thingsIn } from "@/lib/setups-view";
import { useShelf } from "@/lib/use-dotfiles";

import type { Setup } from "../../../packages/machine/src/setup";

interface RowProps {
  about: string;
  children: ReactNode;
  holds: string | null;
  to: Route;
}

const Row = ({ about, children, holds, to }: RowProps) => (
  <li className="hover:bg-fg/4 first:rounded-t-panel last:rounded-b-panel relative flex min-h-14.25 min-w-0 flex-wrap items-center gap-x-4 gap-y-1 py-2 pr-8 pl-3 text-sm transition-[background-color] duration-(--speed-quick)">
    <span className="min-w-0 flex-[1_1_16rem] wrap-anywhere">
      <PageLink className={`${WHOLE_LINK} font-heading`} href={hrefOf(to)}>
        {children}
      </PageLink>
      <span className="text-muted block text-xs">{about}</span>
    </span>
    {holds === null ? null : (
      <span className="text-muted text-xs tabular-nums">{holds}</span>
    )}
    <ChevronIcon className="text-muted absolute top-1/2 right-3 size-3 -translate-y-1/2 rotate-90" />
  </li>
);

const holdsOf = ({ files, ...setup }: Setup) => {
  const things = thingsIn(setup).length;

  const parts = [
    things === 0 ? null : countWords(things, "thing"),
    files === null ? null : countWords(files.files, "file"),
  ].filter((part) => part !== null);

  return parts.length === 0 ? null : parts.join(", ");
};

const byShared = (a: Setup, b: Setup) =>
  b.machines.length - a.machines.length || a.name.localeCompare(b.name);

const Gone = ({ setups }: { setups: readonly Setup[] }) => {
  const { shelf } = useShelf();

  const kept = new Set([DEVBOX_ID, ...setups.map(({ id }) => id)]);

  const names =
    shelf?.machines.flatMap(({ name, set }) => (kept.has(set) ? [] : [name])) ??
    [];

  return names.length === 0 ? null : (
    <EmptyCard>
      <span className="max-w-(--measure)">
        {names.length === 1
          ? `${names[0]} has files of a setup this hub no longer keeps. They stay there until it uses others.`
          : `${manyNamed(names)} have files of a setup this hub no longer keeps. They stay there until those machines use others.`}
      </span>
    </EmptyCard>
  );
};

/** The way to the files that every machine starts with, which nobody changes and anybody copies. */
export const DevboxFiles = () => (
  <p className="text-muted text-sm">
    <PageLink
      className={TEXT_LINK}
      href={hrefOf({ kind: "dotfiles", set: DEVBOX_ID })}
    >
      See the files every machine starts with
    </PageLink>
  </p>
);

interface SetupsListProps {
  /** Whether files wait in this tab that nobody saved yet. */
  hasNewFiles: boolean;
  machines: readonly Machine[];
  setups: readonly Setup[];
}

/** Every setup this hub keeps, the ones that most machines share first. */
export const SetupsList = ({
  hasNewFiles,
  machines,
  setups,
}: SetupsListProps) => {
  const mayAdd = useMay()("add-setup");

  return (
    <>
      <header className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="font-heading text-lg">Setups</h1>
        {mayAdd && machines.length > 0 ? (
          <PageLink className={PRIMARY} href={hrefOf({ kind: "setup-form" })}>
            New setup
          </PageLink>
        ) : null}
      </header>
      {mayAdd ? null : (
        <RoleNote ask="add-setup" what="Changing setups">
          You see what each holds, and which machines share it.
        </RoleNote>
      )}
      <ul className={`${PANEL} divide-line divide-y`}>
        {hasNewFiles ? (
          <Row
            about="Not saved yet"
            holds={null}
            to={{ kind: "dotfiles", set: NEW_SET }}
          >
            New files
          </Row>
        ) : null}
        {setups.toSorted(byShared).map((setup) => (
          <Row
            about={
              setup.machines.length === 0
                ? "No machine shares it"
                : manyNamed(setup.machines.map(({ name }) => name))
            }
            holds={holdsOf(setup)}
            key={setup.id}
            to={{ id: setup.id, kind: "setup" }}
          >
            {setup.name}
          </Row>
        ))}
      </ul>
      <Gone setups={setups} />
      <DevboxFiles />
    </>
  );
};
