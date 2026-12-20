import type { ReactNode } from "react";

import { Section } from "@/components/layout";

const MACHINES = ["edge-7", "edge-8", "lab-3"] as const;

const Box = ({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div
    className={`bg-raised shadow-panel rounded-panel border-edge border px-5 py-4 ${className}`}
  >
    {children}
  </div>
);

const Name = ({ children }: { children: ReactNode }) => (
  <p className="text-fg text-[15px] font-medium tracking-[-0.01em]">
    {children}
  </p>
);

const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-tiny text-fg-2 mt-1">{children}</p>
);

const Fan = () => (
  <svg
    aria-hidden="true"
    className="text-line hidden h-full w-full md:block"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 100 300"
  >
    <path
      d="M0 150 C50 150 50 50 100 50 M0 150 H100 M0 150 C50 150 50 250 100 250"
      stroke="currentColor"
      strokeWidth="1.5"
      vectorEffect="non-scaling-stroke"
    />
  </svg>
);

const Down = () => (
  <span
    aria-hidden="true"
    className="bg-line mx-auto block h-6 w-px md:hidden"
  />
);

const Diagram = () => (
  <figure className="bg-card rounded-card mt-14 p-6 md:p-10">
    <div className="flex flex-col md:grid md:grid-cols-[minmax(0,0.8fr)_48px_minmax(0,1.2fr)_minmax(120px,0.9fr)_minmax(0,1.5fr)] md:items-center">
      <Box>
        <Name>You</Name>
        <Note>A browser, or an agent that reads the hub</Note>
      </Box>
      <Down />
      <span aria-hidden="true" className="bg-line hidden h-px md:block" />
      <Box className="border-edge-strong">
        <Name>Hub</Name>
        <Note>One page and one API, on your machine or your Worker</Note>
      </Box>
      <Down />
      <div className="relative flex items-center justify-center md:h-[300px]">
        <Fan />
        <span className="text-tiny text-fg-2 bg-card border-edge rounded-full border px-3 py-1 font-medium whitespace-nowrap md:absolute md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2">
          signed requests
        </span>
      </div>
      <Down />
      <ul className="flex flex-col gap-3 md:h-[300px] md:justify-between md:gap-0 md:py-[22px]">
        {MACHINES.map((machine) => (
          <li key={machine}>
            <Box className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="text-fg text-[14px] font-medium">{machine}</p>
                <p className="text-tiny text-fg-2">daemon</p>
              </div>
              <p className="text-tiny text-fg-2 text-right">
                agents, apps, tools, skills
              </p>
            </Box>
          </li>
        ))}
      </ul>
    </div>
    <figcaption className="sr-only">
      You use the hub. The hub sends signed requests to the daemon on each
      machine, and each daemon looks after that machine&apos;s agents, apps,
      tools and skills.
    </figcaption>
  </figure>
);

export const How = () => (
  <Section id="how" label="How it fits together">
    <div className="mt-4 grid gap-6 md:grid-cols-2 md:gap-16">
      <h2 className="text-big md:text-big-lg font-heading" id="how-title">
        One control plane.
        <br />
        Every machine.
      </h2>
      <div className="text-lead text-fg-2 flex flex-col gap-4 md:pt-2">
        <p>
          <span className="text-fg">
            The hub lists every machine, shows its load and what it runs, and
            asks machines to change.
          </span>{" "}
          It runs on one of your machines or as a Cloudflare Worker in your
          account.
        </p>
        <p>
          Each machine runs a daemon. It reports to the hub every minute and
          takes a request only when a hub it trusts signed it. A hub cannot send
          a machine a command line: it asks for one of a short, fixed list of
          actions, and the machine does the work with devbox&apos;s own code.
        </p>
      </div>
    </div>
    <Diagram />
  </Section>
);
