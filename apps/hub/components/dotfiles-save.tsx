"use client";

import { useId, useMemo, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { Changes } from "@/components/dotfiles-diff";
import { NewerNote } from "@/components/dotfiles-newer";
import { Input } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  PRIMARY,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
} from "@/components/frame";
import { Refusal, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { requestSave } from "@/lib/dotfiles";
import type { SetRow, Shelf } from "@/lib/dotfiles";
import { nameOf } from "@/lib/dotfiles-changes";
import {
  isEdited,
  proposeWhat,
  saidFine,
  secretsAsked,
  secretsFine,
  withName,
  withWhat,
} from "@/lib/dotfiles-draft";
import type { Asked, Content } from "@/lib/dotfiles-draft";
import { changeSet, fileAt, letGo } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import { homePath } from "@/lib/dotfiles-files";
import { isFirstVersion, NEW_SET } from "@/lib/dotfiles-kept";
import { refreshFiles } from "@/lib/dotfiles-refresh";
import { drafts, saves, versions } from "@/lib/dotfiles-store";
import { hrefOf, router } from "@/lib/route";
import { setupsStore } from "@/lib/setups-store";
import { markSignedOut } from "@/lib/store";
import type { Newer } from "@/lib/use-newer";

import {
  isSameName,
  nameTrouble,
  SECRET_BELONGS,
  setTroubles,
  visible,
  whatTrouble,
} from "../../../packages/machine/src/dotfiles";
import type { Trouble } from "../../../packages/machine/src/dotfiles";

const capital = (text: string) =>
  text.slice(0, 1).toUpperCase() + text.slice(1);

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "sending" }
  | { readonly kind: "troubles"; readonly troubles: readonly Trouble[] };

const FileLink = ({
  children,
  id,
  path,
}: {
  children: string;
  id: string;
  path: string;
}) => (
  <PageLink
    className={SMALL_ACTION_LINK}
    href={hrefOf({ file: path, kind: "dotfiles", set: id })}
  >
    {children}
  </PageLink>
);

const Troubles = ({
  id,
  troubles,
}: {
  id: string;
  troubles: readonly Trouble[];
}) => (
  <ul className="divide-line flex flex-col divide-y" role="alert">
    {troubles.map(({ line, path, why }) => (
      <li
        className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-sm"
        key={`${path} ${line} ${why}`}
      >
        <span className="flex min-w-0 flex-[1_1_14rem] items-start gap-2">
          <SeverityMark severity="urgent" />
          <span className="min-w-0 wrap-anywhere">
            {path === null ? null : (
              <>
                <span className="font-mono">{visible(homePath(path))}</span>
                {line === null ? ": " : `, line ${line}: `}
              </>
            )}
            {path === null ? `${capital(why)}.` : `${why}.`}
          </span>
        </span>
        {path === null ? null : (
          <FileLink id={id} path={path}>
            Open it
          </FileLink>
        )}
      </li>
    ))}
  </ul>
);

const Secrets = ({
  asked,
  editing,
}: {
  asked: readonly Asked[];
  editing: Editing;
}) => (
  <div className="flex flex-col gap-2" role="alert">
    <p className="text-sm">
      {asked.length === 1
        ? "One line looks like a secret, and a setup never holds one."
        : `${asked.length} lines look like secrets, and a setup never holds one.`}{" "}
      <span className="text-muted">{`${SECRET_BELONGS}.`}</span>
    </p>
    <ul className="divide-line flex flex-col divide-y">
      {asked.map(({ kind, line, path, sure }) => (
        <li
          className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-sm"
          key={`${path} ${line}`}
        >
          <span className="min-w-0 flex-[1_1_14rem] wrap-anywhere">
            <span className="font-mono">{visible(homePath(path))}</span>
            {`, line ${line}: ${kind}`}
          </span>
          <FileLink id={editing.id} path={path}>
            Open it
          </FileLink>
          {sure ? null : (
            <button
              className={SMALL_ACTION}
              onClick={() => {
                const text = fileAt(editing.content.files, path)?.text ?? "";

                changeSet(editing, (edits) =>
                  saidFine(edits, path, text.split("\n")[line - 1] ?? "")
                );
              }}
              type="button"
            >
              It is not one
            </button>
          )}
        </li>
      ))}
    </ul>
  </div>
);

