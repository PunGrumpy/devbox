import type { ReactNode } from "react";

import { Card, Section } from "@/components/layout";
import { Chip, Dot, Panel, Tick } from "@/components/mock";
import { AGENTS, APPS, BACKUP_COMMANDS, SKILLS, TOOLS } from "@/lib/content";

interface FeatureProps {
  children: ReactNode;
  mock: ReactNode;
  title: string;
}

const Feature = ({ children, mock, title }: FeatureProps) => (
  <Card className="flex flex-col overflow-hidden">
    <div className="p-6 pb-0 md:p-8 md:pb-0">
      <h3 className="font-heading text-lg">{title}</h3>
      <p className="text-muted mt-2 text-base">{children}</p>
    </div>
    <div className="relative mt-6 min-h-32 flex-1 md:min-h-44">{mock}</div>
  </Card>
);

const CHOSEN_AGENTS = new Set(["claude", "codex"]);

const AgentsMock = () => (
  <Panel className="absolute inset-x-6 top-0 -bottom-6 md:inset-x-8">
    <ul className="divide-line divide-y">
      {AGENTS.slice(0, 5).map(({ id, name }) => (
        <li className="flex items-center gap-3 px-4 py-3" key={id}>
          <Tick on={CHOSEN_AGENTS.has(id)} />
          <span className="text-fg text-sm">{name}</span>
        </li>
      ))}
    </ul>
  </Panel>
);

const CHOSEN_APPS = new Set(["t3", "herdr", "board"]);

const AppsMock = () => (
  <Panel className="absolute inset-x-6 top-0 -bottom-6 p-4 md:inset-x-8">
    <div className="flex flex-wrap gap-2">
      {APPS.map(({ id, name }) => (
        <Chip
          className={CHOSEN_APPS.has(id) ? "" : "text-muted border-dashed"}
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
  <Panel className="absolute inset-x-6 top-0 -bottom-6 p-4 md:inset-x-8">
    <div className="flex flex-wrap gap-2">
      {TOOLS.map(({ id, name }) => (
        <Chip key={id}>{name}</Chip>
      ))}
    </div>
  </Panel>
);

const SkillsMock = () => (
  <Panel className="absolute inset-x-6 top-0 -bottom-6 md:inset-x-8">
    <ul className="divide-line divide-y">
      {SKILLS.map((ref) => {
        const [repo = ref, skill] = ref.split("@");

        return (
          <li className="flex items-center gap-3 px-4 py-3" key={ref}>
            <span className="bg-line text-muted grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium uppercase">
              {repo.slice(0, 1)}
            </span>
            <span className="text-fg truncate text-sm">{repo}</span>
            <Chip className="ml-auto">{skill ?? "Every skill"}</Chip>
          </li>
        );
      })}
    </ul>
  </Panel>
);

const UpdateMock = () => (
  <Panel className="absolute inset-x-6 top-0 -bottom-6 p-4 md:inset-x-8">
    <div className="flex items-center gap-3">
      <Dot state="ok" />
      <span className="text-fg text-sm font-medium">edge-8</span>
      <span className="text-muted text-xs">vm · 2 cores</span>
      <span className="bg-fg text-page ml-auto flex h-7 items-center rounded-full px-3 text-xs font-medium">
        Update
      </span>
    </div>
    <div className="border-line mt-4 border-t pt-4">
      <div className="flex items-center gap-3">
        <Dot state="ok" />
        <span className="text-fg text-sm">Updated T3 Code</span>
        <span className="text-muted ml-auto text-xs">Finished</span>
      </div>
    </div>
  </Panel>
);

const BackupMock = () => (
  <Panel className="absolute inset-x-6 top-0 -bottom-6 p-4 font-mono md:inset-x-8">
    {BACKUP_COMMANDS.map((command) => (
      <p className="text-fg text-xs leading-6" key={command}>
        <span className="text-muted select-none">$ </span>
        {command}
      </p>
    ))}
  </Panel>
);

export const Machine = () => (
  <Section
    id="machine"
    title="Everything an agent needs, set up and kept current."
  >
    <ul className="wide:grid-cols-3 grid gap-3 md:grid-cols-2 md:gap-6">
      <Feature mock={<AgentsMock />} title="Agents">
        devbox installs the agent CLIs you choose. Logging in stays yours.
      </Feature>
      <Feature mock={<AppsMock />} title="Apps">
        What you and your agents work through. T3 Code is one of them, and a
        machine can run without it.
      </Feature>
      <Feature mock={<ToolsMock />} title="Tools">
        Languages and command-line tools, installed with mise.
      </Feature>
      <Feature mock={<SkillsMock />} title="Skills">
        Instructions on GitHub that an agent follows: one skill, or every skill
        in a repo.
      </Feature>
      <Feature mock={<UpdateMock />} title="Updates without ssh">
        The hub&apos;s Update button runs devbox update: devbox, mise and its
        tools, then the newest T3 Code.
      </Feature>
      <Feature mock={<BackupMock />} title="Backup of agent memory">
        devbox backup copies agents&apos; memory and threads every night to an
        encrypted restic repository.
      </Feature>
    </ul>
  </Section>
);
