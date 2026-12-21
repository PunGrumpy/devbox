import { CopyCommand } from "@/components/copy";
import { ArrowIcon } from "@/components/icons";
import { Section } from "@/components/layout";
import { INSTALL, STEPS, readme } from "@/lib/content";

export const Start = () => (
  <Section id="start" title="Set up your first machine.">
    <CopyCommand command={INSTALL} />
    <p className="text-muted mt-4 text-base">
      It installs Bun if it is missing, clones devbox into ~/.devbox and runs
      devbox up. Run it again to update.
    </p>
    <ol className="wide:grid-cols-4 mt-12 grid gap-6 md:grid-cols-2">
      {STEPS.map(({ anchor, body }, index) => (
        <li className="flex gap-3 text-base" key={anchor}>
          <span className="text-muted tabular-nums">{index + 1}</span>
          <a
            className="text-fg hover:text-muted rounded-chip transition-colors duration-200"
            href={readme(anchor)}
            rel="noreferrer"
            target="_blank"
          >
            {body}
            <ArrowIcon className="ml-1 inline size-3.5" />
          </a>
        </li>
      ))}
    </ol>
  </Section>
);
