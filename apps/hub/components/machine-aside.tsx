import { useId } from "react";
import type { PropsWithChildren } from "react";

import { UntrustedNote } from "@/components/actions";
import { UNDERLINED_LINK } from "@/components/frame";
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
      className="hover:bg-wash text-nav rounded-panel grid min-h-8.5 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 px-2.5 py-1.5 transition-[background-color] duration-(--speed-quick)"
      href={href}
    >
      <Solid className="text-soft size-4 shrink-0" name={JUMP_ICON[key]} />
      <span className="text-ink truncate">{label}</span>
      <span className="text-soft whitespace-nowrap tabular-nums">{state}</span>
      <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
      {note === null ? null : (
        <span className="text-soft col-span-2 col-start-2 mt-0.5 flex items-center gap-1.5 text-xs">
          <SeverityMark severity={note.tone} />
          {note.text}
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
                  className={UNDERLINED_LINK}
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
        <ul className="-mx-2.5 -my-1.5 flex flex-col gap-0.5">
          {jumpRows(machine, now).map((row) => (
            <Jump key={row.key} row={row} />
          ))}
        </ul>
      </AsideSection>
      <HubLink {...props} />
    </aside>
  );
};
