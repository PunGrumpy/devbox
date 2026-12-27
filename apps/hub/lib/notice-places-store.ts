import type { FetchLike } from "@/lib/auth";
import { createListStore } from "@/lib/list-store";
import { requestNoticePlaces } from "@/lib/notice-places";
import { markSignedOut } from "@/lib/store";

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const noticePlacesStore = createListStore(
  async () => await requestNoticePlaces(ask),
  markSignedOut
);