const nameWhyNot = (name: string, id: string, shelf: Shelf) => {
  const why = nameTrouble(name);

  if (why !== null) {
    return name === "" ? "Give it a name." : `${capital(why)}.`;
  }

  return shelf.sets.some((set) => set.id !== id && isSameName(set.name, name))
    ? "This hub has a setup with that name already."
    : undefined;
};

const proposed = ({ base, content, from }: Editing) =>
  isFirstVersion(from) ? "First version" : proposeWhat(base, content, nameOf);

const isNamed = ({ edits, id }: Editing) =>
  id === NEW_SET || edits.name !== null;

interface SaveProps {
  editing: Editing;
  newer: Newer | null;
  onClose: () => void;
  onSaved: (id: string, n: number) => void;
  /** The set as the hub has it, or null for a new one. */
  row: SetRow | null;
  shelf: Shelf;
}

const asTrouble = ({ kind, line, path }: Omit<Asked, "sure">) =>
  ({ line, path, why: `it looks like ${kind}` }) satisfies Trouble;

const wholeOf = ({ agents, files, name, skills, tools }: Content) => ({
  name,
  agents: [...agents],
  files: files.map((file) => ({ ...file })),
  skills: [...skills],
  tools: [...tools],
});

const useSave = ({ editing, onSaved, row, shelf }: SaveProps) => {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  const save = async (what: string) => {
    const { base, content, edits, from, id } = editing;
    const { name, ...set } = content;
    setPhase({ kind: "sending" });

    const outcome = await requestSave({
      set,
      what,
      from: from === null ? null : { id, n: from },
      had: base.files,
      name: isNamed(editing) ? name : null,
      notSecret: secretsFine(base, edits),
    });

    if (!outcome.ok) {
      setPhase({ kind: "refused", why: outcome.message });
      drafts.flush();

      if (outcome.signedOut) {
        markSignedOut();
      }

      return;
    }

    const { value } = outcome;

    if (value.kind === "newer") {
      setPhase({ kind: "idle" });
      saves.add(shelf, { id, name: row?.name ?? name, version: value.newest });
    } else if (value.kind === "secrets") {
      setPhase({ kind: "troubles", troubles: value.secrets.map(asTrouble) });
    } else if (value.kind === "troubles") {
      setPhase({ kind: "troubles", troubles: value.troubles });
    } else {
      const { version } = value;

      if (id === NEW_SET) {
        await setupsStore.refresh();
      }

      versions.put({ ...wholeOf(content), id: value.id, n: version.n });
      saves.add(shelf, { id: value.id, name: value.name, version });
      letGo(editing, value.id, version.n);
      onSaved(value.id, version.n);

      const at = router.getRoute();

      if (at.kind === "dotfiles" && at.set === NEW_SET) {
        router.navigate({ ...at, set: value.id });
      }
    }

    void refreshFiles();
  };

  return { phase, save };
};

interface FootProps {
  form: string;
  isSending: boolean;
  label: string;
  mayGo: boolean;
  onClose: () => void;
}

const Foot = ({ form, isSending, label, mayGo, onClose }: FootProps) => (
  <>
    <button
      aria-disabled={isSending}
      className={ACTION}
      onClick={() => {
        if (!isSending) {
          onClose();
        }
      }}
      type="button"
    >
      Not now
    </button>
    <button
      aria-busy={isSending}
      aria-disabled={isSending || !mayGo}
      className={PRIMARY}
      form={form}
      type="submit"
    >
      <BusyLabel busy={isSending} idle={label} working="Saving…" />
    </button>
  </>
);

interface NameFieldProps {
  editing: Editing;
  id: string;
  isSending: boolean;
  isShown: boolean;
  trouble: string | undefined;
}

const NameField = ({
  editing,
  id,
  isSending,
  isShown,
  trouble,
}: NameFieldProps) => {
  const { base, content } = editing;

  return (
    <Input
      hint="Everybody who may see this hub reads it."
      id={id}
      label="Name"
      onChange={(name) => {
        changeSet(editing, (all) => withName(base, all, name));
      }}
      placeholder="Everyday"
      problem={trouble}
      readOnly={isSending}
      shown={isShown || content.name !== base.name}
      value={content.name}
    />
  );
};

