import { Section } from "@/components/layout";

const POINTS = [
  {
    body: "It trusts the hub keys you give it, and takes a request only when one of those hubs signed it for that machine, within a minute, once.",
    title: "A machine takes only signed requests",
  },
  {
    body: "It asks for one of a short, fixed list of actions, and the machine does the work with devbox's own code.",
    title: "A hub cannot send a command line",
  },
  {
    body: "The hub runs on one of your machines or in your own Cloudflare account. No part of devbox is a service someone else runs.",
    title: "You host all of it",
  },
] as const;

export const Security = () => (
  <Section id="security">
    <h2
      className="text-section md:text-section-lg font-heading mt-6 max-w-[24ch]"
      id="security-title"
    >
      The hub asks. The machine decides.
    </h2>
    <ul className="mt-10 grid gap-3 md:grid-cols-3 md:gap-6">
      {POINTS.map(({ body, title }) => (
        <li className="bg-card rounded-card p-6 md:p-7" key={title}>
          <h3 className="text-h3 font-heading">{title}</h3>
          <p className="text-copy text-body mt-3">{body}</p>
        </li>
      ))}
    </ul>
  </Section>
);
