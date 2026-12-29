import { Feature } from "@/components/feature";
import { Dot, Monogram, Panel, Press } from "@/components/hub";
import type { Severity } from "@/components/hub";
import { Section } from "@/components/layout";

const LOOKS: readonly {
  readonly act: string;
  readonly on: string;
  readonly name: string;
  readonly said: string;
  readonly severity: Severity;
  readonly so: string;
}[] = [
  {
    act: "Deploy",
    name: "docs",
    on: "Project on edge-7",
    said: "Release 3 failed at check.",
    severity: "bad",
    so: "Visitors still get release 2, as before.",
  },
  {
    act: "Add its key",
    name: "intranet",
    on: "Project on edge-7",
    said: "edge-7 cannot read its repo yet.",
    severity: "warn",
    so: "Add its deploy key to the repo, read only.",
  },
];

const LooksMock = () => (
  <Panel>
    <p className="border-line flex h-11 items-center gap-2 border-b px-4 font-medium">
      Needs a look <span className="text-muted font-normal">2</span>
    </p>
    {LOOKS.map(({ act, name, on, said, severity, so }) => (
      <div className="grid gap-3 p-4 md:grid-cols-[2fr_3fr]" key={name}>
        <span className="flex gap-3">
          <Monogram name={name} />
          <span>
            {name}
            <span className="text-muted block text-xs">{on}</span>
          </span>
        </span>
        <span className="flex gap-2">
          <span className="flex h-5 items-center">
            <Dot severity={severity} />
          </span>
          <span>
            {said}
            <span className="text-muted block text-xs">{so}</span>
            <Press className="mt-2">{act}</Press>
          </span>
        </span>
      </div>
    ))}
  </Panel>
);

const CHANGES = [
  { on: "edge-7", what: "Deploy shop", who: "you" },
  { on: "edge-7", what: "Restart caddy.service", who: "you" },
  { on: "build-2", what: "Change agents, apps, tools and skills", who: "you" },
  { on: "edge-7", what: "Deploy docs", who: "Codex" },
  { on: "core-4", what: "Install system updates", who: "you" },
] as const;

const COLUMNS =
  "grid h-11 grid-cols-[1fr_2.75rem_3.5rem] items-center gap-2 px-3 sm:grid-cols-[1fr_3.5rem_4rem] sm:gap-3 sm:px-4";

const ActivityMock = () => (
  <Panel>
    <p className={`${COLUMNS} text-muted border-line border-b`}>
      <span>What</span>
      <span>Who</span>
      <span>Machine</span>
    </p>
    {CHANGES.map(({ on, what, who }) => (
      <p className={COLUMNS} key={what}>
        <span className="truncate">{what}</span>
        <span>{who}</span>
        <span>{on}</span>
      </p>
    ))}
  </Panel>
);

export const Look = () => (
  <Section id="look" title="See what broke, and mend it there.">
    <ul className="wide:grid-cols-2 grid gap-3 md:gap-6">
      <Feature mock={<LooksMock />} title="Needs a look">
        Each row says what is wrong, what visitors get, and has the button that
        mends it. The hub can send a webhook too.
      </Feature>
      <Feature mock={<ActivityMock />} title="Activity">
        Who changed what, and on which machine, for people and agents alike.
      </Feature>
    </ul>
  </Section>
);