interface StopsProps {
  asked: readonly Asked[];
  editing: Editing;
  refusal: string | null;
  troubles: readonly Trouble[];
}

const Stops = ({ asked, editing, refusal, troubles }: StopsProps) => (
  <>
    {asked.length === 0 ? null : <Secrets asked={asked} editing={editing} />}
    {troubles.length === 0 ? null : (
      <Troubles id={editing.id} troubles={troubles} />
    )}
    {refusal === null ? null : (
      <p className="text-sm">
        <Refusal>{refusal}</Refusal>
      </p>
    )}
  </>
);

const useStops = (editing: Editing, phase: Phase, shelf: Shelf) => {
  const { base, content, edits, from, id } = editing;
  const asked = useMemo(() => secretsAsked(base, edits), [base, edits]);

  const own = useMemo(
    () =>
      setTroubles(content).filter(
        ({ line, path }) =>
          !asked.some((secret) => secret.line === line && secret.path === path)
      ),
    [asked, content]
  );

  const what = edits.what ?? proposed(editing);
  const whatWhy = whatTrouble(what);

  const nameWhy = isNamed(editing)
    ? nameWhyNot(content.name, id, shelf)
    : undefined;

  return {
    asked,
    nameWhy,
    what,
    isWell: [
      asked.length === 0,
      own.length === 0,
      whatWhy === null,
      nameWhy === undefined,
      isFirstVersion(from) || isEdited(edits),
    ].every(Boolean),
    troubles:
      phase.kind === "troubles" && own.length === 0 ? phase.troubles : own,
    refusal: phase.kind === "refused" ? phase.why : null,
    whatWhy: whatWhy === null ? undefined : `${capital(whatWhy)}.`,
  };
};

/** Asks what changed, says what stops the save, and saves. Nothing on a machine changes by it. */
export const SaveDialog = (props: SaveProps) => {
  const { editing, newer, onClose, row, shelf } = props;
  const { base, content, from, id } = editing;
  const form = useId();
  const [isShown, setIsShown] = useState(false);
  const { phase, save } = useSave(props);

  const { asked, isWell, nameWhy, refusal, troubles, what, whatWhy } = useStops(
    editing,
    phase,
    shelf
  );

  const isSending = phase.kind === "sending";
  const isBehind = newer?.isBehind === true;
  const mayGo = isWell && !isBehind;
  const [newest] = row?.versions ?? [];

  return (
    <DotDialog
      foot={
        <Foot
          form={form}
          isSending={isSending}
          label={`Save version ${(newest?.n ?? 0) + 1}`}
          mayGo={mayGo}
          onClose={onClose}
        />
      }
      isHeld={isSending}
      onClose={onClose}
      staysBeside
      title={
        id === NEW_SET
          ? "Save new files"
          : `Save the files of ${visible(row?.name ?? base.name)}`
      }
    >
      <form
        className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-4 pt-2"
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setIsShown(true);

          if (mayGo && !isSending) {
            void save(what);
          }
        }}
      >
        {isNamed(editing) ? (
          <NameField
            editing={editing}
            id={`${form}-name`}
            isSending={isSending}
            isShown={isShown}
            trouble={nameWhy}
          />
        ) : null}
        <Input
          hint="In the list of versions."
          id={`${form}-what`}
          label="What changed"
          onChange={(said) => {
            changeSet(editing, (all) => withWhat(all, said));
          }}
          placeholder={proposed(editing)}
          problem={whatWhy}
          readOnly={isSending}
          shown
          value={what}
        />
        {newer !== null && newest !== undefined && from !== null ? (
          <NewerNote
            from={from}
            hasFrom
            id={id}
            newer={newer}
            newest={newest}
          />
        ) : null}
        <Stops
          asked={asked}
          editing={editing}
          refusal={refusal}
          troubles={troubles}
        />
        <Changes isShut now={content} was={base} />
        {isFirstVersion(from) ? null : (
          <p className="text-muted text-xs">
            Machines keep the version they have, until you use this one there.
          </p>
        )}
      </form>
    </DotDialog>
  );
};
