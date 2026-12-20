import { CopyCommand } from "@/components/copy";
import { Section } from "@/components/layout";
import { INSTALL, STEPS, readme } from "@/lib/content";

export const Start = () => (
  <Section id="start" label="Start">
    <h2
      className="text-big md:text-big-lg font-heading mt-4 max-w-[20ch]"
      id="start-title"
    >
      Set up your first machine.
    </h2>
    <p className="text-lead text-fg-2 mt-4 max-w-[60ch]">
      Run this on a Linux machine. It installs Bun when it is missing, clones
      devbox into ~/.devbox and runs devbox up. Run it again to update.
    </p>
    <CopyCommand className="mt-8" command={INSTALL} />
    <ol className="wide:grid-cols-4 mt-10 grid gap-3 md:grid-cols-2 md:gap-6">
      {STEPS.map(({ anchor, body }, index) => (
        <li className="bg-card rounded-card flex flex-col p-6" key={anchor}>
          <span className="text-label text-fg-2 font-medium tabular-nums">
            {index + 1}
          </span>
          <p className="text-copy text-body mt-6">{body}</p>
          <a
            className="text-label text-fg hover:text-fg-2 mt-auto w-fit rounded-md pt-6 font-medium transition-colors duration-200"
            href={readme(anchor)}
            rel="noreferrer"
            target="_blank"
          >
            Read how
          </a>
        </li>
      ))}
    </ol>
  </Section>
);
