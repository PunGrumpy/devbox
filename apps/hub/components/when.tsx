import { exactTime } from "@/lib/activity";
import { ago } from "@/lib/machines";

/** When something was, in words that count on, with the exact time on hover. */
export const When = ({ at, now }: { at: string; now: number }) => (
  <time className="tabular-nums" dateTime={at} title={exactTime(at)}>
    {ago(at, now)}
  </time>
);
