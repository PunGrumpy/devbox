import { Feature, More } from "@/components/feature";
import { Card, Section } from "@/components/layout";
import { Chip, Dot, Panel, Tick } from "@/components/mock";
import type { State } from "@/components/mock";
import { DEPLOY_STEPS, doc } from "@/lib/content";

const DeployMock = () => (
  <Panel className="-mb-8 min-w-0 pb-2 md:-mb-12 md:pb-4">
    <div className="border-line flex items-center gap-3 border-b px-4 py-3">
      <Dot state="ok" />
      <span className="text-fg text-sm font-medium">Release 14 is live</span>
      <span className="text-muted ml-auto text-xs max-[22rem]:hidden">
        app.example.com
      </span>
    </div>
    <ol className="divide-line divide-y">
      {DEPLOY_STEPS.map(({ does, name }) => (
        <li className="flex items-center gap-3 px-4 py-3" key={name}>
          <Tick on />
          <span className="min-w-0 text-sm min-[30rem]:flex">
            <span className="text-fg block w-16 shrink-0">{name}</span>
            <span className="text-muted block truncate">{does}</span>
          </span>
        </li>
      ))}
    </ol>
  </Panel>
);

const CROPPED =
  "mx-6 -mb-2 pb-2 md:absolute md:inset-x-8 md:top-0 md:-bottom-6 md:mx-0";

const RELEASES: readonly {
  readonly id: number;
  readonly said: string;
  readonly state: State | null;
}[] = [
  { id: 15, said: "Failed", state: "bad" },
  { id: 14, said: "Live", state: "ok" },
  { id: 13, said: "Kept", state: null },
];

const ReleasesMock = () => (
  <Panel className={CROPPED}>
    <ul className="divide-line divide-y">
      {RELEASES.map(({ id, said, state }) => (
        <li className="flex h-12 items-center gap-3 px-4" key={id}>
          <span className="grid w-2 shrink-0">
            {state === null ? null : <Dot state={state} />}
          </span>
          <span className="text-fg text-sm font-medium tabular-nums">
            Release {id}
          </span>
          <span
            className={`text-muted ml-auto text-sm ${state === null ? "max-[22rem]:hidden" : ""}`}
          >
            {said}
          </span>
          {state === null ? (
            <Chip className="max-[22rem]:ml-auto">Go back</Chip>
          ) : null}
        </li>
      ))}
    </ul>
  </Panel>
);

const ASKED = [
  { said: "failed at check", tool: "deploy_project" },
  { said: "GET /healthz answered 500", tool: "read_project_log" },
  { said: "release 16 is live", tool: "deploy_project" },
] as const;

const AgentMock = () => (
  <Panel className={`p-4 font-mono ${CROPPED}`}>
    {ASKED.map(({ said, tool }) => (
      <div className="pb-3 text-xs" key={said}>
        <p className="text-fg">{tool}</p>
        <p className="text-muted truncate pl-4">{said}</p>
      </div>
    ))}
  </Panel>
);

const PUSHES: readonly {
  readonly change: string;
  readonly said: string;
  readonly state: State | null;
}[] = [
  { change: "fix the checkout", said: "Live", state: "ok" },
  { change: "add search", said: "Kept", state: null },
  { change: "first commit", said: "Replaced", state: null },
];

const PushesMock = () => (
  <Panel className={CROPPED}>
    <ul className="divide-line divide-y">
      {PUSHES.map(({ change, said, state }) => (
        <li className="flex h-12 items-center gap-3 px-4" key={change}>
          <span className="grid w-2 shrink-0">
            {state === null ? null : <Dot state={state} />}
          </span>
          <span className="text-fg truncate text-sm font-medium">{change}</span>
          <span className="text-muted ml-auto shrink-0 text-sm">{said}</span>
        </li>
      ))}
    </ul>
  </Panel>
);

const KEPT = [
  { name: "/app/uploads", said: "Folder" },
  { name: "DATABASE_URL", said: "Secret" },
  { name: "SESSION_KEY", said: "Secret" },
] as const;

const KeptMock = () => (
  <Panel className={CROPPED}>
    <ul className="divide-line divide-y">
      {KEPT.map(({ name, said }) => (
        <li className="flex h-12 items-center gap-3 px-4" key={name}>
          <span className="text-fg truncate font-mono text-xs">{name}</span>
          <span className="text-muted ml-auto shrink-0 text-sm">{said}</span>
        </li>
      ))}
    </ul>
  </Panel>
);

export const Projects = () => (
  <Section
    id="projects"
    intro={
      <>
        <span className="text-fg">
          Give a machine a repo with a Dockerfile, public or private, or a
          public image, and the domains to serve it at.
        </span>{" "}
        devbox runs it in a container on that machine. Caddy gets each domain a
        certificate from Let&apos;s Encrypt and renews it. The machine needs
        git, Docker and the daemon running as root.
      </>
    }
    title={
      <>
        Your projects.
        <br />
        On your own domains.
      </>
    }
  >
    <ul className="wide:grid-cols-2 grid gap-3 md:gap-6">
      <Card className="wide:col-span-2 wide:grid-cols-2 wide:gap-12 grid grid-cols-1 gap-6 overflow-hidden p-6 md:p-8">
        <div className="flex flex-col">
          <h3 className="font-heading text-lg">
            Visitors move once it answers
          </h3>
          <p className="text-muted mt-2 max-w-xl text-base">
            A deploy starts the new release beside the live one and asks it for
            its health path. Visitors stay on the old release until the new one
            passes.
          </p>
          <More href={doc("projects.md")} label="Deploy projects" />
        </div>
        <DeployMock />
      </Card>
      <Feature mock={<ReleasesMock />} title="A failed release reaches no one">
        A step that fails ends the deploy, and its log says why. The release
        before the live one stays on the machine, so going back builds nothing.
      </Feature>
      <Feature mock={<AgentMock />} title="An agent can ship the fix">
        With a deploy token, an agent deploys, reads the log, fixes the code and
        deploys again. It cannot set up or remove a project, or read a secret.
      </Feature>
      <Feature mock={<PushesMock />} title="A push can go live by itself">
        Turn it on for a project, and its machine looks at the branch once a
        minute and deploys what is new. The repo needs no webhook. A private one
        takes a read-only key that the machine makes.
      </Feature>
      <Feature mock={<KeptMock />} title="Its data and secrets stay put">
        The folders you name outlive each release, and the machine can back them
        up every night. Your browser seals a secret for the machine before it
        sends it, so the hub&apos;s storage and logs never hold it in the clear.
      </Feature>
    </ul>
  </Section>
);
