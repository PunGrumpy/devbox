import { Section } from "@/components/layout";

const POINTS = [
  {
    body: "Each machine trusts the hub keys you give it. A request counts only when a trusted hub signed it for that machine, within a minute, and once. There is no shared secret to steal.",
    title: "A machine takes only signed requests",
  },
  {
    body: "A hub asks for one of a short, fixed list of actions, such as update or change what the machine has, and the machine does the work with devbox's own code. An agent that reads the hub can change nothing.",
    title: "A hub cannot send a command line",
  },
  {
    body: "The hub runs on one of your machines or as a Worker in your Cloudflare account. No part of devbox is a service someone else runs for you, and the notices the hub sends can be signed so you can check them.",
    title: "You host all of it",
  },
] as const;

export const Security = () => (
  <Section id="security" label="Security">
    <h2
      className="text-section md:text-section-lg font-heading mt-4 max-w-[24ch]"
      id="security-title"
    >
      The hub asks. The machine decides.
    </h2>
    <ul className="mt-10 grid gap-3 md:grid-cols-3 md:gap-6">
      {POINTS.map(({ body, title }, index) => (
        <li className="bg-card rounded-card p-6 md:p-7" key={title}>
          <p className="text-label text-fg-2 font-medium tabular-nums">
            0{index + 1}
          </p>
          <h3 className="text-h3 font-heading mt-10">{title}</h3>
          <p className="text-copy text-body mt-3">{body}</p>
        </li>
      ))}
    </ul>
  </Section>
);
