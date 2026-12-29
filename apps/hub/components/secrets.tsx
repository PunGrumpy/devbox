"use client";

import { useRef, useState } from "react";

import {
  Ask,
  useAnchor,
  useFocusBack,
  useFocusNext,
} from "@/components/actions";
import { DocsLink } from "@/components/docs-link";
import {
  ACTION,
  BusyLabel,
  CardFoot,
  Panel,
  PRIMARY,
  QUIET_LINK,
} from "@/components/frame";
import { Help } from "@/components/help";
import { SeverityMark } from "@/components/mark";
import { SecretEditor, useRows } from "@/components/secret-editor";
import { requestSecret } from "@/lib/project-ops";
import { secretsFile } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { canSeal } from "@/lib/seal";
import { checkedRows, problemIn } from "@/lib/secret-rows";
import { markSignedOut } from "@/lib/store";
import { unwrittenStore } from "@/lib/unwritten";

type Saving =
  | { readonly phase: "idle" }
  | { readonly message: string; readonly phase: "refused" }
  | { readonly name: string; readonly phase: "sending" }
  | { readonly newest: string | null; readonly phase: "written" };

interface Typed {
  readonly id: number;
  readonly name: string;
  readonly value: string;
}

const newestOf = ({ releases }: Pick<Project, "releases">) =>
  releases.at(0)?.id ?? null;

const useSecrets = (project: Project) => {
  const rows = useRows();
  const [saving, setSaving] = useState<Saving>({ phase: "idle" });

  const send = async (name: string, value: string | null) => {
    setSaving({ name, phase: "sending" });

    const outcome = await requestSecret(project, name, value);

    if (outcome.ok) {
      if (value !== null) {
        unwrittenStore.wrote(project, name);
      }

      return true;
    }

    if (outcome.signedOut) {
      setSaving({ phase: "idle" });
      markSignedOut();
    } else {
      setSaving({
        message: `${name}: ${outcome.message}`,
        phase: "refused",
      });
    }

    return false;
  };

  const written = async (shows: (secrets: readonly string[]) => boolean) => {
    await projectsStore.until((projects) =>
      projects.some(
        ({ machine, name, secrets }) =>
          machine === project.machine && name === project.name && shows(secrets)
      )
    );
    setSaving({ newest: newestOf(project), phase: "written" });
  };

  const saveFrom = async (
    [row, ...rest]: readonly Typed[],
    done: readonly string[] = []
  ) => {
    if (row === undefined) {
      await written((secrets) => {
        const there = new Set(secrets);

        return done.every((name) => there.has(name));
      });

      return;
    }

    if (await send(row.name, row.value)) {
      rows.drop(row.id);
      await saveFrom(rest, [...done, row.name]);
    } else if (done.length > 0) {
      void projectsStore.refresh();
    }
  };

  return {
    remove: async (name: string) => {
      if (await send(name, null)) {
        await written((secrets) => !secrets.includes(name));
      }
    },
    reset: () => {
      setSaving({ phase: "idle" });
    },
    save: () => {
      const wanted = checkedRows(rows.rows, rows.typedIn);

      if (saving.phase === "sending") {
        return;
      }

      const [first] = rows.rows;

      if (wanted.length === 0 && first !== undefined) {
        rows.focus(first.id, "name");

        return;
      }

      rows.set(wanted);

      const bad = wanted.find((row) => problemIn(row) !== null);

      if (bad === undefined) {
        // WARNING: every value is read before the first request, since a page the person leaves takes its fields, and what is still in them, with it.
        void saveFrom(
          wanted.map(({ id, name }) => ({ id, name, value: rows.typedIn(id) }))
        );

        return;
      }

      setSaving({ phase: "idle" });
      rows.focus(bad.id, problemIn(bad) ?? "name");
    },
    rows,
    saving,
  };
};

interface SecretLineProps {
  control: ReturnType<typeof useSecrets> | null;
  machine: string;
  name: string;
}

const SecretLine = ({ control, machine, name }: SecretLineProps) => {
  const anchor = useAnchor();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const busy = control?.saving.phase === "sending";

  if (busy && confirming) {
    setConfirming(false);
  }

  useFocusNext(anchor.ref, confirming || removing);

  const cancel = () => {
    setConfirming(false);
  };

  const remove = async ({ remove: take }: ReturnType<typeof useSecrets>) => {
    setRemoving(true);
    await take(name);
    setRemoving(false);
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
      <span className="min-w-0 flex-1 basis-48 font-mono text-xs wrap-anywhere">
        {name}
      </span>
      {control === null ? null : (
        <span className="ml-auto flex items-center gap-4">
          <button
            aria-label={`Replace ${name}`}
            className={`${QUIET_LINK} cursor-pointer disabled:opacity-50`}
            disabled={
              busy || control.rows.rows.some((row) => row.name === name)
            }
            onClick={() => {
              control.rows.add(name);
            }}
            type="button"
          >
            Replace
          </button>
          <button
            aria-label={`Remove ${name}`}
            className={`${QUIET_LINK} cursor-pointer disabled:opacity-50`}
            disabled={busy}
            onClick={() => {
              setConfirming(!confirming);
            }}
            ref={anchor.attach}
            type="button"
          >
            Remove
          </button>
          <Ask
            anchor={anchor.element}
            confirmLabel="Remove"
            message={`Remove ${name} from ${machine}? Its next release goes without it, and nothing here can bring its value back.`}
            onCancel={cancel}
            onConfirm={() => {
              cancel();
              void remove(control);
            }}
            open={confirming}
            sending={busy}
          />
        </span>
      )}
    </li>
  );
};

