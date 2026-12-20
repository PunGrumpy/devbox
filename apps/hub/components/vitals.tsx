import type { Level } from "@/lib/machines";

const FILL = {
  high: "bg-destructive",
  ok: "bg-muted",
  warning: "bg-severity-warning",
} satisfies Record<Level, string>;

interface FillProps {
  className: string;
  fill: number;
  level: Level;
}

/** The filled part of a reading's track, in the colour of its level. */
export const Fill = ({ className, fill, level }: FillProps) => (
  <span
    className={`block h-full ${className} ${FILL[level]}`}
    style={{ width: `${fill}%` }}
  />
);
