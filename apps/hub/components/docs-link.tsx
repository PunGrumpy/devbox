import type { PropsWithChildren } from "react";

import { UNDERLINED_LINK } from "@/components/frame";
import { DOCS } from "@/lib/integrations";

interface DocsLinkProps extends PropsWithChildren {
  /** The page of the docs and the part of it, such as `databases.md#back-it-up`. */
  to: string;
}

/** A way to the part of the docs that says the rest. */
export const DocsLink = ({ children, to }: DocsLinkProps) => (
  <a
    className={UNDERLINED_LINK}
    href={`${DOCS}/${to}`}
    rel="noreferrer"
    target="_blank"
  >
    {children}
  </a>
);
