import { Feature } from "@/components/feature";
import { Band, Dot, Monogram, Panel, Press } from "@/components/hub";
import type { Severity } from "@/components/hub";
import { Outline } from "@/components/icons";
import { Section } from "@/components/layout";

const LOOKS: readonly {
  readonly act: string;
  readonly band: string;
  readonly on: string;
  readonly name: string;
  readonly said: string;
  readonly severity: Severity;
  readonly so: string;
  readonly when: string;
}[] = [
  {
    act: "Deploy",
    band: "Needs you now",
    name: "docs",
    on: "Project on edge-7",
    said: "Release 3 failed at check.",
    severity: "bad",
    so: "Visitors still get release 2, as before.",
    when: "59m ago",
  },
  {
    act: "Add its key",
    band: "When you have a moment",
    name: "intranet",
    on: "Project on edge-7",
    said: "edge-7 cannot read its repo yet.",
    severity: "warn",
    so: "Add its deploy key to the repo, read only.",
    when: "2h ago",
  },
];

const LooksMock = () => (
  <Panel className="p-1">
    {LOOKS.map(({ act, band, name, on, said, severity, so, when }) => (
      <div key={name}>
        <Band count={1}>{band}</Band>
        <div className="flex gap-3 px-3 py-2">
          <Monogram name={name} />
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-2">
              <span>{name}</span>
              <span className="text-muted truncate text-xs">{on}</span>
              <span className="text-muted ml-auto shrink-0 text-xs">
                {when}
              </span>
            </p>
            <p className="flex gap-2">
              <span className="flex h-5 items-center">
                <Dot severity={severity} />
              </span>
              <span>
                {said} <span className="text-muted">{so}</span>
              </span>
            </p>
            <Press className="mt-2">{act}</Press>
          </div>
        </div>
      </div>
    ))}
  </Panel>
);

const CHANGES = [
  { on: "edge-7", what: "Deploy shop", when: "4m ago", who: "you" },
  {
    on: "build-2",
    what: "Change agents, apps, tools and skills",
    when: "42m ago",
    who: "you",
  },
  { on: "edge-7", what: "Deploy docs", when: "1h ago", who: "Codex" },
  { on: "core-4", what: "Install system updates", when: "7h ago", who: "you" },
] as const;

const ActivityMock = () => (
  <Panel className="p-1">
    <Band count={CHANGES.length}>Today</Band>
    {CHANGES.map(({ on, what, when, who }) => (
      <div className="flex gap-3 px-3 py-2" key={what}>
        <span className="grid size-6 shrink-0 place-items-center">
          <Outline
            className="text-muted size-4"
            name={who === "you" ? "user" : "agents"}
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2">
            <span className="truncate">{what}</span>
            <span className="text-muted ml-auto shrink-0 text-xs tabular-nums">
              {when}
            </span>
          </p>
          <p className="text-muted flex gap-2">
            <span>Done</span>
            <span>
              {who} on {on}
            </span>
          </p>
        </div>
      </div>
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
