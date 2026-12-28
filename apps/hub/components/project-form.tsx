"use client";

import { useId, useRef, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";

import { useFocusBack } from "@/components/actions";
import { ActionRow, ARRIVE, Input } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  CARD,
  Choice,
  EmptyCard,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { OpsNote } from "@/components/host";
import { MachineSelect } from "@/components/machine-select";
import { Refusal, SeverityMark } from "@/components/mark";
import { useDraft, useTyping } from "@/components/project-draft";
import { FactField, FactRow, FactRows } from "@/components/project-facts";
import { useSend } from "@/components/project-send";
import type { Sending } from "@/components/project-send";
import { RepoStatus } from "@/components/repo-look";
import type { Look } from "@/components/repo-look";
import { SecretEditor, useRows } from "@/components/secret-editor";
import type { Rows } from "@/components/secret-editor";
import { Notice } from "@/components/tab-parts";
import { withheldOf } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import { carry, createMemory, useKeep } from "@/lib/kept";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { FOLLOWS, HTTPS, SPEC_PLACES, specOf } from "@/lib/project-spec";
import type { SpecDraft, SpecPlace } from "@/lib/project-spec";
import { secretsFile } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { namesRepo, sshOf } from "@/lib/repo";
import { canSeal } from "@/lib/seal";
import { FEW_SECRETS } from "@/lib/secret-rows";

const DOCS =
  "https://github.com/PunGrumpy/devbox/blob/main/docs/projects.md#get-a-machine-ready";

const takesProjects = (machine: Machine) =>
  withheldOf(machine, ["project"]) === null;

const takesSecrets = (machine: Machine | null) =>
  canSeal() &&
  machine !== null &&
  withheldOf(machine, ["project-secret"]) === null;

const takesAll = (machine: Machine, rows: Rows) =>
  takesProjects(machine) && (!rows.holds || takesSecrets(machine));

const LINK = `${UNDERLINED_LINK} cursor-pointer`;

interface NoteProps {
  held: boolean;
  machine: string;
  project: Project | null;
  sending: Sending;
}

const changeNote = ({ deployment: { live }, releases }: Project) => {
  const last = releases.at(0);

  return live !== null && last?.outcome === "failed"
    ? `It was last set to this in release ${last.id}, which failed. Visitors keep release ${live} until a change passes its check.`
    : "A change is a release of its own. Visitors keep what they have until it passes its check.";
};

const Note = ({ held, machine, project, sending }: NoteProps) => {
  switch (sending.phase) {
    case "failed": {
      return (
        <span className="text-fg flex items-start gap-2" role="alert">
          <SeverityMark severity="urgent" />
          <span className="min-w-0 wrap-anywhere">{sending.message}</span>
        </span>
      );
    }

    case "taken": {
      return (
        <output className="wrap-anywhere">
          {`${machine} took it as release ${sending.release}. Projects shows it once ${machine} reports it.`}
        </output>
      );
    }

    case "writing": {
      return (
        <output className="wrap-anywhere">
          {`${machine} has it. Writing its secrets…`}
        </output>
      );
    }

    case "idle":
    case "sending": {
      break;
    }

    default: {
      return sending satisfies never;
    }
  }

  if (held) {
    return "A deploy is on its way. A change can start once it ends.";
  }

  return project === null ? null : (
    <span className="wrap-anywhere">{changeNote(project)}</span>
  );
};

interface ProjectFormProps {
  hub: DaemonHub | null;
  machines: readonly Machine[];
  /** The machine a new project starts on, when the page that led here named one. */
  on?: string;
  /** The project to change, or null for a new one. */
  project: Project | null;
  projects: readonly Project[];
}

const typedSecrets = carry(createMemory<boolean>(), "had", z.boolean());

const HAD_SECRETS = "secrets";

const useLostSecrets = (holds: boolean) => {
  const [lost, setLost] = useState(
    () => typedSecrets.read(HAD_SECRETS) ?? false
  );

  const letGo = useKeep(typedSecrets, HAD_SECRETS, lost || holds);

  return {
    took: () => {
      setLost(false);
      letGo();
    },
    lost,
  };
};

const Moved = ({ name, onAgain }: { name: string; onAgain: () => void }) => (
  <Notice>
    <p className="text-sm wrap-anywhere" role="alert">
      {`${name} was changed since you opened this. Sending it now would undo that. `}
      <button
        className={`${UNDERLINED_LINK} cursor-pointer`}
        onClick={onAgain}
        type="button"
      >
        Start again from that
      </button>
    </p>
  </Notice>
);

interface PartProps {
  change: (over: Partial<SpecDraft>) => void;
  draft: SpecDraft;
  idOf: (place: SpecPlace) => string;
  isNew: boolean;
  problems: ReadonlyMap<string, string>;
  sent: ReadonlyMap<string, string>;
}

interface SourceProps extends PartProps {
  look: Look;
  onSource: (source: SpecDraft["source"]) => void;
  opened: boolean;
  tried: boolean;
  typedUrl: string;
}

const Source = ({
  change,
  draft,
  idOf,
  isNew,
  look,
  onSource,
  opened,
  problems,
  tried,
  typedUrl,
}: SourceProps) => {
  const other = draft.source === "repo" ? "image" : "repo";

  const swap =
    isNew && opened && draft.source === "repo" ? null : (
      <button
        className={LINK}
        onClick={() => {
          onSource(other);
        }}
        type="button"
      >
        {`Use ${other === "image" ? "an image" : "a repo"} instead`}
      </button>
    );

  return draft.source === "image" ? (
    <Input
      hint={<p>It has to be public. {swap}</p>}
      id={idOf("image")}
      label="Image"
      onChange={(image) => {
        change({ image });
      }}
      placeholder="ghcr.io/example/web:1"
      problem={problems.get("image")}
      shown={tried || draft.image.trim() !== ""}
      value={draft.image}
    />
  ) : (
    <Input
      hint={
        <>
          <output className="block">
            {isNew ? (
              <RepoStatus
                look={look}
                onPrivate={() => {
                  change({ url: sshOf(draft.url) });
                  document
                    .querySelector<HTMLElement>(`#${CSS.escape(idOf("url"))}`)
                    ?.focus();
                }}
                url={draft.url}
              />
            ) : (
              "It needs a Dockerfile at its root."
            )}
          </output>
          {swap === null ? null : <p>{swap}</p>}
        </>
      }
      id={idOf("url")}
      label="Repo"
      onChange={(url) => {
        change({ url });
      }}
      placeholder="https://github.com/example/web"
      problem={problems.get("url")}
      shown={
        tried || namesRepo(draft.url) || (opened && typedUrl.trim() !== "")
      }
      value={typedUrl}
    />
  );
};

interface DomainProps extends PartProps {
  machine: string;
  tried: boolean;
}

const Domain = ({
  change,
  draft,
  idOf,
  isNew,
  machine,
  problems,
  sent,
  tried,
}: DomainProps) => (
  <Input
    hint={`Point its DNS at ${machine} first.`}
    id={idOf("domains")}
    label={isNew ? "Domain" : "Domains, one on each line"}
    lines={isNew ? undefined : 2}
    onChange={(domains) => {
      change({ domains });
    }}
    placeholder="app.example.com"
    problem={problems.get("domains")}
    sent={sent.get("domains")}
    shown={tried}
    value={draft.domains}
  />
);

interface FactsProps extends PartProps {
  chosen: string;
  hub: DaemonHub | null;
  machine: Machine | null;
  machines: readonly Machine[];
  onMachine: (name: string) => void;
  guessed: boolean;
}

const Facts = ({
  change,
  chosen,
  draft,
  guessed,
  hub,
  idOf,
  isNew,
  machine,
  machines,
  onMachine,
  problems,
  sent,
}: FactsProps) => {
  const fieldOf = (
    place: Exclude<SpecPlace, "data" | "domains" | "image" | "url">
  ) => ({
    id: idOf(place),
    onChange: (value: string) => {
      change({ [place]: value });
    },
    open: !isNew,
    problem: problems.get(place),
    sent: sent.get(place),
    value: draft[place],
  });

  return (
    <div className="flex flex-col gap-4">
      <FactRows>
        {isNew ? (
          <FactField {...fieldOf("name")} label="Name" placeholder="web" />
        ) : (
          <FactRow label={<span className="text-muted">Name</span>}>
            <span className="min-w-0 font-mono wrap-anywhere">
              {draft.name}
            </span>
          </FactRow>
        )}
        {draft.source === "image" ? null : (
          <FactField {...fieldOf("branch")} label="Branch" placeholder="main" />
        )}
        <FactField
          {...fieldOf("port")}
          label="Port"
          note={guessed ? "A guess. Your app gets it in PORT." : undefined}
          placeholder="3000"
        />
        <FactField
          {...fieldOf("health")}
          label="Checked at"
          note="Has to answer within 60 seconds."
          placeholder="/"
        />
        <FactRow label={<span className="text-muted">Machine</span>}>
          {isNew ? (
            <MachineSelect
              machines={machines}
              onChoose={onMachine}
              value={machine?.name ?? ""}
            />
          ) : (
            <span className="min-w-0 wrap-anywhere">
              {machine?.name ?? "Not on this hub"}
            </span>
          )}
        </FactRow>
      </FactRows>
      {machine === null ? (
        <p className="text-sm leading-normal">
          <Refusal>
            {isNew
              ? `${chosen} is not on this hub now. Pick another machine.`
              : `${chosen} is not on this hub now, so no change can reach it.`}
          </Refusal>
        </p>
      ) : null}
      {machine === null || takesProjects(machine) ? null : (
        <Notice>
          <OpsNote hub={hub} machine={machine} ops={["project"]} />
        </Notice>
      )}
    </div>
  );
};

interface NamedProps {
  busy: boolean;
  hub: DaemonHub | null;
  machine: Machine | null;
  name: string;
  named: readonly string[];
  rows: Rows;
}

const NewSecrets = ({ busy, hub, machine, name, named, rows }: NamedProps) => {
  const left = named.slice(FEW_SECRETS);
  const takes = takesSecrets(machine);

  if (takes || rows.holds) {
    const there = new Set(rows.rows.map((row) => row.name));
    const hidden = left.filter((each) => !there.has(each));

    return rows.rows.length === 0 ? null : (
      <section className="flex flex-col gap-2">
        <h2 className="text-muted text-sm">Secrets</h2>
        <div className={CARD}>
          <SecretEditor busy={busy} rows={rows} />
        </div>
        {takes || machine === null ? null : (
          <>
            <p className="text-sm leading-normal">
              <Refusal>
                {`${machine.name} cannot take these now. Take them off, or pick a machine that can.`}
              </Refusal>
            </p>
            <OpsNote hub={hub} machine={machine} ops={["project-secret"]} />
          </>
        )}
        <p className="text-muted text-xs leading-normal">
          Empty ones are left out.{" "}
          {hidden.length === 0 ? null : (
            <button
              className={LINK}
              onClick={() => {
                rows.more(hidden);
              }}
              type="button"
            >
              {`Show ${hidden.length} more the repo names`}
            </button>
          )}
        </p>
      </section>
    );
  }

  const first = named.slice(0, FEW_SECRETS).join(", ");
  const more = left.length === 0 ? "" : ` and ${left.length} more`;

  return named.length === 0 ? null : (
    <p className="text-muted text-sm leading-normal wrap-anywhere">
      {`Its example env file names ${first}${more}. Write what it needs in `}
      <code className="text-fg font-mono text-xs">{secretsFile({ name })}</code>
      {` on ${machine?.name ?? "the machine"} first.`}
    </p>
  );
};

interface MoreProps extends PartProps {
  onSecrets: (() => void) | null;
}

const More = ({
  change,
  draft,
  idOf,
  isNew,
  onSecrets,
  problems,
  sent,
}: MoreProps) => (
  <details
    className="border-line border-t pt-3"
    open={!isNew || problems.has("data") || undefined}
  >
    <summary className="text-muted hover:text-fg w-fit cursor-pointer py-2 text-sm">
      More settings
    </summary>
    <div className="flex flex-col gap-6 pt-3">
      {draft.source === "image" ? null : (
        <div className="flex flex-col gap-2">
          <span className="text-muted text-sm">Deploys</span>
          <div className="flex">
            <Choice
              className="text-sm"
              label="Deploys"
              onChoose={(follow) => {
                change({ follow });
              }}
              options={FOLLOWS}
              value={draft.follow}
            />
          </div>
          <p className="text-muted text-xs leading-normal wrap-anywhere">
            {draft.follow === "push"
              ? `Whoever can push to ${draft.branch.trim() || "the branch"} puts code on your domain.`
              : "A push changes nothing until you deploy."}
          </p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-sm">Certificate</span>
        <div className="flex">
          <Choice
            className="text-sm"
            label="Certificate"
            onChoose={(https) => {
              change({ https });
            }}
            options={HTTPS}
            value={draft.https}
          />
        </div>
        <p className="text-muted text-xs leading-normal">
          {draft.https === "on"
            ? "The machine gets one and renews it. It needs ports 80 and 443 open."
            : "For a machine behind another proxy, which has the certificates."}
        </p>
      </div>
      <Input
        hint="A release starts with new files, except in these. Keep a database under Databases."
        id={idOf("data")}
        label="Folders to keep, one on each line"
        lines={2}
        onChange={(data) => {
          change({ data });
        }}
        placeholder="/app/data"
        problem={problems.get("data")}
        sent={sent.get("data")}
        shown
        value={draft.data}
      />
      {onSecrets === null ? null : (
        <button
          className={`${ACTION} self-start`}
          onClick={onSecrets}
          type="button"
        >
          Add secrets
        </button>
      )}
    </div>
  </details>
);

interface SendProps extends Omit<NoteProps, "held"> {
  act: RefObject<HTMLButtonElement | null>;
  blocked: boolean;
  busy: boolean;
}

const Send = ({ act, blocked, busy, project, ...rest }: SendProps) => {
  const held = !busy && project !== null && project.deployment.next !== null;
  const isTaken = rest.sending.phase === "taken";

  useFocusBack(held);

  return (
    <ActionRow note={<Note {...rest} held={held} project={project} />}>
      <button
        aria-busy={busy}
        className={PRIMARY}
        disabled={blocked || held || isTaken}
        ref={act}
        type="submit"
      >
        <BusyLabel
          busy={busy}
          idle={project === null ? "Deploy" : "Change and deploy"}
          working="Asking…"
        />
      </button>
    </ActionRow>
  );
};

const startsOn = (machines: readonly Machine[], on = "") =>
  (machineNamed(machines, on) ?? machines.find(takesProjects) ?? machines.at(0))
    ?.name ?? "";

const Form = ({ hub, machines, on, project, projects }: ProjectFormProps) => {
  const base = useId();
  const isNew = project === null;

  const typing = useTyping(project, () => startsOn(machines, on));
  const { machine: chosen, moved, onAgain, onChoose } = typing;
  const rows = useRows();
  const secrets = useLostSecrets(rows.holds);
  const act = useRef<HTMLButtonElement>(null);
  const [tried, setTried] = useState(false);

  const { busy, resting, send, sending } = useSend({
    onSend: typing.sends,
    onTaken: () => {
      typing.took();
      secrets.took();
    },
  });

  const {
    draft,
    edit,
    holdName,
    look,
    open,
    opened,
    problems,
    said,
    sent,
    typedUrl,
  } = useDraft({
    machine: chosen,
    offer: rows.offer,
    project,
    projects,
    resting,
    typing,
  });

  const machine = machines.find(({ name }) => name === chosen) ?? null;
  const spec = specOf(draft);
  const idOf = (place: SpecPlace) => `${base}-${place}`;

  const goTo = (place: SpecPlace) => {
    document.querySelector<HTMLElement>(`#${CSS.escape(idOf(place))}`)?.focus();
  };

  const submit = () => {
    if (!resting || look.reading) {
      return;
    }

    if (!opened && !problems.has(draft.source === "image" ? "image" : "url")) {
      open();

      return;
    }

    const first = SPEC_PLACES.find((place) => problems.has(place));

    if (first !== undefined) {
      flushSync(() => {
        setTried(true);
      });
      goTo(first);

      return;
    }

    const filled = opened ? rows.filled() : null;

    if (filled !== null) {
      holdName();
      void send(chosen, spec, filled);
    }
  };

  const part = { change: edit, draft, idOf, isNew, problems, sent };

  return (
    <form
      className="@container flex max-w-(--measure) flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Source
        {...part}
        look={look}
        onSource={(source) => {
          flushSync(() => {
            edit({ source });
          });
          goTo(source === "image" ? "image" : "url");
        }}
        opened={opened}
        tried={tried}
        typedUrl={typedUrl}
      />
      {opened ? (
        <div className={`flex flex-col gap-6 ${isNew ? ARRIVE : ""}`}>
          <Domain {...part} machine={chosen} tried={tried} />
          <Facts
            {...part}
            chosen={chosen}
            guessed={isNew && (said === null || said.port === null)}
            hub={hub}
            machine={machine}
            machines={machines}
            onMachine={onChoose}
          />
          {secrets.lost ? (
            <p className="text-muted text-sm leading-normal">
              The page never keeps secrets, so add the ones you typed here
              again.
            </p>
          ) : null}
          {isNew ? (
            <NewSecrets
              busy={busy}
              hub={hub}
              machine={machine}
              name={spec.name}
              named={said?.env ?? []}
              rows={rows}
            />
          ) : null}
          <More
            {...part}
            onSecrets={
              isNew && rows.rows.length === 0 && takesSecrets(machine)
                ? () => {
                    rows.add();
                  }
                : null
            }
          />
          {moved ? (
            <Moved
              name={draft.name}
              onAgain={() => {
                flushSync(onAgain);
                act.current?.focus();
              }}
            />
          ) : null}
          <Send
            act={act}
            blocked={
              moved ||
              look.reading ||
              machine === null ||
              !takesAll(machine, rows)
            }
            busy={busy}
            machine={chosen}
            project={project}
            sending={sending}
          />
        </div>
      ) : null}
    </form>
  );
};

/**
 * Setting a project up, or changing one that is there: what a machine runs, how to tell that it is
 * up and where visitors reach it. Either is a release, and the page goes on to follow it.
 */
export const ProjectForm = ({
  machines,
  project,
  ...rest
}: ProjectFormProps) => {
  const able = machines.filter(({ host }) => host !== undefined);

  return project === null && able.length === 0 ? (
    <EmptyCard>
      No machine here can run a project yet. One needs devboxd, git and Docker.{" "}
      <a
        className={UNDERLINED_LINK}
        href={DOCS}
        rel="noreferrer"
        target="_blank"
      >
        Get a machine ready
      </a>
    </EmptyCard>
  ) : (
    <Form {...rest} machines={able} project={project} />
  );
};
