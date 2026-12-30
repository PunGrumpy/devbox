import { CopyCommand } from "@/components/copy";
import { ArrowIcon } from "@/components/icons";
import { Card, Section } from "@/components/layout";
import { INSTALL, PROJECT_STEPS, REPO, doc } from "@/lib/content";

const CARD = "flex min-w-0 flex-col gap-4 p-6 md:p-8";

const LINK =
  "text-fg decoration-line hover:decoration-fg rounded-chip underline underline-offset-4 transition-colors duration-200";

const BOXES = [
  { name: "Upstash Box", script: "scripts/upstash-start.sh" },
  { name: "instabox", script: "scripts/instabox-setup.sh" },
] as const;

export const Start = () => (
  <Section id="start" title="Start with what you need.">
    <ul className="wide:grid-cols-2 grid gap-3 md:gap-6">
      <Card className={CARD}>
        <h3 className="font-heading text-lg">Put a project live</h3>
        <ol className="flex flex-col gap-1">
          {PROJECT_STEPS.map(({ body, page }, index) => (
            <li key={page}>
              <a
                className="hover:text-muted rounded-chip flex min-h-11 gap-3 py-2 text-base transition-colors duration-200"
                href={doc(page)}
                rel="noreferrer"
                target="_blank"
              >
                <span aria-hidden="true" className="text-muted tabular-nums">
                  {index + 1}
                </span>
                <span>
                  {body}
                  <ArrowIcon className="-mr-4 ml-1 inline size-3" />
                </span>
              </a>
            </li>
          ))}
        </ol>
      </Card>
      <Card className={CARD}>
        <h3 className="font-heading text-lg">Set up a machine for agents</h3>
        <CopyCommand command={INSTALL} />
        <p className="text-muted text-base">
          Run it on Linux or a Mac, which{" "}
          <a
            className={LINK}
            href={doc("machine.md#what-a-mac-does-not-have")}
            rel="noreferrer"
            target="_blank"
          >
            gets less
          </a>
          . You get what the command names, here Claude Code and Codex. Name{" "}
          <a
            className={LINK}
            href={doc("agents.md")}
            rel="noreferrer"
            target="_blank"
          >
            other agents and tools
          </a>{" "}
          to get those, and add more at any time. Run{" "}
          <code className="text-fg font-mono text-sm">devbox update</code> to
          update.
        </p>
      </Card>
    </ul>
    <p className="text-muted mt-6 text-base">
      Any Linux machine with systemd will do for your projects: a VPS, or the
      computer under your desk. There are start scripts for{" "}
      {BOXES.map(({ name, script }, index) => (
        <span key={name}>
          {index === 0 ? "" : " and "}
          <a
            className={LINK}
            href={`${REPO}/blob/main/${script}`}
            rel="noreferrer"
            target="_blank"
          >
            {name}
          </a>
        </span>
      ))}
      .
    </p>
  </Section>
);
