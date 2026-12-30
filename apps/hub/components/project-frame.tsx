import type { PropsWithChildren, ReactNode } from "react";

interface ProjectBodyProps extends PropsWithChildren {
  facts: ReactNode;
}

/**
 * What a project's or a database's Overview holds: everything that changes, then its facts. Where there is room for
 * both, the facts stand at the right and stay there while the rest scrolls.
 */
export const ProjectBody = ({ children, facts }: ProjectBodyProps) => (
  <div className="@container">
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-6 @5xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="@container flex min-w-0 flex-col gap-6">{children}</div>
      <div className="beside @5xl:sticky">{facts}</div>
    </div>
  </div>
);
