import { beforeAll, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

const walkedSchema = z.object({
  apart: z.array(z.string()),
  newest: z.number(),
  whole: z.number(),
});

const SLOW_MACHINE_MS = 60_000;

let walked: z.infer<typeof walkedSchema> | null = null;

beforeAll(async () => {
  const ran = Bun.spawn([
    process.execPath,
    path.join(import.meta.dir, "hub-side", "samples.ts"),
  ]);

  walked = walkedSchema.parse(await new Response(ran.stdout).json());
}, SLOW_MACHINE_MS);

test("a page that asks only for new samples holds what one opened now is sent, whatever the hub went through", () => {
  expect(walked?.apart).toEqual([]);
  expect(walked?.newest).toBeGreaterThan(0);
  expect(walked?.whole).toBeGreaterThan(0);
});
