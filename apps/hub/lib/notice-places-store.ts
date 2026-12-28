import { createListStore } from "@/lib/list-store";
import { requestNoticePlaces } from "@/lib/notice-places";
import { markSignedOut } from "@/lib/store";

export const noticePlacesStore = createListStore(
  requestNoticePlaces,
  markSignedOut
);
