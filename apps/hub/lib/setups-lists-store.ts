import { createListStore } from "@/lib/list-store";
import { refreshWithPage } from "@/lib/part-refresh";
import { requestLists, withFolders } from "@/lib/setups-lists";
import { getHubState, markSignedOut } from "@/lib/store";

const heard = () => getHubState().snapshot?.machines ?? [];

/** The list of skills of every machine, asked for while a setup shows and forgotten after. */
export const listsStore = createListStore(
  async () => await requestLists(heard()),
  markSignedOut
);

/** The machines of the hub as they are now, each with what is known of its skills folder. */
export const machinesNow = () => {
  const { rows, why } = listsStore.getState();

  return withFolders(heard(), rows, why !== null);
};

refreshWithPage(listsStore.refresh);
