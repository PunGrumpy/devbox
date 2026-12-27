import { useId, useLayoutEffect } from "react";
import type { PropsWithChildren } from "react";

import { PANEL, PILL } from "@/components/frame";
import { PageLink } from "@/components/page-link";

interface NoSuchProps extends PropsWithChildren {
  /** The list the thing would be in, and what the way to it is called. */
  list: { readonly href: string; readonly label: string };
  title: string;
}

/**
 * What an address that names nothing the hub knows shows, with the way back to the list. The top bar
 * names no page here, so the page's title is its own. It can take the place of a page that was open
 * when its machine left, so it takes the focus that went with that page.
 */
export const NoSuch = ({ children, list, title }: NoSuchProps) => {
  const id = useId();

  useLayoutEffect(() => {
    if (document.activeElement === document.body) {
      document
        .querySelector<HTMLElement>("#content")
        ?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h1 className="font-heading text-lg" id={id}>
        {title}
      </h1>
      <div className={`${PANEL} flex flex-col items-start gap-3 p-4`}>
        <p className="text-muted max-w-(--measure) text-sm wrap-anywhere">
          {children}
        </p>
        <PageLink className={PILL} href={list.href}>
          {list.label}
        </PageLink>
      </div>
    </section>
  );
};