const ByHand = ({ project }: { project: Project }) => (
  <span className="wrap-anywhere">
    {canSeal()
      ? `A person on ${project.machine} writes them in `
      : `A browser seals a secret only on a page it got over HTTPS. Open this one there, or write them on ${project.machine} in `}
    <code className="text-fg font-mono text-xs">{secretsFile(project)}</code>.
    The hub is told their names, never a value.
  </span>
);

interface NoteProps {
  open: boolean;
  project: Project;
  saving: Saving;
}

const Note = ({ open, project, saving }: NoteProps) => {
  if (saving.phase === "refused") {
    return (
      <span className="text-fg flex items-start gap-2" role="alert">
        <SeverityMark severity="urgent" />
        <span className="min-w-0 wrap-anywhere">{saving.message}</span>
      </span>
    );
  }

  if (saving.phase === "sending") {
    return (
      <output className="wrap-anywhere">{`Writing ${saving.name}.`}</output>
    );
  }

  if (open) {
    return "Paste a whole .env into any field to fill the rows.";
  }

  if (saving.phase === "written" && saving.newest === newestOf(project)) {
    return (
      <output className="text-fg">
        Saved. The next release uses it, so deploy when you are ready.
      </output>
    );
  }

  return (
    <span className="wrap-anywhere">
      {`Your browser seals each value for ${project.machine}, which keeps it out of the hub's storage, logs and traffic. No page shows it again. `}
      <DocsLink to="projects.md#give-it-secrets">What that covers</DocsLink>
    </span>
  );
};

interface WritableProps {
  /** Whether its machine lets the hub write them now, which it may do again soon. */
  allowed: boolean;
  onDeploy: (() => void) | null;
  project: Project;
}

const Names = ({
  control,
  project: { machine, secrets },
}: {
  control: ReturnType<typeof useSecrets> | null;
  project: Project;
}) =>
  secrets.length === 0 ? null : (
    <ul className="divide-line flex flex-col divide-y">
      {secrets.map((name) => (
        <SecretLine
          control={control}
          key={name}
          machine={machine}
          name={name}
        />
      ))}
    </ul>
  );

const None = ({
  project: { secrets, unreadLines },
}: Pick<WritableProps, "project">) =>
  secrets.length === 0 && unreadLines === undefined ? (
    <p className="text-muted p-4 text-sm">None set.</p>
  ) : null;

const Trouble = ({ project }: Pick<WritableProps, "project">) =>
  project.unreadLines === undefined ? null : (
    <Help
      file={secretsFile(project)}
      kind="unread-lines"
      lines={project.unreadLines}
      machine={project.machine}
    />
  );

const countOf = ({ secrets, unreadLines }: Project) =>
  unreadLines === undefined ? String(secrets.length) : `${secrets.length} read`;

const Readable = ({ project }: Pick<WritableProps, "project">) => (
  <Panel
    flush
    foot={<CardFoot note={<ByHand project={project} />} />}
    meta={countOf(project)}
    title="Secrets"
  >
    <Trouble project={project} />
    <Names control={null} project={project} />
    <None project={project} />
  </Panel>
);

const Writable = ({ allowed, onDeploy, project }: WritableProps) => {
  const control = useSecrets(project);
  const add = useRef<HTMLButtonElement>(null);
  const { reset, rows, save, saving } = control;
  const open = rows.rows.length > 0;
  const busy = saving.phase === "sending";

  const written =
    saving.phase === "written" && saving.newest === newestOf(project);

  const offered = written && !open && onDeploy !== null;

  useFocusBack(busy);
  useFocusNext(add, open || busy);

  if (!allowed && !open) {
    return <Readable project={project} />;
  }

  return (
    <Panel
      flush
      foot={
        <CardFoot note={<Note open={open} project={project} saving={saving} />}>
          <button
            className={ACTION}
            disabled={busy}
            onClick={() => {
              if (open) {
                rows.clear();
                reset();
              } else {
                rows.add();
              }
            }}
            ref={add}
            type="button"
          >
            {open ? "Cancel" : "Add secrets"}
          </button>
          {open ? (
            <button
              aria-busy={busy}
              className={PRIMARY}
              disabled={busy || !allowed}
              onClick={save}
              type="button"
            >
              <BusyLabel busy={busy} idle="Save" working="Saving…" />
            </button>
          ) : null}
          {offered ? (
            <button className={PRIMARY} onClick={onDeploy} type="button">
              Deploy
            </button>
          ) : null}
        </CardFoot>
      }
      meta={countOf(project)}
      title="Secrets"
    >
      <Trouble project={project} />
      <Names control={allowed ? control : null} project={project} />
      {open ? <SecretEditor busy={busy} rows={rows} /> : null}
      {open ? null : <None project={project} />}
    </Panel>
  );
};

/**
 * The names of a project's secrets. Where its machine lets the hub write them, each can be replaced
 * or removed, and new ones typed or pasted as a whole `.env`. The browser seals every value before
 * it is sent, and they go one after another, since each is a request of its own. The first one the machine
 * does not take stays in its row, with those after it. Lines of the file its machine cannot read come
 * before the names.
 */
export const Secrets = (props: WritableProps) =>
  canSeal() ? <Writable {...props} /> : <Readable project={props.project} />;
