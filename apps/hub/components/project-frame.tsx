import type { PropsWithChildren, ReactNode } from "react";

interface ProjectHeadProps extends PropsWithChildren {
  name: string;
}

/** A project's name as its page's title, as a machine's page has its own, with how it stands beside it. */
export const ProjectHead = ({ children, name }: ProjectHeadProps) => (
  <header className="flex flex-wrap items-center gap-3">
    <h1 className="font-heading side:text-2xl min-w-0 text-lg wrap-anywhere">
      {name}
    </h1>
    {children}
  </header>
);

interface ProjectBodyProps extends PropsWithChildren {
  facts: ReactNode;
}

/**
 * What is under a project's name: its facts, then everything that changes. Where there is room for
 * both, the facts stand at the right and stay there while the rest scrolls.
 */
export const ProjectBody = ({ children, facts }: ProjectBodyProps) => (
  <div className="@container">
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-6 @4xl:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="@4xl:sticky @4xl:top-6 @4xl:order-last">{facts}</div>
      <div className="@container flex min-w-0 flex-col gap-6">{children}</div>
    </div>
  </div>
);
