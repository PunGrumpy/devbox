import { PANEL } from "@/components/frame";
import { HubLogo } from "@/components/icons";
import { Brand } from "@/components/sidebar";
import { waiting } from "@/lib/machines";

/**
 * A grey block where something is loading, with a sheen that crosses it every 1.5 seconds and
 * stands still when motion is reduced. Give it the size and the corners of what it stands for, so
 * nothing moves when that arrives.
 */
export const Skeleton = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={`skeleton ${className}`} />
);

const NAV = ["w-18", "w-20", "w-14", "w-16"];

const ROWS = ["w-24", "w-20", "w-28", "w-16"];

const COLUMNS = ["w-28", "w-10", "w-14", "w-12", "w-16", "w-24"];

/**
 * The page while the hub has not answered once: the sidebar, the bar over the page and a machine
 * list, each a grey block the size of what comes. A screen reader hears one sentence instead.
 */
export const HubSkeleton = () => (
  <div
    aria-busy="true"
    className="side:grid side:grid-cols-[15rem_minmax(0,1fr)] min-h-dvh"
  >
    <output className="sr-only">{waiting(false)}</output>
    <aside className="max-side:hidden flex h-dvh flex-col gap-5 pt-5 pr-3 pb-4 pl-5">
      <Brand />
      <Skeleton className="h-8 rounded-full" />
      <div className="flex flex-col">
        {NAV.map((width) => (
          <span className="flex h-8 items-center gap-2.5 px-2" key={width}>
            <Skeleton className="size-3.5" />
            <Skeleton className={`h-3.5 ${width}`} />
          </span>
        ))}
      </div>
      <Skeleton className="mt-auto ml-2 h-3 w-28" />
    </aside>
    <main className="edge rounded-panel side:m-2 side:ml-0 m-2 min-w-0">
      <div className="border-rule-half side:px-6 flex h-13 items-center gap-3 border-b px-4">
        <HubLogo className="side:hidden size-6" />
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="max-side:hidden ml-auto h-7.5 w-36 rounded-full" />
      </div>
      <div className="side:px-6 side:pt-7 side:pb-8 flex flex-col gap-4 px-4 py-5">
        <div className="mb-2 flex items-center gap-2">
          <Skeleton className="mr-auto h-8 w-28" />
          <Skeleton className="h-7.5 w-24 rounded-full" />
        </div>
        <Skeleton className="rounded-panel h-10" />
        <div className={`${PANEL} overflow-hidden`}>
          <div className="border-rule flex items-center border-b px-3.5 py-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="ml-auto h-7 w-28 rounded-full" />
          </div>
          <div>
            {ROWS.map((name) => (
              <div
                className="border-rule-half flex h-10 items-center justify-between gap-6 border-t px-3.5 first:border-t-0"
                key={name}
              >
                <Skeleton className={`h-3.5 ${name}`} />
                {COLUMNS.map((width) => (
                  <Skeleton
                    className={`max-side:hidden h-3.5 ${width}`}
                    key={width}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  </div>
);
