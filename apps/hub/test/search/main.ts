import { runSearch } from "../../../../packages/cli/test/search/runner";
import { searching } from "../../../../packages/cli/test/search/search";
import type { Look } from "../../../../packages/cli/test/search/search";
import { activity } from "./activity";
import { addMachine } from "./add-machine";
import { answers } from "./answers";
import { command } from "./command";
import { databases } from "./databases";
import { fleet } from "./fleet";
import { log } from "./log";
import { noticePlaces } from "./notice-places";
import { people } from "./people";
import { projects } from "./projects";
import { roles } from "./roles";
import { server } from "./server";
import { setup } from "./setup";
import { store } from "./store";
import { views } from "./views";

const SEARCHES = new Map<string, Look>([
  ["add-machine", searching(addMachine)],
  ["store", searching(store)],
  ["setup", searching(setup)],
  ["log", searching(log)],
  ["command", searching(command)],
  ["views", searching(views)],
  ["activity", searching(activity)],
  ["fleet", searching(fleet)],
  ["answers", searching(answers)],
  ["databases", searching(databases)],
  ["projects", searching(projects)],
  ["roles", searching(roles)],
  ["server", searching(server)],
  ["people", searching(people)],
  ["notice-places", searching(noticePlaces)],
]);

process.exit(await runSearch(SEARCHES));
