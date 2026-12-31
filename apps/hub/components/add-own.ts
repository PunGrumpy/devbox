import type { AddToMachine, AddToNew } from "@/components/has-add";
import { hub } from "@/components/has-hub";
import type { createPart } from "@/lib/part";

/** What the code of Add brings. */
export interface AddCode {
  readonly AddToMachine: typeof AddToMachine;
  readonly AddToNew: typeof AddToNew;
}

let made: ReturnType<typeof createPart<AddCode>> | null = null;

/** What Add opens, which a person who only reads what is here does not wait for. */
export const addPart = () => {
  made ??= hub().createPart(async () => await import("@/components/has-add"));

  return made;
};
