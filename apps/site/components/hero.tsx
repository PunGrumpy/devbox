import { Pill } from "@/components/button";
import { HubWindow } from "@/components/hub-window";
import { GitHubIcon } from "@/components/icons";
import { Container } from "@/components/layout";
import { REPO } from "@/lib/content";

export const Hero = () => (
  <section aria-labelledby="hero-title" className="pt-28 md:pt-32" id="top">
    <Container>
      <div className="animate-[rise_480ms_var(--ease-rise)_both]">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,340px)] md:items-end md:gap-12">
          <h1
            className="text-display md:text-display-lg font-heading text-balance"
            id="hero-title"
          >
            Run coding agents <br className="hidden md:block" />
            on machines you own.
          </h1>
          <p className="text-sub text-fg-2 md:pb-2">
            <span className="text-fg">
              Open source. Install it once on each machine,
            </span>{" "}
            then run everything from one control plane.
          </p>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Pill href="#start">Install</Pill>
          <Pill href={REPO} look="secondary">
            <GitHubIcon className="size-4" />
            View on GitHub
          </Pill>
        </div>
      </div>
      <div className="mt-14 animate-[rise_700ms_var(--ease-rise)_120ms_both] md:mt-20">
        <HubWindow />
        <p className="sr-only">
          A picture of the hub. It shows five machines, each with a dot for its
          state, and the page of edge-7 with its CPU, memory, disk and Setup.
          Board is ticked and applied, and a run that adds it shows under
          Activity as running, then finished.
        </p>
      </div>
    </Container>
  </section>
);
