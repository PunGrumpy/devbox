import { Skeleton, Word } from "@/components/skeleton-parts";
import { fadeAt } from "@/lib/skeleton";

const HALVES = [
  { title: "Goes", rows: [19, 14] },
  { title: "Stays", rows: [12, 18, 17] },
] as const;

const CARDS = [9, 7] as const;

/** Storage before the hub has answered: the headline, and two machines that fade out. */
export const StorageSkeleton = () => (
  <div className="side:pt-2 mx-auto flex w-full max-w-256 flex-col gap-4 sm:gap-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <span className="block text-2xl">
          <Word letters={17} />
        </span>
        <span className="block min-h-10 text-sm sm:min-h-5">
          <Word letters={38} />
        </span>
      </div>
      <Skeleton className="h-11 w-full rounded-full sm:w-36" />
    </div>
    {CARDS.map((letters, index) => (
      <div
        className="edge rounded-frame @container flex min-w-0 flex-col gap-4 p-4 sm:p-6"
        key={letters}
        style={fadeAt(index, CARDS.length)}
      >
        <div className="flex items-center gap-3">
          <Skeleton className="rounded-chip size-4.5" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">
              <Word letters={letters} />
            </span>
            <span className="block text-xs">
              <Word letters={24} />
            </span>
          </span>
          <span className="text-lg">
            <Word letters={6} />
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3 w-full" />
          <span className="text-xs">
            <Word letters={42} />
          </span>
        </div>
        <div className="grid items-start gap-x-8 gap-y-4 @3xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {HALVES.map(({ rows, title }) => (
            <div className="min-w-0" key={title}>
              <p className="text-muted border-line border-b pt-1 pb-2 text-xs">
                {title}
              </p>
              {rows.map((name) => (
                <span
                  className="border-line flex min-h-14 flex-col justify-center border-b last:border-b-0"
                  key={name}
                >
                  <span className="text-sm">
                    <Word letters={name} />
                  </span>
                  <span className="text-xs">
                    <Word letters={name + 14} />
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);
