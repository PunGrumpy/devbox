import type { ReactNode } from "react";

import { Section } from "@/components/layout";
import { Chip, Dot, Panel, Tick } from "@/components/mock";
import { AGENTS, APPS, BACKUP_COMMANDS, SKILLS, TOOLS } from "@/lib/content";

interface CardProps {
  children: ReactNode;
  mock: ReactNode;
  title: string;
}

const Card = ({ children, mock, title }: CardProps) => (
  <li className="bg-card rounded-card flex h-[380px] flex-col overflow-hidden md:h-[400px]">
    <div className="p-6 pb-0 md:p-7 md:pb-0">
      <h3 className="text-h3 font-heading">{title}</h3>
      <p className="text-copy text-body mt-3 max-w-[46ch]">{children}</p>
    </div>
    <div className="relative mt-auto h-[196px] overflow-hidden">{mock}</div>
  </li>
);

const CHOSEN_AGENTS = new Set(["claude", "codex"]);

const AgentsMock = () => (
  <Panel className="absolute top-0 right-6 left-6 min-h-[212px] md:right-7 md:left-7">
    <ul className="divide-edge divide-y">
      {AGENTS.slice(0, 5).map(({ id, name }) => (
        <li className="flex items-center gap-3 px-4 py-2.5" key={id}>
          <Tick on={CHOSEN_AGENTS.has(id)} />
          <span className="text-mock text-fg">{name}</span>
          <span className="text-tiny text-fg-2 ml-auto font-mono">{id}</span>
        </li>
      ))}
    </ul>
  </Panel>
);

const CHOSEN_APPS = new Set(["t3", "herdr", "board"]);

const AppsMock = () => (
  <Panel className="absolute top-0 right-6 left-6 min-h-[212px] p-4 md:right-7 md:left-7">
    <p className="text-tiny text-fg-2 font-medium">Apps</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {APPS.map(({ id, name }) => (
        <Chip
          className={CHOSEN_APPS.has(id) ? "" : "text-fg-2 border-dashed"}
          key={id}
        >
          {CHOSEN_APPS.has(id) ? <Dot state="ok" /> : null}
          {name}
        </Chip>
      ))}
    </div>
  </Panel>
);

const ToolsMock = () => (
  <Panel className="absolute top-0 right-6 left-6 min-h-[212px] p-4 md:right-7 md:left-7">
    <p className="text-tiny text-fg-2 font-medium">
      Tools, installed with mise
    </p>
    <div className="mt-3 flex flex-wrap gap-2">
      {TOOLS.map(({ id, name }) => (
        <Chip key={id}>{name}</Chip>
      ))}
    </div>
  </Panel>
);

const SkillsMock = () => (
  <Panel className="absolute top-0 right-6 left-6 min-h-[212px] md:right-7 md:left-7">
    <ul className="divide-edge divide-y">
      {SKILLS.map((ref) => {
        const [repo = ref, skill] = ref.split("@");

        return (
          <li className="flex items-center gap-3 px-4 py-3" key={ref}>
            <span className="bg-line text-fg-2 text-tiny grid size-6 shrink-0 place-items-center rounded-full font-medium uppercase">
              {repo.slice(0, 1)}
            </span>
            <span className="text-mock text-fg truncate">{repo}</span>
            <Chip className="ml-auto">{skill ?? "Every skill"}</Chip>
          </li>
        );
      })}
    </ul>
  </Panel>
);

const UpdateMock = () => (
  <Panel className="absolute top-0 right-6 left-6 min-h-[212px] p-4 md:right-7 md:left-7">
    <div className="flex items-center gap-3">
      <Dot state="ok" />
      <span className="text-mock text-fg font-medium">edge-8</span>
      <span className="text-tiny text-fg-2">vm · 2 cores</span>
      <span className="text-tiny bg-fg text-page ml-auto rounded-full px-3 py-1.5 font-medium">
        Update
      </span>
    </div>
    <div className="border-edge mt-4 border-t pt-3">
      <p className="text-tiny text-fg-2 font-medium">Activity</p>
      <div className="mt-2 flex items-center gap-3">
        <Dot state="ok" />
        <span className="text-mock text-fg">Updated T3 Code</span>
        <span className="text-tiny text-fg-2 ml-auto">Finished</span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <Dot state="ok" />
        <span className="text-mock text-fg">
          Changed agents, apps, tools and skills
        </span>
      </div>
    </div>
  </Panel>
);

const BackupMock = () => (
  <Panel className="absolute top-0 right-6 left-6 min-h-[212px] p-4 font-mono md:right-7 md:left-7">
    {BACKUP_COMMANDS.map((command) => (
      <p className="text-tiny text-fg leading-6" key={command}>
        <span className="text-fg-2 select-none">$ </span>
        {command}
      </p>
    ))}
  </Panel>
);

export const Machine = () => (
  <Section id="machine" label="What a machine gets">
    <h2
      className="text-section md:text-section-lg font-heading mt-4 max-w-[22ch]"
      id="machine-title"
    >
      Everything an agent needs, set up and kept current.
    </h2>
    <p className="text-lead text-fg-2 mt-4 max-w-[60ch]">
      devbox installs the agent CLIs, the apps agents work through and the
      languages they need, and keeps them running. Choose them once with{" "}
      <code className="text-fg font-mono text-[0.9em]">devbox up</code>, then
      change them from the hub.
    </p>
    <ul className="wide:grid-cols-3 mt-10 grid gap-3 md:grid-cols-2 md:gap-6">
      <Card mock={<AgentsMock />} title="Agents">
        Claude Code, Codex, Devin, OpenCode, Antigravity CLI and Grok Build.
        devbox installs the ones you choose. Logging in stays yours.
      </Card>
      <Card mock={<AppsMock />} title="Apps">
        The servers and programs you and your agents work through. T3 Code is
        one of them, and a machine can run without it.
      </Card>
      <Card mock={<ToolsMock />} title="Tools">
        Languages and command-line tools that mise installs, from Node.js and
        Python to Terraform and kubectl.
      </Card>
      <Card mock={<SkillsMock />} title="Skills">
        Instructions on GitHub that an agent follows. Name one skill as
        owner/repo@skill, or every skill in a repo.
      </Card>
      <Card mock={<UpdateMock />} title="Updates without ssh">
        The Update button on the hub runs devbox update on the machine: devbox,
        mise and its tools, then the newest T3 Code.
      </Card>
      <Card mock={<BackupMock />} title="Backup of agent memory">
        Agents keep their memory and threads in files. devbox backup copies them
        every night to an encrypted restic repository.
      </Card>
    </ul>
  </Section>
);
