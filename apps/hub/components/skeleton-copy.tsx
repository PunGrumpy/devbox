import { PAIR_GRID } from "@/components/copy-setup";
import { Card, CardFoot, Section } from "@/components/frame";
import { PickList, Settled } from "@/components/pick-list";
import { Skeleton, Word } from "@/components/skeleton-parts";
import { TOOL_SELECT } from "@/components/tab-parts";
import { COPY_TITLE } from "@/lib/copy-setup";
import type { Route } from "@/lib/route";
import { fadeAt, FEW } from "@/lib/skeleton";

const SIDES = ["from", "to"] as const;
const LABEL = { from: "From", to: "To" } as const;

/** Copy a setup before the hub has answered. Its address says which two machines it is about. */
export const CopySetupSkeleton = (
  route: Extract<Route, { kind: "copy-setup" }>
) => (
  <div className="@container flex max-w-(--measure) flex-col gap-6">
    <Card flush>
      <div className={PAIR_GRID}>
        {SIDES.map((side) => (
          <span className="contents" key={side}>
            <span className="text-muted text-sm">{LABEL[side]}</span>
            <span className={TOOL_SELECT}>
              <Skeleton className="size-4" />
              {route[side] === undefined ? (
                <Word letters={12} />
              ) : (
                <span className="truncate">{route[side]}</span>
              )}
              <span className="size-3" />
            </span>
          </span>
        ))}
      </div>
      {route.from === undefined || route.to === undefined ? (
        <CardFoot note={<Word letters={36} />} />
      ) : (
        <CardFoot
          note={
            <span className="flex flex-col">
              <Word letters={44} />
              <Word letters={36} />
            </span>
          }
        >
          <Skeleton className="h-9 w-32 rounded-full" />
        </CardFoot>
      )}
    </Card>
    <Section title={COPY_TITLE.agents}>
      <PickList full>
        {FEW.slice(0, 3).map((name, index) => (
          <Settled key={name}>
            <span
              className="flex w-full items-center gap-2"
              style={fadeAt(index, 3)}
            >
              <Skeleton className="size-4" />
              <Word letters={name} />
            </span>
          </Settled>
        ))}
      </PickList>
    </Section>
  </div>
);
