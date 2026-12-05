import { z } from "zod";

import type { FetchLike } from "@/lib/auth";

const seriesSchema = z.array(z.number().nullable());

const hoursSchema = z.object({ average: seriesSchema, peak: seriesSchema });

const monthSchema = z.object({
  hourAt: z.string(),
  vitals: z.record(
    z.string(),
    z.object({
      cpu: hoursSchema,
      disk: hoursSchema,
      load: hoursSchema,
      memory: hoursSchema,
      network: hoursSchema,
    })
  ),
});

/**
 * Each machine's usage hour by hour for up to 30 days, newest last. Every machine's rows end with
 * the hour that began at `hourAt`, so far as the hub has sampled it.
 */
export type Month = z.infer<typeof monthSchema>;

/** How often the page asks for the month again while a chart shows it. */
export const MONTH_POLL_MS = 5 * 60_000;

const HTTP_UNAUTHORIZED = 401;

/** What the page has of the month: asked for, read, or failed when the hub did not answer with one. */
export type MonthAnswer =
  | { readonly kind: "asked" }
  | { readonly kind: "failed" }
  | { readonly kind: "read"; readonly month: Month };

/** Asks the hub for its month. */
export const requestMonth = async (request: FetchLike = fetch) => {
  try {
    const response = await request("/api/month", { cache: "no-store" });

    if (response.status === HTTP_UNAUTHORIZED) {
      return { kind: "signed-out" } as const;
    }

    const read = monthSchema.safeParse(
      response.ok ? await response.json() : null
    );

    return read.success
      ? ({ kind: "read", month: read.data } satisfies MonthAnswer)
      : ({ kind: "failed" } satisfies MonthAnswer);
  } catch {
    return { kind: "failed" } satisfies MonthAnswer;
  }
};
