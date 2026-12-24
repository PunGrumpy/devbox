import { backup } from "./backup.ts";
import { daemon } from "./daemon.ts";
import { fields } from "./fields.ts";
import { redaction } from "./redaction.ts";
import { runSearch, searching } from "./runner.ts";
import type { Look } from "./runner.ts";
import { runs } from "./runs.ts";
import { signed } from "./signed.ts";
import { up } from "./up.ts";

const SEARCHES = new Map<string, Look>([
  ["signed", searching(signed)],
  ["runs", searching(runs)],
  ["daemon", searching(daemon)],
  ["up", searching(up)],
  ["fields", searching(fields)],
  ["redaction", searching(redaction)],
  ["backup", searching(backup)],
]);

process.exit(await runSearch(SEARCHES));
