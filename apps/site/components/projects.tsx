import { Feature, More } from "@/components/feature";
import { Chip, Dot, Panel, Tick } from "@/components/hub";
import { Card, Section } from "@/components/layout";
import { DEPLOY_STEPS, doc } from "@/lib/content";

const FAILED_AT = 2;

const saidOf = (index: number) => {
  if (index < FAILED_AT) {
    return "Done";
  }

  return index === FAILED_AT ? "Failed here" : "Not reached";
};

const barOf = (index: number) => {
  if (index < FAILED_AT) {
    return "bg-fg";
  }

  return index === FAILED_AT ? "bg-(--state-bad)" : "bg-line";
};

const FailedMock = () => (
  <Panel className="p-4">
    <p className="font-medium">
      Release 3 failed{" "}
      <span className="text-muted font-normal">you, 1h ago</span>
    </p>
    <ol className="mt-4 grid gap-3 md:grid-cols-5">
      {DEPLOY_STEPS.map(({ does, name }, index) => (
        <li className="flex min-w-0 flex-col gap-1" key={name}>
          <span className={`mb-1 h-0.5 rounded-full ${barOf(index)}`} />
          <span className="flex justify-between gap-1 md:flex-col">
            <span className={index > FAILED_AT ? "text-muted" : "font-medium"}>
              {name}
            </span>
            <span
              className={`flex items-center gap-1 whitespace-nowrap ${index === FAILED_AT ? "" : "text-muted"}`}
            >
              {index < FAILED_AT ? <Tick /> : null}
              {index === FAILED_AT ? <Dot severity="bad" /> : null}
              {saidOf(index)}
            </span>
          </span>
          <span className="text-muted hidden text-xs xl:block">{does}</span>
        </li>
      ))}
    </ol>
    <p className="mt-4">
      Release 3 did not pass its check. /healthz answered 503 for 60 seconds.
    </p>
    <p className="text-muted mt-1">Visitors still get release 2, as before.</p>
  </Panel>
);

const ASKED = [
  { said: "failed at check", tool: "deploy_project" },
  { said: "GET /healthz answered 503", tool: "read_project_log" },
  { said: "release 4 is live", tool: "deploy_project" },
] as const;

const AgentMock = () => (
  <Panel className="flex flex-col gap-3 p-4 font-mono">
    {ASKED.map(({ said, tool }) => (
      <div className="text-xs" key={said}>
        <p>{tool}</p>
        <p className="text-muted truncate pl-4">{said}</p>
      </div>
    ))}
  </Panel>
);

const RELEASES = [
  { by: "a push, 2m ago", commit: "9f3c1e7", id: 5, said: "Live" },
  {
    by: "a push, 1h ago",
    commit: "39b0d79",
    id: 4,
    said: "Kept for a rollback",
  },
  { by: "you, 2d ago", commit: "feb7f99", id: 3, said: "Replaced" },
] as const;

const PushesMock = () => (
  <Panel>
    <ul className="divide-line divide-y">
      {RELEASES.map(({ by, commit, id, said }) => (
        <li
          className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
          key={id}
        >
          <span className="whitespace-nowrap tabular-nums">Release {id}</span>
          <span className="text-muted font-mono text-xs max-md:hidden">
            {commit}
          </span>
          {said === "Replaced" ? (
            <span className="text-muted">{said}</span>
          ) : (
            <Chip>{said}</Chip>
          )}
          <span className="text-muted ml-auto text-xs whitespace-nowrap max-[26rem]:hidden">
            {by}
          </span>
        </li>
      ))}
    </ul>
  </Panel>
);

export const Projects = () => (
  <Section
    id="projects"
    intro="Give the hub a repo with a Dockerfile, or a public image. For a public repo on GitHub it finds the branch, the port and the names of the secrets. A private repo needs one read-only key."
    title="Paste a repo. Get a live site."
  >
    <ul className="wide:grid-cols-2 grid gap-3 md:gap-6">
      <Card className="wide:col-span-2 wide:grid-cols-[1fr_2fr] wide:gap-12 grid grid-cols-1 gap-6 p-6 md:p-8">
        <div className="flex flex-col">
          <h3 className="font-heading text-lg">A bad release reaches no one</h3>
          <p className="text-muted mt-2 text-base">
            The new release starts beside the live one, and visitors move only
            once it answers.
          </p>
          <More href={doc("projects.md")} label="Deploy projects" />
        </div>
        <FailedMock />
      </Card>
      <Feature mock={<AgentMock />} title="An agent can ship the fix">
        Give it a token for the project. It deploys, reads the log, fixes the
        code and deploys again. It cannot remove a project or read a secret.
      </Feature>
      <Feature mock={<PushesMock />} title="A push can go live by itself">
        Turn it on, and the machine looks at the branch once a minute. The repo
        needs no webhook.
      </Feature>
    </ul>
  </Section>
);
