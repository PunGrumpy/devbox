"use client";

import { useMemo, useRef, useState } from "react";

import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import { Rules, ShortCommands } from "@/components/dotfiles-commands";
import { Editor } from "@/components/dotfiles-editor";
import { Files } from "@/components/dotfiles-files";
import {
  BESIDE,
  DOT_COLUMN,
  DotfilesSkeleton,
  NoSuchSet,
  STAGE,
} from "@/components/dotfiles-frame";
import { PageHead, VersionOf } from "@/components/dotfiles-head";
import { NewerNote } from "@/components/dotfiles-newer";
import { Picks } from "@/components/dotfiles-picks";
import { PromptControls } from "@/components/dotfiles-prompt";
import { SaveDialog } from "@/components/dotfiles-save";
import { Ground, Shell, useDrawing } from "@/components/dotfiles-shell";
import { KeepAsNew, MakeYours } from "@/components/dotfiles-start";
import { SetMachines, SetVersions } from "@/components/dotfiles-versions";
import { ACTION, EmptyCard, PRIMARY } from "@/components/frame";
import { TickMark } from "@/components/icons";
import { Retry } from "@/components/list";
import { MoreMenu } from "@/components/more-menu";
import type { Choice } from "@/components/more-menu";
import { PageLink } from "@/components/page-link";
import { DEVBOX_ID, requestRemove } from "@/lib/dotfiles";
import type { SetRow, Shelf, Whole } from "@/lib/dotfiles";
import {
  applied,
  contentOf,
  editCount,
  isEdited,
  NO_EDITS,
  NOTHING,
} from "@/lib/dotfiles-draft";
import type { Editing } from "@/lib/dotfiles-editing";
import { NEW_SET } from "@/lib/dotfiles-kept";
import type { Draft } from "@/lib/dotfiles-kept";
import { drafts, shelfStore, versions } from "@/lib/dotfiles-store";
import type { Read } from "@/lib/dotfiles-store";
import type { Machine } from "@/lib/machines";
import type { PromptPart } from "@/lib/prompt-edit";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { markSignedOut } from "@/lib/store";
import { hostOf, useDraft, useVersion } from "@/lib/use-dotfiles";
import { useNewer } from "@/lib/use-newer";
import type { Newer } from "@/lib/use-newer";

import { visible } from "../../../packages/machine/src/dotfiles";

const LIST: Route = { kind: "dotfiles" };

const things = (count: number) =>
  `${count} ${count === 1 ? "change" : "changes"}`;

interface StageProps {
  editing: Editing;
  host: string;
}

const Stage = ({ editing, host }: StageProps) => {
  const [open, setOpen] = useState<PromptPart | null>(null);
  const { canChange, content, devbox, id } = editing;
  const drawing = useDrawing(content.files, devbox, host);
  const hasControls = canChange && drawing.prompt.kind === "starship";

  return (
    <div className={hasControls ? STAGE : "edge rounded-frame overflow-hidden"}>
      <Ground className="p-4 @2xl:p-8" id={id}>
        <Shell
          drawing={drawing}
          files={content.files}
          host={host}
          onPick={
            hasControls
              ? (part) => {
                  setOpen(part === open ? null : part);
                }
              : undefined
          }
          picked={open}
        />
      </Ground>
      {hasControls ? (
        <PromptControls
          drawing={drawing}
          editing={editing}
          onOpen={setOpen}
          open={open}
        />
      ) : null}
    </div>
  );
};

type Removing =
  | { readonly kind: "asking" | "idle" | "sending" }
  | { readonly kind: "refused"; readonly why: string };

interface HeadProps {
  count: number;
  editing: Editing;
  now: number;
  onRename: () => void;
  onSave: () => void;
  row: SetRow | null;
  saved: number | null;
}

const machinesHave = (count: number) => {
  if (count === 0) {
    return "No machine has it.";
  }

  return count === 1
    ? "The machine that has it keeps its files."
    : `The ${count} machines that have it keep their files.`;
};

const useRemove = (row: SetRow | null) => {
  const [removing, setRemoving] = useState<Removing>({ kind: "idle" });

  const remove = async () => {
    if (row === null) {
      return;
    }

    setRemoving({ kind: "sending" });

    const isHere = router.stay();
    const outcome = await requestRemove(row);

    if (outcome.ok) {
      drafts.set(row.id, null);

      if (isHere()) {
        router.navigate(LIST, { replace: true });
      }

      await shelfStore.refresh();

      return;
    }

    setRemoving({ kind: "refused", why: outcome.message });

    if (outcome.signedOut) {
      markSignedOut();
    }
  };

  return { remove, removing, setRemoving };
};

