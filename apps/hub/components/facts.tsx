import type { PropsWithChildren } from "react";

import { SystemMark } from "@/components/brand";
import { UNDERLINED_LINK } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

/** One thing that does not change by itself, beside what does, in a `Facts`. */
export const Fact = ({
  children,
  label,
}: PropsWithChildren<{ label: string }>) => (
  <div className="flex max-w-full min-w-0 items-start gap-2">
    <dt className="text-muted w-20 shrink-0 @lg:w-auto @4xl:w-20">{label}</dt>
    <dd className="flex min-w-0 items-center gap-2">{children}</dd>
  </div>
);

/** The facts of a project or a database: a list where it is narrow, a line or two where it is not, and a column at the right of a wide page. */
export const Facts = ({ children }: PropsWithChildren) => (
  <dl className="flex min-w-0 flex-col gap-x-8 gap-y-3 text-sm @lg:flex-row @lg:flex-wrap @4xl:flex-col @4xl:flex-nowrap">
    {children}
  </dl>
);

interface RunsOnProps {
  /** The machine as the hub knows it, or null when it does not list it. */
  machine: Machine | null;
  name: string;
  online: boolean;
}

/** The machine something runs on, as the way to that machine's page. */
export const RunsOn = ({ machine, name, online }: RunsOnProps) =>
  machine === null ? (
    <>
      <Clipped>{name}</Clipped>
      <span className="text-muted shrink-0">Not on this hub</span>
    </>
  ) : (
    <>
      <SystemMark machine={machine} />
      <PageLink
        className={`${UNDERLINED_LINK} min-w-0`}
        href={hrefOf({ name, kind: "machine", tab: "overview" })}
      >
        <Clipped>{name}</Clipped>
      </PageLink>
      {online ? null : <span className="text-muted shrink-0">Offline</span>}
    </>
  );
