import { z } from "zod";

import { membersIn } from "../../../../packages/cli/src/hub/people.ts";
import {
  machineOver,
  workerOver,
} from "../../../../packages/cli/test/support/devboxd.ts";
import { githubSettings } from "../../../../packages/cli/test/support/github.ts";
import {
  databaseOver,
  memorySql,
} from "../../../../packages/cli/test/support/record.ts";
import type { DotfilesHere } from "../../../../packages/machine/src/vitals.ts";
import { askForDotfiles } from "../support/dotfiles-asks.ts";

const { people } = membersIn(
  databaseOver(memorySql()),
  githubSettings("https://hub.example.com")
);

people.add({ id: "4242", login: "user-4242", role: "owner" }, 0);

const { ask } = machineOver({ people });

const told = await askForDotfiles(async (method, path, body) => {
  const reply = await ask(method, path, {
    body: body === undefined ? "" : JSON.stringify(body),
  });

  return { body: String(reply.body), status: reply.status };
});

const has = z
  .array(z.custom<DotfilesHere | null>())
  .parse(await Bun.stdin.json());

const snapshots = await Promise.all(
  has.map(async (dotfiles) => {
    const { body } = await workerOver({ has: dotfiles }).ask(
      "GET",
      "/api/machines"
    );

    return String(body);
  })
);

process.stdout.write(JSON.stringify({ snapshots, told }));