const Dirty = ({ editing, onSave }: Pick<HeadProps, "editing" | "onSave">) => {
  const [isAsking, setIsAsking] = useState(false);
  const { attach, element } = useAnchor();
  const { edits, from, id } = editing;
  const isNew = id === NEW_SET;

  return (
    <>
      <button
        className={ACTION}
        onClick={() => {
          setIsAsking(!isAsking);
        }}
        ref={attach}
        type="button"
      >
        Discard
      </button>
      <button className={PRIMARY} onClick={onSave} type="button">
        Save
      </button>
      <Ask
        anchor={element}
        confirmLabel="Discard"
        message={
          isNew
            ? "Throw these dotfiles away? The hub does not have them yet."
            : `Throw away your ${things(editCount(edits))}? Version ${from} stays as it is.`
        }
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          setIsAsking(false);
          drafts.set(id, null);

          if (isNew) {
            router.navigate(LIST, { replace: true });
          }
        }}
        open={isAsking}
      />
    </>
  );
};

const Head = ({
  count,
  editing,
  now,
  onRename,
  onSave,
  row,
  saved,
}: HeadProps) => {
  const { attach, element } = useAnchor();
  const use = useRef<HTMLAnchorElement>(null);
  const { remove, removing, setRemoving } = useRemove(row);
  const { content, edits, id } = editing;
  const isDirty = id === NEW_SET || isEdited(edits);
  const name = visible(content.name);

  useFocusNext(use, isDirty);

  const choices = [
    { key: "rename", label: "Rename", onSelect: onRename },
    {
      key: "remove",
      label: "Remove",
      onSelect: () => {
        setRemoving({ kind: "asking" });
      },
    },
  ] satisfies Choice[];

  const meta = () => {
    if (row === null) {
      return name === "" ? "Not saved yet" : `${name}. Not saved yet`;
    }

    return (
      <>
        {saved === null || isDirty ? null : (
          <TickMark className="mr-1 inline size-3" />
        )}
        <VersionOf now={now} row={row} />
        {isEdited(edits) ? `. ${things(editCount(edits))} not saved` : null}
      </>
    );
  };

  return (
    <PageHead
      meta={meta()}
      title={row === null ? "New dotfiles" : name}
      why={removing.kind === "refused" ? removing.why : null}
    >
      {row === null ? null : (
        <MoreMenu
          asking={removing.kind === "asking"}
          busy={removing.kind === "sending"}
          choices={choices}
          name={row.name}
          onTakeBack={() => {
            setRemoving({ kind: "idle" });
          }}
          ref={attach}
        />
      )}
      {isDirty ? (
        <Dirty editing={editing} onSave={onSave} />
      ) : (
        <PageLink
          className={PRIMARY}
          href={hrefOf({ kind: "dotfiles", part: "use", set: id })}
          ref={use}
        >
          Use on a machine
        </PageLink>
      )}
      <Ask
        anchor={element}
        confirmLabel="Remove"
        message={`Remove ${row?.name ?? ""} from this hub, with every version of it? ${machinesHave(count)}`}
        onCancel={() => {
          setRemoving({ kind: "idle" });
        }}
        onConfirm={() => {
          void remove();
        }}
        open={removing.kind === "asking"}
        sending={removing.kind === "sending"}
      />
    </PageHead>
  );
};

interface SetPageProps {
  devbox: Whole | null;
  /** The file whose editor is open, if one is. */
  file: string | undefined;
  id: string;
  machines: readonly Machine[];
  now: number;
  onSaved: (id: string, n: number) => void;
  saved: number | null;
  shelf: Shelf;
}

interface WorkProps extends SetPageProps {
  editing: Editing;
  newer: Newer | null;
  row: SetRow | null;
}

type Saving = "naming" | "saving" | null;

const Work = ({
  devbox,
  editing,
  file,
  id,
  machines,
  newer,
  now,
  onSaved,
  row,
  saved,
  shelf,
}: WorkProps) => {
  const [saving, setSaving] = useState<Saving>(null);
  const { canChange, from } = editing;
  const isDevbox = id === DEVBOX_ID;
  const [newest] = row?.versions ?? [];

  const shut = () => {
    router.navigate({ kind: "dotfiles", set: id }, { replace: true });
  };

  return (
    <div className={DOT_COLUMN}>
      {isDevbox && row !== null ? (
        <PageHead meta="Comes with devbox" title={row.name}>
          <PageLink
            className={ACTION}
            href={hrefOf({ kind: "dotfiles", part: "use", set: id })}
          >
            Use on a machine
          </PageLink>
          {shelf.canSave ? <MakeYours devbox={devbox} shelf={shelf} /> : null}
        </PageHead>
      ) : (
        <Head
          count={shelf.machines.filter(({ set }) => set === id).length}
          editing={editing}
          now={now}
          onRename={() => {
            setSaving("naming");
          }}
          onSave={() => {
            setSaving("saving");
          }}
          row={row}
          saved={saved}
        />
      )}
      {newer !== null && newest !== undefined && from !== null ? (
        <NewerNote
          from={from}
          hasFrom={row?.versions.some(({ n }) => n === from) === true}
          id={id}
          newer={newer}
          newest={newest}
        />
      ) : null}
      <Stage editing={editing} host={hostOf({ id }, shelf, machines)} />
      <div className={BESIDE}>
        <div className="flex min-w-0 flex-col gap-8">
          <ShortCommands editing={editing} />
          {isDevbox ? null : <Picks editing={editing} machines={machines} />}
          <Rules editing={editing} />
          <Files editing={editing} />
        </div>
        {row === null ? null : (
          <div className="flex min-w-0 flex-col gap-8">
            <SetMachines
              machines={machines}
              now={now}
              row={row}
              shelf={shelf}
            />
            {isDevbox ? null : <SetVersions isOwner now={now} row={row} />}
          </div>
        )}
      </div>
      {file === undefined ? null : (
        <Editor
          editing={editing}
          key={file}
          onClose={shut}
          onSave={() => {
            shut();
            setSaving("saving");
          }}
          path={file}
        />
      )}
      {saving === null || file !== undefined || !canChange ? null : (
        <SaveDialog
          editing={editing}
          isNaming={saving === "naming"}
          newer={newer}
          onClose={() => {
            setSaving(null);
          }}
          onSaved={(kept, n) => {
            setSaving(null);
            onSaved(kept, n);
          }}
          row={row}
          shelf={shelf}
        />
      )}
    </div>
  );
};

