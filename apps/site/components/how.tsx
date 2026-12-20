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
    className={`bg-raised rounded-panel border-edge border px-4 py-3 ${className}`}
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
  <figure className="bg-card rounded-card mt-14 p-6 md:p-10">
    <div className="flex flex-col md:flex-row md:items-center">
      <div className="flex items-center md:flex-[3]">
        <Box className="flex-1">You</Box>
        <span aria-hidden="true" className="bg-line h-px w-6 md:w-12" />
        <Box className="border-edge-strong flex-1">Hub</Box>
      </div>
      <div className="relative md:h-[264px] md:flex-[2]">
        <Fan />
        <span className="text-tiny text-fg-2 bg-card border-edge absolute top-0 left-0 rounded-full border px-3 py-1 font-medium whitespace-nowrap md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2">
          signed requests
        </span>
      </div>
      <ul className="grid grid-cols-3 gap-2 md:flex md:h-[264px] md:flex-[2] md:flex-col md:justify-between">
        {MACHINES.map((machine) => (
          <li key={machine}>
            <Box className="md:flex md:h-14 md:items-center md:justify-between">
              <p className="text-fg">{machine}</p>
              <p className="text-tiny text-fg-2">daemon</p>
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
  <Section id="how">
    <div className="mt-6 grid gap-6 md:grid-cols-2 md:gap-16">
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
          takes a request only from a hub it trusts.
        </p>
      </div>
    </div>
    <Diagram />
  </Section>
);
