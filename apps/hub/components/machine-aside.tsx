import { useId } from "react";
import type { PropsWithChildren } from "react";

import { UntrustedNote } from "@/components/actions";
import { RingGauge } from "@/components/gauge";
import { ChevronIcon, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { hubLinkLines, jumpRows, usageRows } from "@/lib/aside";
import type { HubLinkLine, JumpRow } from "@/lib/aside";
import { DAEMON_README } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { needsUpdate } from "@/lib/version";

interface AsideSectionProps extends PropsWithChildren {
  title: string;
  titleShown?: boolean;
}

const AsideSection = ({
  children,
  title,
  titleShown = true,
}: AsideSectionProps) => {
  const id = useId();

  return (
    <section
      aria-labelledby={id}
      className="border-rule-half flex flex-col gap-3 py-5 not-first:border-t first:pt-0"
    >
      <h2 className={titleShown ? "text-nav text-ink" : "sr-only"} id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
};

const Usage = ({ machine }: { machine: Machine }) => {
  const rows = usageRows(machine);

  return rows.length === 0 ? null : (
    <AsideSection title="Usage">
      <ul className="flex flex-col gap-3.5">
        {rows.map(({ key, label, level, percent, text }) => (
          <li className="flex items-start gap-3" key={key}>
            <span className="mt-0.5 flex">
              <RingGauge
                label={label}
                level={level}
                percent={percent}
                said={key === "cpu" ? text : `${text}, ${percent}%`}
                size="small"
              />
            </span>
            <span className="text-nav flex min-w-0 flex-col leading-snug">
              <span aria-hidden="true">{label}</span>
              <span className="text-soft tabular-nums">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </AsideSection>
  );
};

const JUMP_ICON = {
  activity: "activity",
  agents: "agents",
  logs: "logs",
  network: "network",
  services: "services",
  updates: "updates",
  workspace: "workspace",
} satisfies Record<JumpRow["key"], SolidName>;

const Jump = ({ row: { href, key, label, note, state } }: { row: JumpRow }) => (
  <li>
    <PageLink
      className="hover:bg-wash text-nav press flex h-8.5 items-center gap-2.5 rounded-full px-2.5 transition-[background-color] duration-(--speed-quick)"
      href={href}
    >
      <Solid className="text-soft size-4 shrink-0" name={JUMP_ICON[key]} />
      <span className="text-ink">{label}</span>
      <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
      {state === null ? null : (
        <span className="text-soft shrink-0 tabular-nums">{state}</span>
      )}
      {note === null ? null : (
        <span className="text-soft ml-auto flex min-w-0 items-center gap-1.5 text-xs">
          <SeverityMark severity={note.tone} />
          <span className="truncate">{note.text}</span>
        </span>
      )}
    </PageLink>
  </li>
);

const LINE_ICON = {
  agents: "link",
  daemon: "plug",
  latency: "timer",
  trust: "shield",
} satisfies Record<HubLinkLine["key"], SolidName>;

interface HubLinkProps {
  hubKey: string | null;
  latest: string | null;
  machine: Machine;
  now: number;
  p50: number | null;
}

const HubLink = ({ hubKey, latest, machine, now, p50 }: HubLinkProps) => (
  <AsideSection title="Hub link">
    <ul className="text-nav flex flex-col gap-2.5 leading-snug">
      {hubLinkLines(machine, now, p50).map(({ key, off, text }) => (
        <li className="flex items-start gap-2.5" key={key}>
          <Solid
            className="text-muted mt-0.5 size-4 shrink-0"
            name={LINE_ICON[key]}
          />
          <span className={`min-w-0 ${off ? "text-soft" : "text-ink"}`}>
            {text}
            {key === "trust" ? (
              <UntrustedNote
                hubKey={hubKey}
                name={machine.name}
                show={
                  needsUpdate(machine, latest) && machine.spoke === "untrusted"
                }
              />
            ) : null}
            {key === "daemon" ? (
              <>
                {". "}
                <a
                  className="text-ink decoration-rule underline underline-offset-4 hover:decoration-current"
                  href={DAEMON_README}
                  rel="noreferrer"
                  target="_blank"
                >
                  Install it as root
                </a>
              </>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  </AsideSection>
);

/**
 * The right side of a machine's Overview, as ServerOS's machine page has it: what the machine
 * uses as small rings, a way to each of its tabs with that tab's state in a few words, and how it
 * and this hub stand with each other. A reading it did not send is left out.
 */
export const MachineAside = (props: HubLinkProps) => {
  const { machine, now } = props;

  return (
    <aside
      aria-label={`${machine.name} at a glance`}
      className="border-rule-half flex flex-col max-[68.75rem]:mx-(--page-x) max-[68.75rem]:border-t max-[68.75rem]:pt-5 min-[68.75rem]:border-l min-[68.75rem]:px-5 min-[68.75rem]:pt-5"
    >
      <Usage machine={machine} />
      <AsideSection title={`More of ${machine.name}`} titleShown={false}>
        <ul className="-my-0.5 flex flex-col gap-0.5">
          {jumpRows(machine, now).map((row) => (
            <Jump key={row.key} row={row} />
          ))}
        </ul>
      </AsideSection>
      <HubLink {...props} />
    </aside>
  );
};
