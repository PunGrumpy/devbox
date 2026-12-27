import { Pill } from "@/components/button";
import { GitHubIcon } from "@/components/icons";
import { Container } from "@/components/layout";
import { Stage } from "@/components/stage";
import { REPO } from "@/lib/content";

export const Hero = () => (
  <section aria-labelledby="hero-title" className="pt-24 md:pt-32">
    <Container>
      <h1
        className="font-heading max-w-3xl text-3xl text-balance md:text-4xl"
        id="hero-title"
      >
        Your projects and coding agents, on machines you own.
      </h1>
      <p className="text-muted mt-6 max-w-xl text-lg">
        Join a server with one command. Paste a repo, and devbox builds it,
        checks it and puts it live on your domain.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Pill href="#start">Get started</Pill>
        <Pill href={REPO} look="secondary">
          <GitHubIcon className="size-4" />
          View on GitHub
        </Pill>
      </div>
      <div className="mt-12">
        <Stage />
        <p className="sr-only">
          A picture of the hub, devbox&apos;s page. New machine gives one
          command. It runs on a server named edge-9, which connects. New project
          takes the address of a repo and a domain. The deploy goes through
          build, start, check, switch and settle, and the project is live on
          edge-9.
        </p>
      </div>
    </Container>
  </section>
);
