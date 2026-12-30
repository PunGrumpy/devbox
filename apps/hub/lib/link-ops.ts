import { z } from "zod";

import type { askOnce } from "@/lib/ask-once";
import type { jsonIn, opPath, settle } from "@/lib/ops";
import type { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_PRECONDITION_FAILED = 412;

const toldSchema = z.object({
  accounts: z.array(z.object({ at: z.number(), count: z.number() })),
  act: z.enum(["link", "unlink"]),
  left: z.record(z.string(), z.number()),
  skills: z.number(),
});

/** What came of a press, as `LinkTold` in packages/machine/src/skill-link.ts has it. */
export type LinkTold = z.infer<typeof toldSchema>;

/** Which of the list with that `rev`, by place: a name would reach the machine's log. */
export interface LinkAsk {
  readonly accounts: "all" | readonly number[];
  readonly act: LinkTold["act"];
  readonly list: string;
  readonly skills: "all" | readonly number[];
}

interface Hub {
  readonly askOnce: typeof askOnce;
  readonly jsonIn: typeof jsonIn;
  readonly opPath: typeof opPath;
  readonly settle: typeof settle;
  readonly WAIT_MS: Pick<typeof WAIT_MS, "link">;
}

/**
 * Has `machine` link skills for accounts, or take back what a press linked. The answer is what came
 * of it, or what the hub says when the machine has another list since, which does nothing.
 */
export const askLink = async (hub: Hub, machine: string, asked: LinkAsk) =>
  await hub.settle(
    hub.askOnce(hub.opPath(machine, "link"), {
      body: JSON.stringify(asked),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(hub.WAIT_MS.link),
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
    `${machine} did not ${asked.act === "link" ? "link them" : "take them back"}.`,
    `${machine} may have ${asked.act === "link" ? "linked them" : "taken them back"}. This list is read again, and shows whether it did.`
  );
