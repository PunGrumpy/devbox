import type { ReactNode } from "react";

import { Card, Section } from "@/components/layout";

const MACHINES = ["edge-7", "edge-8", "lab-3"] as const;

const Box = ({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div
    className={`bg-page rounded-panel border-line border px-4 py-3 ${className}`}
  >
    {children}
  </div>
);

const Fan = () => (
  <>
    <svg
      aria-hidden="true"
      className="text-line h-16 w-full md:hidden"
      fill="none"
      preserveAspectRatio="none"
      viewBox="0 0 300 64"
    >
      <path
        d="M232 0 V32 M50 64 V32 H250 V64 M150 32 V64"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
    <svg
      aria-hidden="true"
      className="text-line hidden h-full w-full md:block"
      fill="none"
      preserveAspectRatio="none"
      viewBox="0 0 100 216"
    >
      <path
        d="M0 108 C50 108 50 28 100 28 M0 108 H100 M0 108 C50 108 50 188 100 188"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  </>
);

const Diagram = () => (
  <figure className="bg-surface rounded-card mb-3 p-6 md:mb-6 md:px-12 md:py-8">
    <div className="flex flex-col text-sm md:flex-row md:items-center">
      <div className="flex items-center md:flex-[3]">
        <Box className="flex-1">You</Box>
        <span aria-hidden="true" className="bg-line h-px w-6 md:w-12" />
        <Box className="flex-1">Hub</Box>
      </div>
      <div className="relative md:h-[216px] md:flex-[2]">
        <Fan />
        <span className="text-muted bg-surface border-line absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap">
          signed requests
        </span>
      </div>
      <ul className="grid grid-cols-3 gap-2 md:flex md:h-[216px] md:flex-[2] md:flex-col md:justify-between">
        {MACHINES.map((machine) => (
          <li key={machine}>
            <Box className="md:flex md:h-14 md:items-center md:justify-between">
              <p className="text-fg whitespace-nowrap">{machine}</p>
              <p className="text-muted text-xs">daemon</p>
            </Box>
          </li>
        ))}
      </ul>
    </div>
    <figcaption className="sr-only">
      You use the hub. The hub sends signed requests to the daemon on each
      machine.
    </figcaption>
  </figure>
);

const POINTS = [
  {
    body: "Each request is signed for that machine and works once, within a minute. A machine takes it only from a hub you told it to trust.",
    title: "Only your hub is heard",
  },
  {
    body: "The hub asks for one of a fixed list of actions. On a server that runs projects, you choose which it allows.",
    title: "No command lines",
  },
  {
    body: "The hub runs on one of your machines or in your own Cloudflare account. No part of devbox is a service someone else runs.",
    title: "You host all of it",
  },
] as const;

export const Security = () => (
  <Section id="security" title="The hub asks. The machine decides.">
    <Diagram />
    <ul className="wide:grid-cols-3 grid gap-3 md:gap-6">
      {POINTS.map(({ body, title }) => (
        <Card className="p-6 md:p-8" key={title}>
          <h3 className="font-heading text-lg">{title}</h3>
          <p className="text-muted mt-2 text-base wrap-anywhere">{body}</p>
        </Card>
      ))}
    </ul>
  </Section>
);
