import { Pill } from "@/components/button";
import { GitHubIcon } from "@/components/icons";
import { Container } from "@/components/layout";
import { REPO } from "@/lib/content";

export const Hero = () => (
  <section aria-labelledby="hero-title" className="pt-28 md:pt-32" id="top">
    <Container>
      <div className="animate-[rise_480ms_var(--ease-rise)_both]">
        <p className="text-label text-fg-2 flex items-center gap-3 font-medium tracking-[0.02em] uppercase">
          <span className="text-fg">devbox</span>
          <span aria-hidden="true" className="bg-line h-3 w-px" />
          <span>Open source</span>
        </p>
        <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,340px)] md:items-end md:gap-12">
          <h1
            className="text-display md:text-display-lg font-heading text-balance"
            id="hero-title"
          >
            Run coding agents <br className="hidden md:block" />
            on machines you own.
          </h1>
          <p className="text-sub text-fg-2 md:pb-2">
            <span className="text-fg">
              Install it once on each machine,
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
    </Container>
  </section>
);
