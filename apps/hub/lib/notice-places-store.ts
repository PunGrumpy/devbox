import { helpPart } from "@/components/help-part";
import { createListStore } from "@/lib/list-store";
import { requestNoticePlaces } from "@/lib/notice-places";
import { markSignedOut } from "@/lib/store";

/**
 * Where the hub sends notices. A list that says the hub cannot keep one waits for the words about
 * it, so nothing on the page moves for them.
 */
export const noticePlacesStore = createListStore(async () => {
  const answer = await requestNoticePlaces();

  if (answer.ok && !answer.value.canSave) {
    await helpPart.ask();
  }

  return answer;
}, markSignedOut);
