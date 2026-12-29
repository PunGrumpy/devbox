"use client";

import { useState } from "react";

import { Ask, useAnchor } from "@/components/actions";
import { Command } from "@/components/command";
import { AddFiles } from "@/components/dotfiles-adding";
import { SET_CARD } from "@/components/dotfiles-frame";
import { Ground, WholeShell } from "@/components/dotfiles-shell";
import { CARD, CardFoot, PRIMARY, Section } from "@/components/frame";
import { CopyIcon, Outline, PlusIcon } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Refresh } from "@/components/pages";
import { DEVBOX_ID } from "@/lib/dotfiles";
import type { Shelf, Whole } from "@/lib/dotfiles";
import { contentOf, NOTHING } from "@/lib/dotfiles-draft";
import type { Content } from "@/lib/dotfiles-draft";
import { NEW_SET } from "@/lib/dotfiles-kept";
import { freeName, readDropped, startSet } from "@/lib/dotfiles-start";
import type { Dropped } from "@/lib/dotfiles-start";
import { drafts, shelfStore } from "@/lib/dotfiles-store";
import { STORE_KEY_COMMAND } from "@/lib/notice-places";
import { hrefOf, router } from "@/lib/route";
import { useDraft } from "@/lib/use-dotfiles";

import type { DotFile } from "../../../packages/machine/src/dotfiles";

const WAY =
  "edge rounded-panel hover:[--edge-line:var(--muted)] relative flex min-w-0 cursor-pointer items-start gap-3 p-4 text-left text-sm transition-[border-color] duration-(--speed-quick) [&_svg]:mt-1 [&_svg]:size-3.5 [&_svg]:shrink-0";

const WayWords = ({ about, name }: { about: string; name: string }) => (
  <span className="min-w-0">
    <span className="font-heading block">{name}</span>
    <span className="text-muted block text-xs">{about}</span>
  </span>
);

interface StartProps {
  devbox: Whole | null;
  isFirst: boolean;
  shelf: Shelf;
}

type Begin = () => void;

const useStart = () => {
  const draft = useDraft(NEW_SET);
  const [asked, setAsked] = useState<{ run: Begin } | null>(null);

  const go = (run: Begin) => {
    run();
    setAsked(null);
    router.navigate({ kind: "dotfiles", set: NEW_SET });
  };

  return {
    asked,
    go,
    forget: () => {
      setAsked(null);
    },
    start: (run: Begin) => {
      if (draft === null) {
        go(run);
      } else {
        setAsked({ run });
      }
    },
  };
};

type Starting = ReturnType<typeof useStart>;

const AskFirst = ({
  anchor,
  starting: { asked, forget, go },
}: {
  anchor: HTMLButtonElement | null;
  starting: Starting;
}) => (
  <Ask
    anchor={anchor}
    confirmLabel="Start again"
    message="You have new dotfiles you did not save. This takes their place."
    onCancel={forget}
    onConfirm={() => {
      if (asked !== null) {
        go(asked.run);
      }
    }}
    open={asked !== null}
  />
);

const copyOf = (devbox: Whole, shelf: Shelf) => () => {
  startSet(drafts, { ...contentOf(devbox), name: freeName(shelf.sets) }, null);
};

const FileWay = ({
  onDropped,
}: {
  onDropped: (files: readonly Dropped[]) => void;
}) => {
  const [isOver, setIsOver] = useState(false);

  const take = async (files: FileList | null) => {
    const chosen = [...(files ?? [])];

    if (chosen.length > 0) {
      onDropped(await readDropped(chosen));
    }
  };

  return (
    <label className={`${WAY} dot-drop`} data-over={isOver ? "" : undefined}>
      <Outline className="text-muted" name="file" />
      <WayWords about="Or choose them" name="Drop files here" />
      <input
        className="absolute inset-0 cursor-pointer opacity-0"
        multiple
        onChange={({ target }) => {
          setIsOver(false);
          void take(target.files);
          target.value = "";
        }}
        onDragEnter={() => {
          setIsOver(true);
        }}
        onDragLeave={() => {
          setIsOver(false);
        }}
        type="file"
      />
    </label>
  );
};

