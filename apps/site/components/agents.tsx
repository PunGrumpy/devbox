import { Feature } from "@/components/feature";
import { Panel, Tick } from "@/components/hub";
import { Section } from "@/components/layout";
import { AGENTS, APPS, BACKUP_COMMANDS, TOOLS } from "@/lib/content";

const CHOSEN = new Set(["claude", "codex", "t3", "node", "go", "rust"]);

const GROUPS = [
  { items: AGENTS, title: "Agents" },
  { items: APPS, title: "Apps" },
  { items: TOOLS, title: "Tools" },
] as const;

const WorkspaceMock = () => (
  <Panel className="flex flex-col gap-4 p-4">
    {GROUPS.map(({ items, title }) => (
      <div key={title}>
        <p className="font-medium">
          {title}{" "}
          <span className="text-muted font-normal">
            {`${items.filter(({ id }) => CHOSEN.has(id)).length} of ${items.length} chosen`}
          </span>
        </p>
        <ul className="mt-2 flex flex-wrap gap-1">
          {items.map(({ id, name }) => (
            <li
              className={`rounded-chip flex h-7 items-center gap-2 border px-2 ${CHOSEN.has(id) ? "bg-fg/8 border-line" : "text-muted border-line"}`}
              key={id}
            >
              {CHOSEN.has(id) ? <Tick /> : null}
              {name}
            </li>
          ))}
        </ul>
      </div>
    ))}
  </Panel>
);

const BackupMock = () => (
  <Panel className="flex flex-col gap-3 p-4 font-mono">
    {BACKUP_COMMANDS.map(({ command, says }) => (
      <div className="text-xs leading-5" key={command}>
        <p>
          <span className="text-muted">$ </span>
          {command}
        </p>
        {says.map((line) => (
          <p className="text-muted" key={line}>
            {line}
          </p>
        ))}
      </div>
    ))}
  </Panel>
);

export const Agents = () => (
  <Section id="agents" title="A machine your agents can work on.">
    <ul className="wide:grid-cols-[3fr_2fr] grid gap-3 md:gap-6">
      <Feature mock={<WorkspaceMock />} title="Tick what it gets">
        devbox installs the agents, apps, tools and skills you choose, and you
        change them from the hub without ssh. You sign in to each agent
        yourself.
      </Feature>
      <Feature mock={<BackupMock />} title="Keep what they learned">
        A nightly backup copies agents&apos; memory and threads to an encrypted
        restic repository you own.
      </Feature>
    </ul>
  </Section>
);
