import { nightMarket } from "@/world/market";

import { runSearch } from "../../../../packages/cli/test/search/runner";
import { searching } from "../../../../packages/cli/test/search/search";
import type { Look } from "../../../../packages/cli/test/search/search";
import { house, kitchen, port, works } from "../support/worlds";
import { add } from "./add";
import { addMachine } from "./add-machine";
import { command } from "./command";
import { databases } from "./databases";
import { log } from "./log";
import { noticePlaces } from "./notice-places";
import { people } from "./people";
import { projects } from "./projects";
import { setup } from "./setup";
import { setupFolders } from "./setup-folders";
import { sidebar } from "./sidebar";
import { store } from "./store";
import { topology } from "./topology";
import { views } from "./views";
import { worldOf } from "./world";

const SEARCHES = new Map<string, Look>([
  ["add", searching(add)],
  ["add-machine", searching(addMachine)],
  ["store", searching(store)],
  ["setup", searching(setup)],
  ["setup-folders", searching(setupFolders)],
  ["log", searching(log)],
  ["command", searching(command)],
  ["views", searching(views)],
  ["databases", searching(databases)],
  ["projects", searching(projects)],
  ["people", searching(people)],
  ["notice-places", searching(noticePlaces)],
  ["topology", searching(topology)],
  ["sidebar", searching(sidebar)],
  ["night-market", searching(worldOf(nightMarket))],
  ["headquarters", searching(worldOf(house))],
  ["factory-line", searching(worldOf(works))],
  ["restaurant", searching(worldOf(kitchen))],
  ["launch-site", searching(worldOf(port))],
]);

process.exit(await runSearch(SEARCHES));
