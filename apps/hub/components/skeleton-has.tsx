import { Card, Frame } from "@/components/frame";
import { Word } from "@/components/skeleton-parts";

/** The size of a row that is shut, and of its line. */
export const FOLD_ROW =
  "relative flex min-h-11 min-w-0 items-center gap-3 px-3 py-2 text-sm";

export const FOLD_LINE =
  "flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 py-1 leading-normal";

const ROWS = [
  ["Agents", 24],
  ["Apps", 30],
  ["Tools", 27],
  ["Skills", 44],
] as const;

/** What a machine has, before it says so or before the code for it is here: four rows, and room for Add. */
export const HasWords = ({ machine }: { machine: string }) => (
  <Frame action={<span className="h-8" />} title={`What ${machine} has`}>
    <Card className="divide-line divide-y" flush>
      {ROWS.map(([label, letters]) => (
        <span className={FOLD_ROW} key={label}>
          <span className="size-3 shrink-0" />
          <span className={FOLD_LINE}>
            <span className="font-heading min-w-20 shrink-0">{label}</span>
            <span className="h-lh min-w-0 flex-[1_1_16rem] self-center">
              <Word letters={letters} />
            </span>
          </span>
        </span>
      ))}
    </Card>
  </Frame>
);
