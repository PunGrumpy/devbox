import type { PropsWithChildren } from "react";

import { useTab } from "@/lib/files-tab";

const TAB = "flex min-w-0 flex-col gap-8";

const PAGE = `@container mx-auto w-full max-w-256 side:pt-2 ${TAB}`;

/** The column of the pages about files, a size container for all that is in it unless a tab is around it. */
export const DotColumn = ({ children }: PropsWithChildren) => (
  <div className={useTab() === null ? PAGE : TAB}>{children}</div>
);
