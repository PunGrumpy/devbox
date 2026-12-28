import { requestAccess } from "@/lib/access";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

export const accessStore = createListStore(requestAccess, markSignedOut, {
  pollMs: LIST_POLL_MS,
});
