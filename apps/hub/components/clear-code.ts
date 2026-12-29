import { Answer, Question } from "@/components/clear-asked";
import type { HubParts } from "@/components/hub-parts";
import { lend } from "@/components/storage-hub";
import { storageStore } from "@/components/storage-own";
import { wordsOf } from "@/lib/storage-answer";
import { seenOf } from "@/lib/storage-view";

/** All that Clear space needs once somebody presses it, for a hub that lends it `parts` of itself. */
export const clearCode = (parts: HubParts) => {
  lend(parts);

  return {
    Answer,
    Question,
    seenOf,
    wordsOf,
    storageStore: storageStore(),
  };
};