const NewSet = (props: SetPageProps) => {
  const draft = useDraft(NEW_SET);
  const { devbox } = props;

  if (draft === null) {
    return <NoSuchSet isNew />;
  }

  const editing = {
    base: NOTHING,
    canChange: true,
    content: applied(NOTHING, draft.edits),
    devbox: devbox?.files ?? NOTHING.files,
    edits: draft.edits,
    from: null,
    id: NEW_SET,
  } satisfies Editing;

  return <Work {...props} editing={editing} newer={null} row={null} />;
};

const contentIn = (read: Read | null) =>
  read?.kind === "there" ? contentOf(read.whole) : null;

const KeptSet = (props: SetPageProps & { row: SetRow }) => {
  const { devbox, id, now, row } = props;
  const draft = useDraft(id);
  const [newest] = row.versions;
  const from = draft?.from ?? newest.n;
  const read = useVersion(id, from);
  const isGone = read?.kind === "failed" && from !== newest.n;
  const later = useVersion(id, isGone ? newest.n : null);
  const shown = isGone ? later : read;
  const started = useMemo(() => contentIn(read), [read]);
  const base = useMemo(() => contentIn(shown), [shown]);
  const newer = useNewer({ draft, id, row, base: started });
  const edits = draft?.edits ?? NO_EDITS;

  const content = useMemo(
    () => (base === null ? null : applied(base, edits)),
    [base, edits]
  );

  if (shown?.kind === "failed") {
    const n = isGone ? newest.n : from;

    return (
      <div className={DOT_COLUMN}>
        <PageHead meta={<VersionOf now={now} row={row} />} title={row.name} />
        <Retry
          onRetry={() => {
            versions.again(id, n);
          }}
        >
          {shown.why}
        </Retry>
      </div>
    );
  }

  if (base === null || content === null || devbox === null) {
    return (
      <div aria-busy="true" inert>
        <DotfilesSkeleton
          head={
            <PageHead
              meta={<VersionOf now={now} row={row} />}
              title={row.name}
            />
          }
          set={id}
        />
      </div>
    );
  }

  const editing = {
    base,
    content,
    edits,
    from,
    id,
    canChange: id !== DEVBOX_ID,
    devbox: devbox.files,
  } satisfies Editing;

  return <Work {...props} editing={editing} newer={newer} />;
};

const RemovedSet = ({
  draft,
  id,
  shelf,
}: Pick<SetPageProps, "id" | "shelf"> & { draft: Draft }) => {
  const read = useVersion(id, null) ?? versions.read(id, draft.from ?? 0);
  const content = applied(contentIn(read ?? null) ?? NOTHING, draft.edits);

  return (
    <div className={DOT_COLUMN}>
      <PageHead
        meta="Not on this hub any more"
        title={content.name === "" ? "Dotfiles" : visible(content.name)}
      />
      <EmptyCard>
        <div className="flex max-w-(--measure) flex-col items-start gap-3">
          <p>
            Somebody removed these from the hub while you were changing them.
            What you changed is still here.
          </p>
          <KeepAsNew content={content} id={id} shelf={shelf} />
        </div>
      </EmptyCard>
    </div>
  );
};

/** One set: its picture and what changes it, what it holds, its machines and its versions. */
export const SetPage = (props: SetPageProps) => {
  const { id, shelf } = props;
  const row = shelf.sets.find((set) => set.id === id);
  const draft = useDraft(id);

  if (id === NEW_SET) {
    return <NewSet {...props} />;
  }

  if (row !== undefined) {
    return <KeptSet {...props} row={row} />;
  }

  return draft === null ? (
    <NoSuchSet />
  ) : (
    <RemovedSet draft={draft} id={id} shelf={shelf} />
  );
};
