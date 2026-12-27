import { actions } from "./actions.ts";
import { auth } from "./auth.ts";
import { backup } from "./backup.ts";
import { cloudflareLogin } from "./cloudflare-login.ts";
import { cloudflare } from "./cloudflare.ts";
import { daemon } from "./daemon.ts";
import { fields } from "./fields.ts";
import { history } from "./history.ts";
import { hubLink } from "./hub-link.ts";
import { hub } from "./hub.ts";
import { joining } from "./joining.ts";
import { migrate } from "./migrate.ts";
import { proxy } from "./proxy.ts";
import { redaction } from "./redaction.ts";
import { runSearch } from "./runner.ts";
import { runs } from "./runs.ts";
import { searching } from "./search.ts";
import type { Look } from "./search.ts";
import { settingUp } from "./setting-up.ts";
import { signed } from "./signed.ts";
import { up } from "./up.ts";
import { worker } from "./worker.ts";
import { workspace } from "./workspace.ts";

const SEARCHES = new Map<string, Look>([
  ["signed", searching(signed)],
  ["runs", searching(runs)],
  ["daemon", searching(daemon)],
  ["joining", searching(joining)],
  ["hub-link", searching(hubLink)],
  ["up", searching(up)],
  ["fields", searching(fields)],
  ["redaction", searching(redaction)],
  ["backup", searching(backup)],
  ["cloudflare", searching(cloudflare)],
  ["cloudflare-login", searching(cloudflareLogin)],
  ["auth", searching(auth)],
  ["history", searching(history)],
  ["hub", searching(hub)],
  ["worker", searching(worker)],
  ["actions", searching(actions)],
  ["workspace", searching(workspace)],
  ["proxy", searching(proxy)],
  ["setting-up", searching(settingUp)],
  ["migrate", searching(migrate)],
]);

process.exit(await runSearch(SEARCHES));
