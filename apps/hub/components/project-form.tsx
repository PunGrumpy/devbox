"use client";

import { useId, useState } from "react";

import { ActionRow, Input, Step } from "@/components/form";
import {
  BusyLabel,
  Choice,
  EmptyCard,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { OpsNote } from "@/components/host";
import { SeverityMark, StateMark } from "@/components/mark";
import { Select } from "@/components/select";
import { Notice, TOOL_SELECT } from "@/components/tab-parts";
import { withheldOf } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { requestProject } from "@/lib/project-ops";
import {
  draftOf,
  EMPTY_SPEC,
  HTTPS,
  SOURCES,
  SPEC_PLACES,
  SPEC_STEPS,
  specOf,
  specProblems,
} from "@/lib/project-spec";
import type { SpecDraft } from "@/lib/project-spec";
import { hasRelease, isProject, secretsFile } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { router } from "@/lib/route";
import { markSignedOut } from "@/lib/store";

const DOCS =
  "https://github.com/PunGrumpy/devbox/blob/main/docs/projects.md#get-a-machine-ready";

const takesProjects = (machine: Machine) =>
  withheldOf(machine, ["project"]) === null;

type Sending =
  | { readonly phase: "failed"; readonly message: string }
  | { readonly phase: "idle" }
  | { readonly phase: "sending" }
  | { readonly phase: "taken"; readonly release: string };

interface FieldsProps {
  change: (over: Partial<SpecDraft>) => void;
  draft: SpecDraft;
  idOf: (place: string) => string;
  problems: ReadonlyMap<string, string>;
  tried: boolean;
}

const Source = ({ change, draft, idOf, problems, tried }: FieldsProps) => (
  <>
    <div className="flex">
      <Choice
        className="text-sm"
        label="Source"
        onChoose={(source) => {
          change({ source });
        }}
        options={SOURCES}
        value={draft.source}
      />
    </div>
    {draft.source === "image" ? (
      <Input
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
      <div className="grid grid-cols-1 gap-x-3 gap-y-1 @lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Input
          id={idOf("url")}
          label="Repo"
          onChange={(url) => {
            change({ url });
          }}
          placeholder="https://github.com/example/web"
          problem={problems.get("url")}
          shown={tried || draft.url.trim() !== ""}
          value={draft.url}
        />
        <Input
          id={idOf("branch")}
          label="Branch"
          onChange={(branch) => {
            change({ branch });
          }}
          placeholder="main"
          problem={problems.get("branch")}
          shown={tried || draft.branch.trim() !== ""}
          value={draft.branch}
        />
      </div>
    )}
    <p className="text-muted -mt-2 text-xs leading-normal">
      {draft.source === "image"
        ? "It has to be public. Deploy takes it as its registry has it then."
        : "It has to be public, with a Dockerfile at its root. Deploy takes the branch's newest commit."}
    </p>
  </>
);

const Up = ({ change, draft, idOf, problems, tried }: FieldsProps) => (
  <>
    <div className="grid grid-cols-1 gap-x-3 gap-y-1 @lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Input
        id={idOf("port")}
        label="Port its container listens on"
        onChange={(port) => {
          change({ port });
        }}
        placeholder="3000"
        problem={problems.get("port")}
        shown={tried || draft.port.trim() !== ""}
        value={draft.port}
      />
      <Input
        id={idOf("health")}
        label="Path that answers once it is up"
        onChange={(health) => {
          change({ health });
        }}
        placeholder="/healthz"
        problem={problems.get("health")}
        shown={tried || draft.health.trim() !== ""}
        value={draft.health}
      />
    </div>
    <p className="text-muted -mt-2 text-xs leading-normal">
      The container gets the port in PORT. A release has 60 seconds to answer
      there, or it gets no visitors.
    </p>
  </>
);

const Reach = ({ change, draft, idOf, problems, tried }: FieldsProps) => (
  <>
    <Input
      id={idOf("domains")}
      label="Domains, one on each line"
      lines={3}
      onChange={(domains) => {
        change({ domains });
      }}
      placeholder="app.example.com"
      problem={problems.get("domains")}
      shown={tried || draft.domains.trim() !== ""}
      value={draft.domains}
    />
    <div className="flex">
      <Choice
        className="text-sm"
        label="HTTPS"
        onChoose={(https) => {
          change({ https });
        }}
        options={HTTPS}
        value={draft.https}
      />
    </div>
    <p className="text-muted text-xs leading-normal">
      {draft.https === "on"
        ? "Point each at the machine first, with ports 80 and 443 open. It gets a certificate for each, and renews it."
        : "For a machine behind another proxy, which has the certificates."}
    </p>
  </>
);

interface WhereProps extends FieldsProps {
  hub: DaemonHub | null;
  machine: Machine | null;
  machines: readonly Machine[];
  onMachine: (name: string) => void;
  there: boolean;
}

const Where = ({
  change,
  draft,
  hub,
  idOf,
  machine,
  machines,
  onMachine,
  problems,
  there,
  tried,
}: WhereProps) => (
  <>
    {there ? (
      <p className="text-sm wrap-anywhere">
        {`${draft.name} on ${machine?.name ?? "a machine this hub does not list"}`}
      </p>
    ) : (
      <>
        <div className="flex">
          <Select
            className={TOOL_SELECT}
            label="Machine"
            labelShown={false}
            onChoose={onMachine}
            options={machines.map((each) => ({
              label: each.name,
              mark: <StateMark state={each.state} />,
              value: each.name,
            }))}
            value={machine?.name ?? ""}
          />
        </div>
        <Input
          id={idOf("name")}
          label="Name"
          onChange={(name) => {
            change({ name });
          }}
          placeholder="web"
          problem={problems.get("name")}
          shown={tried || draft.name.trim() !== ""}
          value={draft.name}
        />
      </>
    )}
    {machine === null || takesProjects(machine) ? null : (
      <Notice>
        <OpsNote hub={hub} machine={machine} ops={["project"]} />
      </Notice>
    )}
  </>
);

interface NoteProps {
  machine: string;
  name: string;
  held: boolean;
  project: Project | null;
  sending: Sending;
}

const changeNote = ({ deployment: { live }, releases }: Project) => {
  const last = releases.at(0);

  return live !== null && last?.outcome === "failed"
    ? `It was last set to this in release ${last.id}, which failed. Visitors keep release ${live} until a change passes its check.`
    : "A change is a release of its own. Visitors keep what they have until it passes its check.";
};

const Note = ({ held, machine, name, project, sending }: NoteProps) => {
  if (sending.phase === "failed") {
    return (
      <span className="text-fg flex items-start gap-2" role="alert">
        <SeverityMark severity="urgent" />
        <span className="min-w-0 wrap-anywhere">{sending.message}</span>
      </span>
    );
  }

  if (sending.phase === "taken") {
    return (
      <output className="wrap-anywhere">
        {`${machine} took it as release ${sending.release}. Projects shows it once ${machine} reports it.`}
      </output>
    );
  }

  if (held) {
    return "A deploy is on its way. A change can start once it ends.";
  }

  return (
    <span className="wrap-anywhere">
      {project === null
        ? `Its secrets go in ${secretsFile({ name: name === "" ? "<name>" : name })} on the machine, never here.`
        : changeNote(project)}
    </span>
  );
};

interface ProjectFormProps {
  hub: DaemonHub | null;
  machines: readonly Machine[];
  /** The project to change, or null for a new one. */
  project: Project | null;
  projects: readonly Project[];
}

const TAKEN_NAME =
  "That machine has a project of this name already. Change that one, or pick another name.";

const Form = ({ hub, machines, project, projects }: ProjectFormProps) => {
  const base = useId();

  const [chosen, setChosen] = useState(
    project?.machine ??
      (machines.find(takesProjects) ?? machines.at(0))?.name ??
      ""
  );

  const [draft, setDraft] = useState<SpecDraft>(
    project === null ? EMPTY_SPEC : draftOf(project)
  );

  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState<Sending>({ phase: "idle" });
  const machine = machines.find(({ name }) => name === chosen) ?? null;
  const problems = specProblems(draft);
  const spec = specOf(draft);

  if (
    project === null &&
    !problems.has("name") &&
    projects.some((each) =>
      isProject(each, { machine: chosen, name: spec.name })
    )
  ) {
    problems.set("name", TAKEN_NAME);
  }

  const idOf = (place: string) => `${base}-${place}`;

  const change = (over: Partial<SpecDraft>) => {
    setDraft((before) => ({ ...before, ...over }));
  };

  const send = async () => {
    setSending({ phase: "sending" });

    const named = { machine: chosen, name: spec.name };

    const outcome = await requestProject(chosen, spec);

    if (!outcome.ok) {
      if (outcome.signedOut) {
        markSignedOut();
      }

      setSending({ message: outcome.message, phase: "failed" });

      return;
    }

    const release = outcome.value;

    if (await projectsStore.until(hasRelease(named, release))) {
      router.navigate({ kind: "project", ...named });
    } else {
      setSending({ phase: "taken", release });
    }
  };

  const submit = () => {
    if (sending.phase === "sending") {
      return;
    }

    const first = SPEC_PLACES.find((place) => problems.has(place));

    if (first === undefined) {
      void send();

      return;
    }

    setTried(true);
    document.querySelector<HTMLElement>(`#${CSS.escape(idOf(first))}`)?.focus();
  };

  const fields = { change, draft, idOf, problems, tried };

  const parts = [
    <Where
      {...fields}
      hub={hub}
      key="where"
      machine={machine}
      machines={machines}
      onMachine={setChosen}
      there={project !== null}
    />,
    <Source {...fields} key="source" />,
    <Up {...fields} key="up" />,
    <Reach {...fields} key="reach" />,
  ];

  const busy = sending.phase === "sending";
  const held = !busy && project !== null && project.deployment.next !== null;

  return (
    <form
      className="@container flex max-w-(--measure) flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <ol className="flex flex-col gap-8">
        {parts.map((part, index) => (
          <Step
            heading="h2"
            key={part.key}
            number={index + 1}
            title={SPEC_STEPS[index] ?? ""}
          >
            {part}
          </Step>
        ))}
      </ol>
      <ActionRow
        note={
          <Note
            held={held}
            machine={chosen}
            name={spec.name}
            project={project}
            sending={sending}
          />
        }
      >
        <button
          aria-busy={busy}
          className={PRIMARY}
          disabled={held || machine === null || !takesProjects(machine)}
          type="submit"
        >
          <BusyLabel
            busy={busy}
            idle={project === null ? "Set up and deploy" : "Change and deploy"}
            working="Asking…"
          />
        </button>
      </ActionRow>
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
