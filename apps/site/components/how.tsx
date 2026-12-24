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
      viewBox="0 0 100 264"
    >
      <path
        d="M0 132 C50 132 50 28 100 28 M0 132 H100 M0 132 C50 132 50 236 100 236"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  </>
);

const Diagram = () => (
  <figure className="bg-surface rounded-card p-6 md:p-12">
    <div className="flex flex-col text-sm md:flex-row md:items-center">
      <div className="flex items-center md:flex-[3]">
        <Box className="flex-1">You</Box>
        <span aria-hidden="true" className="bg-line h-px w-6 md:w-12" />
        <Box className="flex-1">Hub</Box>
      </div>
      <div className="relative md:h-[264px] md:flex-[2]">
        <Fan />
        <span className="text-muted bg-surface border-line absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap">
          signed requests
        </span>
      </div>
      <ul className="grid grid-cols-3 gap-2 md:flex md:h-[264px] md:flex-[2] md:flex-col md:justify-between">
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

export const How = () => (
  <Section
    id="how"
    intro={
      <>
        <span className="text-fg">
          The hub lists every machine, shows its load and what it runs, and asks
          machines to change.
        </span>{" "}
        It runs on one of your machines or as a Cloudflare Worker in your
        account. Each machine runs a daemon that reports to the hub every minute
        and takes a request only from a hub it trusts.
      </>
    }
    title={
      <>
        One control plane.
        <br />
        Every machine.
      </>
    }
  >
    <Diagram />
  </Section>
);
