import { latencyBands } from "@/lib/latency";
import { NO_HISTORY } from "@/lib/machines";

export const flat = (length: number, value: number | null) =>
  Array.from({ length }, () => value);

export const NO_LATENCY = {
  bands: latencyBands([[]], 60),
  note: NO_HISTORY,
  percentiles: null,
  readouts: [],
};

/** The points of the line `html` draws. */
export const lineOf = (html: string) =>
  /<path class="stroke-current" d="(?<d>[^"]*)"/u.exec(html)?.groups?.d ?? "";
