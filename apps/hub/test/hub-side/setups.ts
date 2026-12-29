import { membersIn } from "../../../../packages/cli/src/hub/people.ts";
import { seeded } from "../../../../packages/cli/test/search/search.ts";
import { machineOver } from "../../../../packages/cli/test/support/devboxd.ts";
import { githubSettings } from "../../../../packages/cli/test/support/github.ts";
import {
  databaseOver,
  memorySql,
} from "../../../../packages/cli/test/support/record.ts";
import { askForSetups, HUB_MACHINES } from "../support/setups-asks.ts";

const seeds = process.argv.slice(2);

const hub = () => {
  const { people } = membersIn(
    databaseOver(memorySql()),
    githubSettings("https://hub.example.com")
  );

  people.add({ id: "4242", login: "user-4242", role: "owner" }, 0);

  return machineOver({ people, others: HUB_MACHINES.slice(1) });
};

const told = await Promise.all(
  seeds.map(async (seed) => {
    const { ask } = hub();

    return await askForSetups(
      async (method, path, body) => {
        const reply = await ask(method, path, {
          body: body === undefined ? "" : JSON.stringify(body),
        });

        return { body: String(reply.body), status: reply.status };
      },
      seeded(Number(seed)),
      120
    );
  })
);

process.stdout.write(JSON.stringify(told));
