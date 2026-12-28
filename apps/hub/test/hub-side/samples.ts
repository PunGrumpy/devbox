import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import { createHubStore } from "@/lib/store";

import { machinesBody } from "../../../../packages/cli/src/hub/history.ts";
import {
  forget,
  servedMarked,
  tick,
} from "../../../../packages/cli/src/hub/sample.ts";
import { reporting } from "../../../../packages/cli/test/support/hubs.ts";
import { memoryKv } from "../../../../packages/cli/test/support/kv.ts";

const T0 = Date.parse("2026-11-30T12:00:30.000Z");
const MINUTE = 60_000;
const SEEDS = 12;
const STEPS = 70;
const NAMES = ["edge-7", "edge-8", "constructor"];

const randomFrom = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 48_271) % 2_147_483_647;

    return state / 2_147_483_647;
  };
};

const heardAt = (minute: number, name: string) => {
  const heard = reporting(T0 + minute * MINUTE, name);
  const { latest } = heard;

  return {
    ...heard,
    latest: {
      ...latest,
      report: {
        ...latest.report,
        vitals: { ...latest.report.vitals, load: minute / 100 },
      },
    },
  };
};

const historySchema = z.object({
  history: z.object({ since: z.string().optional() }),
});

const walk = async (seed: number) => {
  const random = randomFrom(seed);
  const asked = { whole: 0, newest: 0 };
  let kv = memoryKv();
  let minute = 0;
  let here = NAMES.slice(0, 2);

  const heard = () => here.map((name) => heardAt(minute, name));

  const answer = (url: string) =>
    machinesBody(servedMarked(kv, heard(), T0 + minute * MINUTE), { url });

  const pageOver = () =>
    createHubStore(async (url) => {
      const body = answer(url);

      const { history } = historySchema.parse(JSON.parse(body));

      asked[history.since === undefined ? "whole" : "newest"] += 1;

      return await Promise.resolve(new Response(body));
    });

  const page = pageOver();

  const happen = () => {
    const roll = random();
    const name = NAMES[Math.floor(random() * NAMES.length)] ?? "edge-7";

    if (roll < 0.05) {
      kv = memoryKv();
    } else if (roll < 0.12) {
      forget(kv, name);
    } else if (roll < 0.2) {
      here = NAMES.filter(() => random() < 0.7);
    } else if (roll < 0.23) {
      minute += 700;
    } else if (roll < 0.26) {
      minute -= 2;
    }

    if (roll > 0.85) {
      minute += 3;
    } else {
      minute += roll < 0.6 ? 1 : 3;
      tick(kv, heard(), T0 + minute * MINUTE);
    }
  };

  const step = async (left: number): Promise<string[]> => {
    if (left === 0) {
      return [];
    }

    happen();
    const polled = await page.refresh();
    const opened = await pageOver().refresh();

    return [
      ...(isDeepStrictEqual(
        structuredClone(polled.snapshot?.history),
        structuredClone(opened.snapshot?.history)
      )
        ? []
        : [`seed ${seed}, ${left} steps left`]),
      ...(await step(left - 1)),
    ];
  };

  const apart = await step(STEPS);

  return { apart, ...asked };
};

const walked = await Promise.all(
  Array.from({ length: SEEDS }, async (_, index) => await walk(index + 1))
);

process.stdout.write(
  JSON.stringify({
    apart: walked.flatMap(({ apart }) => apart),
    newest: walked.reduce((sum, { newest }) => sum + newest, 0),
    whole: walked.reduce((sum, { whole }) => sum + whole, 0),
  })
);