/** The ways to start a set. */
export const Starts = ({ devbox, isFirst, shelf }: StartProps) => {
  const starting = useStart();
  const [dropped, setDropped] = useState<readonly Dropped[] | null>(null);
  const { attach: attachCopy, element: copy } = useAnchor();
  const { attach: attachNone, element: none } = useAnchor();
  const [from, setFrom] = useState<HTMLButtonElement | null>(null);

  const begin = (content: Partial<Content>) => () => {
    startSet(
      drafts,
      { ...NOTHING, ...content, name: freeName(shelf.sets) },
      null
    );
  };

  return (
    <Section title={isFirst ? "Or start with what you have" : "Start another"}>
      <div className="grid gap-3 @2xl:grid-cols-3">
        {isFirst ? null : (
          <button
            aria-disabled={devbox === null}
            className={WAY}
            onClick={() => {
              if (devbox !== null) {
                setFrom(copy);
                starting.start(copyOf(devbox, shelf));
              }
            }}
            ref={attachCopy}
            type="button"
          >
            <CopyIcon className="text-muted" copied={false} />
            <WayWords about="zsh with a Starship prompt" name="Copy devbox's" />
          </button>
        )}
        <FileWay
          onDropped={(files) => {
            setFrom(none);
            setDropped(files);
          }}
        />
        <button
          className={WAY}
          onClick={() => {
            setFrom(none);
            starting.start(begin({}));
          }}
          ref={attachNone}
          type="button"
        >
          <PlusIcon className="text-muted" />
          <WayWords about="Add what you want in them" name="From nothing" />
        </button>
      </div>
      <AskFirst anchor={from} starting={starting} />
      {dropped === null ? null : (
        <AddFiles
          dropped={dropped}
          onAdd={(files: readonly DotFile[]) => {
            setDropped(null);
            starting.start(begin({ files }));
          }}
          onClose={() => {
            setDropped(null);
          }}
          taken={new Set()}
        />
      )}
    </Section>
  );
};

/** Copies devbox's own dotfiles into new ones, which the person then changes and saves. */
export const MakeYours = ({
  className = "",
  devbox,
  shelf,
}: {
  className?: string;
  devbox: Whole | null;
  shelf: Shelf;
}) => {
  const starting = useStart();
  const { attach, element } = useAnchor();

  return (
    <>
      <button
        aria-disabled={devbox === null}
        className={`${PRIMARY} ${className}`}
        onClick={() => {
          if (devbox !== null) {
            starting.start(copyOf(devbox, shelf));
          }
        }}
        ref={attach}
        type="button"
      >
        Make it yours
      </button>
      <AskFirst anchor={element} starting={starting} />
    </>
  );
};

/** Keeps what a person changed of a set that is gone, as a new one. */
export const KeepAsNew = ({
  content,
  id,
  shelf,
}: {
  content: Content;
  id: string;
  shelf: Shelf;
}) => {
  const starting = useStart();
  const { attach, element } = useAnchor();

  return (
    <>
      <button
        className={PRIMARY}
        onClick={() => {
          starting.start(() => {
            startSet(
              drafts,
              { ...content, name: freeName(shelf.sets, content.name) },
              null
            );
            drafts.set(id, null);
          });
        }}
        ref={attach}
        type="button"
      >
        Keep as new dotfiles
      </button>
      <AskFirst anchor={element} starting={starting} />
    </>
  );
};

/** What a hub without dotfiles of its own shows: what every machine starts with, to start from. */
export const FirstUse = ({
  devbox,
  host,
  shelf,
}: {
  devbox: Whole | null;
  host: string;
  shelf: Shelf;
}) => (
  <article className={SET_CARD}>
    <Ground
      className="min-h-94 p-4 @2xl:min-h-105 @2xl:px-12 @2xl:py-8"
      id={NEW_SET}
    >
      {devbox === null ? null : (
        <WholeShell devbox={devbox.files} files={devbox.files} host={host} />
      )}
    </Ground>
    <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-3 border-t p-4 @2xl:px-6">
      <div className="min-w-0 flex-[1_1_16rem] text-sm">
        <h2 className="font-heading">
          <PageLink href={hrefOf({ kind: "dotfiles", set: DEVBOX_ID })}>
            What every machine starts with
          </PageLink>
        </h2>
        <p className="text-muted">
          zsh and a Starship prompt. Yours to change, line by line.
        </p>
      </div>
      <MakeYours className="@max-md:w-full" devbox={devbox} shelf={shelf} />
    </div>
  </article>
);

/** Says that the hub has no key to seal files with, and how to give it one. */
export const NoStoreKey = () => (
  <div className={CARD}>
    <div className="flex flex-col gap-3 p-4 text-sm">
      <p>
        This hub has no key to seal files with yet, so it cannot keep dotfiles.
        Run this once in the hub’s checkout.
      </p>
      <Command text={STORE_KEY_COMMAND} />
      <p className="text-muted">
        It sets HUB_STORE_KEY, a secret of the hub’s Worker.
      </p>
    </div>
    <CardFoot>
      <Refresh
        label="Check again"
        onRefresh={async () => {
          await shelfStore.refresh();
        }}
      />
    </CardFoot>
  </div>
);
