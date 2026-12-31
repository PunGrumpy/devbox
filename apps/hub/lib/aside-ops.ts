import { z } from "zod";

import type { askOnce } from "@/lib/ask-once";
import type { jsonIn, opPath, settle } from "@/lib/ops";
import type { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_PRECONDITION_FAILED = 412;

const toldSchema = z.object({
  act: z.enum(["off", "back"]),
  left: z.number(),
  links: z.number(),
});

/** What came of a press, as `AsideTold` in packages/machine/src/skill-aside.ts has it. */
export type AsideTold = z.infer<typeof toldSchema>;

/** Which of the list with that `rev`, by place: a name would reach the machine's log. */
export interface AsideAsk {
  readonly act: AsideTold["act"];
  readonly at: number;
  readonly list: string;
}

interface Hub {
  readonly askOnce: typeof askOnce;
  readonly jsonIn: typeof jsonIn;
  readonly opPath: typeof opPath;
  readonly settle: typeof settle;
  readonly WAIT_MS: Pick<typeof WAIT_MS, "aside">;
}

/**
 * Has `machine` take a skill off, or put one back. The answer is what came of it, or what the hub
 * says when the machine has another list since, which does nothing.
 */
export const askAside = async (hub: Hub, machine: string, asked: AsideAsk) =>
  await hub.settle(
    hub.askOnce(hub.opPath(machine, "aside"), {
      body: JSON.stringify(asked),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(hub.WAIT_MS.aside),
    }),
    (status, { error }, body) => {
      if (status === HTTP_PRECONDITION_FAILED && error !== undefined) {
        return { isOld: true, message: error } as const;
      }

      const told =
        status === HTTP_OK
          ? toldSchema.safeParse(hub.jsonIn(body)).data
          : undefined;

      return told === undefined ? null : ({ isOld: false, told } as const);
    },
    `${machine} did not ${asked.act === "off" ? "take it off" : "put it back"}.`,
    `${machine} may have ${asked.act === "off" ? "taken it off" : "put it back"}. This list is read again, and shows whether it did.`
  );
