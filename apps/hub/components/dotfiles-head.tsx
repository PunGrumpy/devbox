import type { PropsWithChildren, ReactNode } from "react";

import { Refusal } from "@/components/mark";
import { When } from "@/components/when";
import type { SetRow, VersionRow } from "@/lib/dotfiles";
import { sentenceOf } from "@/lib/dotfiles-files";
import { useTab } from "@/lib/files-tab";

import { visible } from "../../../packages/machine/src/dotfiles";

/** Something small a section can do, at its right. */
export const ADD =
  "text-muted hover:text-fg flex cursor-pointer items-center gap-1 text-sm transition-[color] duration-(--speed-quick) [&_svg]:size-3 relative pointer-coarse:after:absolute pointer-coarse:after:-inset-3";

/** Takes one row off a list. */
export const TAKE_OFF =
  "dot-off text-muted hover:text-fg hover:bg-fg/8 rounded-chip relative grid size-6 shrink-0 cursor-pointer place-items-center pointer-coarse:after:absolute pointer-coarse:after:-inset-2";

/** Who saved a version, and when. */
export const SavedBy = ({
  now,
  version,
}: {
  now: number;
  version: VersionRow;
}) =>
  version.at === null ? (
    "Comes with devbox"
  ) : (
    <>
      {version.by === null ? "" : `${visible(version.by)}, `}
      <When at={version.at} now={now} />
    </>
  );

/** A version of a set, the newest where `version` says no other, and who saved it when. */
export const VersionOf = ({
  now,
  row,
  version,
}: {
  now: number;
  row: SetRow;
  version?: VersionRow;
}) => {
  const shown = version ?? row.versions[0];

  return (
    <>
      {shown.at === null ? null : `Version ${shown.n}, `}
      <SavedBy now={now} version={shown} />
    </>
  );
};

/** What a version says of itself, then who saved it when. */
export const VersionSaid = ({
  now,
  version,
}: {
  now: number;
  version: VersionRow;
}) => (
  <>
    {`${sentenceOf(version)} `}
    <SavedBy now={now} version={version} />
  </>
);

interface PageHeadProps extends PropsWithChildren {
  /** What the page says under its title. */
  meta: ReactNode;
  title: string;
  /** What went wrong with what the head can do, or null. */
  why?: string | null;
}

const Refused = ({ why }: { why: string | null }) =>
  why === null ? null : (
    <p className="mt-2 text-sm">
      <Refusal>{why}</Refusal>
    </p>
  );

/**
 * The title of a page about files, with what can be done there at its right. Under the tabs of a
 * setup, which has the name over them, it is one line.
 */
export const PageHead = ({
  children,
  meta,
  title,
  why = null,
}: PageHeadProps) => {
  const isInTab = useTab() !== null;

  return (
    <header
      className={`flex flex-wrap gap-x-4 gap-y-3 ${isInTab ? "items-center" : "items-start"}`}
    >
      <div className="min-w-0 flex-[1_1_12rem]">
        {isInTab ? (
          <div className="flex min-h-(--control) flex-wrap content-center items-baseline gap-x-2 text-sm">
            <h2 className="font-heading">{title}</h2>
            <p className="text-muted min-w-0 wrap-anywhere">{meta}</p>
          </div>
        ) : (
          <>
            <h1 className="font-heading text-lg wrap-anywhere">{title}</h1>
            <p className="text-muted text-sm wrap-anywhere">{meta}</p>
          </>
        )}
        <Refused why={why} />
      </div>
      <div className="flex min-h-(--control) items-center gap-2 empty:hidden">
        {children}
      </div>
    </header>
  );
};

interface SetHeadProps extends PropsWithChildren {
  now: number;
  row: SetRow;
  /** What it says after who saved the version. */
  says?: ReactNode;
  /** The version it is about, or the newest where it is left out. */
  version?: VersionRow;
  why?: string | null;
}

/** The head of a set by its name, or under the tabs of its setup by its version alone. */
export const SetHead = ({
  children,
  now,
  row,
  says = null,
  version,
  why,
}: SetHeadProps) => {
  const isInTab = useTab() !== null;
  const shown = version ?? row.versions[0];

  return (
    <PageHead
      meta={
        <>
          {isInTab ? (
            <SavedBy now={now} version={shown} />
          ) : (
            <VersionOf now={now} row={row} version={shown} />
          )}
          {says}
        </>
      }
      title={isInTab ? `Version ${shown.n}` : row.name}
      why={why}
    >
      {children}
    </PageHead>
  );
};
