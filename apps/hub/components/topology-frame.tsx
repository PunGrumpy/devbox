import type { PropsWithChildren } from "react";

/** What the map's search field finds, which is also its placeholder. */
export const FIND_LABEL = "Find on the map";

/** The line over the map: what is on it at the left, and the field that finds a thing at the right. */
export const MapBar = ({ children }: PropsWithChildren) => (
  <div className="mb-3 flex min-h-8 items-center justify-between gap-3 @max-[40rem]:flex-wrap @max-[40rem]:*:max-w-none @max-[40rem]:*:basis-full">
    {children}
  </div>
);
