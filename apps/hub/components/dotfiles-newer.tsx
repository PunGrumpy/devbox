"use client";

import { BusyLabel, SMALL_ACTION, SMALL_PRIMARY } from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { Refusal, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import type { VersionRow } from "@/lib/dotfiles";
import { homePath } from "@/lib/dotfiles-files";
import { hrefOf } from "@/lib/route";
import type { Newer } from "@/lib/use-newer";

import { visible } from "../../../packages/machine/src/dotfiles";

interface NewerNoteProps {
  /** The version the person started from, or 0 for the first files of a setup. */
  from: number;
  /** Whether the hub still has that version. */
  hasFrom: boolean;
  id: string;
  newer: Newer;
  newest: VersionRow;
}

const stillHere = (from: number, hasFrom: boolean) => {
  if (hasFrom) {
    return "What you changed is still here.";
  }

  return from === 0
    ? "What you made is still here."
    : `The hub no longer has version ${from}, but what you changed is still here.`;
};

const Both = ({ newer }: { newer: Newer }) => (
  <ul className="divide-line divide-y">
    {newer.both.map((path) => (
      <li
        className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-sm"
        key={path}
      >
        <span className="min-w-0 flex-[1_1_14rem] wrap-anywhere">
          You both changed{" "}
          <span className="font-mono">{visible(homePath(path))}</span>. Yours
          stays.
        </span>
        <button
          className={SMALL_ACTION}
          onClick={() => {
            newer.takeTheirs(path);
          }}
          type="button"
        >
          Take theirs
        </button>
        <button
          className={SMALL_ACTION}
          onClick={() => {
            newer.keepMine(path);
          }}
          type="button"
        >
          Keep mine
        </button>
      </li>
    ))}
  </ul>
);

/** Says who saved while a person was changing a set, and puts what they changed on top of it. */
export const NewerNote = ({
  from,
  hasFrom,
  id,
  newer,
  newest,
}: NewerNoteProps) => {
  const { both, isBehind, phase, put } = newer;

  if (!isBehind) {
    return both.length === 0 ? null : (
      <output className="edge rounded-panel block px-4 py-1 [--fill:var(--hover)]">
        <Both newer={newer} />
      </output>
    );
  }

  const isAsking = phase.kind === "asking";

  return (
    <output className="edge rounded-panel flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 text-sm [--fill:var(--hover)]">
      <div className="flex min-w-0 flex-[1_1_18rem] items-start gap-3">
        <SeverityMark severity="warning" />
        <div className="min-w-0 wrap-anywhere">
          <p>
            {`${visible(newest.by ?? "Somebody")} saved version ${newest.n} since you started.`}{" "}
            <span className="text-muted">
              {newest.what === "" ? "" : `“${visible(newest.what)}”. `}
              {stillHere(from, hasFrom)}
            </span>{" "}
            {hasFrom ? (
              <PageLink
                className={TEXT_LINK}
                href={hrefOf({
                  kind: "dotfiles",
                  part: "changes",
                  set: id,
                  since: from,
                  version: newest.n,
                })}
              >
                See what they changed
              </PageLink>
            ) : null}
          </p>
          {phase.kind === "refused" ? <Refusal>{phase.why}</Refusal> : null}
        </div>
      </div>
      <button
        aria-busy={isAsking}
        aria-disabled={isAsking}
        className={SMALL_PRIMARY}
        onClick={() => {
          if (!isAsking) {
            void put(newest);
          }
        }}
        type="button"
      >
        <BusyLabel
          busy={isAsking}
          idle="Put mine on top"
          working="Getting it…"
        />
      </button>
    </output>
  );
};
