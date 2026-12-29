import type { PropsWithChildren, ReactNode } from "react";

import { Refusal } from "@/components/mark";
import { When } from "@/components/when";
import type { SetRow, VersionRow } from "@/lib/dotfiles";
import { sentenceOf } from "@/lib/dotfiles-files";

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

/** The title of a dotfiles page, with what can be done there at its right. */
export const PageHead = ({
  children,
  meta,
  title,
  why = null,
}: PageHeadProps) => (
  <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
    <div className="min-w-0 flex-[1_1_16rem]">
      <h1 className="font-heading text-lg wrap-anywhere">{title}</h1>
      <p className="text-muted text-sm wrap-anywhere">{meta}</p>
      {why === null ? null : (
        <p className="mt-2 text-sm">
          <Refusal>{why}</Refusal>
        </p>
      )}
    </div>
    <div className="flex min-h-9 items-center gap-2 empty:hidden">
      {children}
    </div>
  </header>
);
