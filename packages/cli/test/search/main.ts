import { actions } from "./actions.ts";
import { auth } from "./auth.ts";
import { backupSetup } from "./backup-setup.ts";
import { backup } from "./backup.ts";
import { cloudflareLogin } from "./cloudflare-login.ts";
import { cloudflare } from "./cloudflare.ts";
import { connections } from "./connections.ts";
import { daemon } from "./daemon.ts";
import { databases, restores } from "./databases.ts";
import { disks } from "./disks.ts";
import { dotfiles } from "./dotfiles.ts";
import { fields } from "./fields.ts";
import { history } from "./history.ts";
import { hub } from "./hub.ts";
import { joining } from "./joining.ts";
import { kept } from "./kept.ts";
import { migrate } from "./migrate.ts";
import { people } from "./people.ts";
import { places } from "./places.ts";
import { projects } from "./projects.ts";
import { proxy } from "./proxy.ts";
import { record } from "./record.ts";
import { redaction } from "./redaction.ts";
import { repo } from "./repo.ts";
import { runSearch } from "./runner.ts";
import { runs } from "./runs.ts";
import { searching } from "./search.ts";
import type { Look } from "./search.ts";
import { settingUp } from "./setting-up.ts";
import { setupWaits } from "./setup-waits.ts";
import { signed } from "./signed.ts";
import { skillAsides } from "./skill-asides.ts";
import { skillFolders } from "./skill-folders.ts";
import { skillLists } from "./skill-lists.ts";
import { skillPresses } from "./skill-presses.ts";
import { storage } from "./storage.ts";
import { tools } from "./tools.ts";
import { up } from "./up.ts";
import { visitors } from "./visitors.ts";
import { worker } from "./worker.ts";
import { workspace } from "./workspace.ts";

const SEARCHES = new Map<string, Look>([
  ["signed", searching(signed)],
  ["runs", searching(runs)],
  ["daemon", searching(daemon)],
  ["joining", searching(joining)],
  ["up", searching(up)],
  ["fields", searching(fields)],
  ["redaction", searching(redaction)],
  ["backup", searching(backup)],
  ["backup-setup", searching(backupSetup)],
  ["cloudflare", searching(cloudflare)],
  ["cloudflare-login", searching(cloudflareLogin)],
  ["auth", searching(auth)],
  ["history", searching(history)],
  ["hub", searching(hub)],
  ["worker", searching(worker)],
  ["actions", searching(actions)],
  ["workspace", searching(workspace)],
  ["projects", searching(projects)],
  ["databases", searching(databases)],
  ["restore", searching(restores)],
  ["proxy", searching(proxy)],
  ["setting-up", searching(settingUp)],
  ["kept", searching(kept)],
  ["migrate", searching(migrate)],
  ["people", searching(people)],
  ["places", searching(places)],
  ["record", searching(record)],
  ["disks", searching(disks)],
  ["repo", searching(repo)],
  ["storage", searching(storage)],
  ["connections", searching(connections)],
  ["visitors", searching(visitors)],
  ["dotfiles", searching(dotfiles)],
  ["tools", searching(tools)],
  ["skill-folders", searching(skillFolders)],
  ["skill-lists", searching(skillLists)],
  ["skill-presses", searching(skillPresses)],
  ["skill-asides", searching(skillAsides)],
  ["setup-waits", searching(setupWaits)],
]);

process.exit(await runSearch(SEARCHES));
