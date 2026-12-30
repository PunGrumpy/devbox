/** The column of the pages about setups, a size container for all that is in it. */
export const SETUP_COLUMN =
  "@container mx-auto flex w-full max-w-256 flex-col gap-6 side:pt-2";

/** What a setup's page shows, with what stands beside it, which is over it on a phone. */
export const SETUP_GRID =
  "grid min-w-0 items-start gap-x-12 gap-y-8 @3xl:grid-cols-[minmax(0,1fr)_18.5rem]";

/** What stands beside, which comes first in the page and stays at the right of a wide one. */
export const SETUP_SIDE = "min-w-0 @3xl:col-start-2 @3xl:row-start-1";

export const SETUP_MAIN = "min-w-0 @3xl:col-start-1 @3xl:row-start-1";

/** The machines to choose from, four in a line where there is room for it. */
export const CHIPS = "grid grid-cols-2 gap-2 @2xl:grid-cols-4";
