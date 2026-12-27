import { describe, expect, test } from "bun:test";

import {
  ALREADY_CONNECTED,
  CONNECT_UNFINISHED,
  DATABASE_BACKUP_REFUSED,
  DATABASE_CONNECTED,
  DATABASE_DOWN,
  DATABASE_DUMPING,
  DATABASE_NAME_REFUSED,
  DATABASE_REFUSED,
  DATABASE_REMOVE_UNFINISHED,
  DATABASE_SETTLING,
  DATABASE_TAKEN,
  DATABASE_UNWRITTEN,
  ENV_CONNECTED,
  ENV_TAKEN,
  NO_DATABASE,
  NO_DATABASE_BACKUP,
  NO_DOCKER_FOR_DATABASES,
  NOT_CONNECTED,
  PROJECT_CONNECTED,
  VOLUME_LEFT,
  VOLUME_OF_ANOTHER,
} from "@devbox/machine/database.ts";
import { Schema } from "effect";

import type { Reply } from "../src/hub/login.ts";
import { SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const DATABASE = "/api/machines/edge-7/database";

const BACKUP = "/api/machines/edge-7/backup-database";

const COPY = {
  act: "restore",
  database: "copy",
  from: "main",
  engine: "postgresql",
  version: "18",
};

const MAIN = {
  act: "make",
  database: "main",
  engine: "postgresql",
  version: "18",
};

const TAKEN = saying(200, { database: "main" });

const saidIn = (reply: Reply) => ({
  status: reply.status,
  body: readJson(Schema.Unknown, String(reply.body)),
});

const ErrorSaid = Schema.Struct({ error: Schema.String });

describe.each(HUBS)("a database, over %s", (_hub, hubOver) => {
  test("is asked for under the login of who asks, to make one or to update it", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });
    const made = await ask("POST", DATABASE, { body: JSON.stringify(MAIN) });

    const updated = await ask("POST", DATABASE, {
      body: '{"act":"update","database":"main"}',
    });

    expect([saidIn(made), saidIn(updated)]).toEqual([
      { status: 202, body: { database: "main" } },
      { status: 202, body: { database: "main" } },
    ]);
    expect(asked).toEqual([
      { do: "database", ...MAIN, by: "user-4242" },
      { do: "database", act: "update", database: "main", by: "user-4242" },
    ]);
  });

  test("is connected to a project under DATABASE_URL unless another name is asked for, and disconnected", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });
    const WEB = { act: "connect", database: "main", project: "web" };

    const sent = async (body: string) => {
      const reply = await ask("POST", DATABASE, { body });

      return reply.status;
    };

    const usual = await sent(JSON.stringify(WEB));

    const named = await sent(
      JSON.stringify({ ...WEB, env: "MAIN_URL", replace: true })
    );

    const undone = await sent(JSON.stringify({ ...WEB, act: "disconnect" }));

    expect([usual, named, undone]).toEqual([202, 202, 202]);
    expect(asked).toEqual([
      {
        do: "database",
        ...WEB,
        env: "DATABASE_URL",
        replace: "no",
        by: "user-4242",
      },
      {
        do: "database",
        ...WEB,
        env: "MAIN_URL",
        replace: "yes",
        by: "user-4242",
      },
      { do: "database", ...WEB, act: "disconnect", by: "user-4242" },
    ]);
  });

  test("is dumped, and restored into a new one from the newest dump unless another is named", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });
    const main = { act: "dump", database: "main" };

    const replies = [
      await ask("POST", BACKUP, { body: JSON.stringify(main) }),
      await ask("POST", BACKUP, { body: JSON.stringify(COPY) }),
      await ask("POST", BACKUP, {
        body: JSON.stringify({
          ...COPY,
          dump: "1a2b3c4d",
          without: ["web", "api"],
        }),
      }),
    ];

    expect(replies.map(({ status }) => status)).toEqual([202, 202, 202]);
    expect(asked).toEqual([
      { do: "backup-database", ...main, by: "user-4242" },
      { do: "backup-database", ...COPY, dump: "latest", by: "user-4242" },
      {
        do: "backup-database",
        ...COPY,
        dump: "1a2b3c4d",
        without: "web,api",
        by: "user-4242",
      },
    ]);
  });

  test("is dumped and restored by nothing that names a folder, a repository or who asks", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const replies = await Promise.all(
      [
        { act: "dump" },
        { act: "dump", database: "../main" },
        { act: "dump", database: "main", by: "somebody-else" },
        { act: "dump", database: "main", repository: "s3:elsewhere" },
        { ...COPY, from: "../main" },
        { ...COPY, dump: "--target=/" },
        { ...COPY, version: "17" },
        { ...COPY, without: [] },
        { ...COPY, without: ["web,--all"] },
        { ...COPY, into: "/etc" },
      ].map(
        async (body) =>
          await ask("POST", BACKUP, { body: JSON.stringify(body) })
      )
    );

    expect(replies.map(({ status }) => status)).toEqual(replies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("is removed by the name in the address, and answers 200 with it", async () => {
    const { ask, asked } = hubOver({ says: saying(200, { removed: "main" }) });
    const reply = await ask("DELETE", `${DATABASE}?database=main`);

    expect(saidIn(reply)).toEqual({ status: 200, body: { removed: "main" } });
    expect(asked).toEqual([{ do: "remove-database", database: "main" }]);
  });

  test("is refused before anything is signed when it names an image, a version nobody knows, or who asks", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const replies = await Promise.all([
      ...[
        { ...MAIN, engine: "example/postgres:18" },
        { ...MAIN, version: "17" },
        { ...MAIN, database: "../main" },
        { ...MAIN, by: "somebody-else" },
        { ...MAIN, act: "update" },
        { act: "make", database: "main" },
        { act: "drop", database: "main" },
        { act: "connect", database: "main" },
        { act: "connect", database: "main", project: "../web" },
        { act: "connect", database: "main", project: "web", env: "A B" },
        { act: "connect", database: "main", project: "web", replace: "yes" },
        { act: "disconnect", database: "main", project: "web", env: "A" },
      ].map(
        async (body) =>
          await ask("POST", DATABASE, { body: JSON.stringify(body) })
      ),
      ask("DELETE", DATABASE),
      ask("DELETE", `${DATABASE}?database=--all`),
    ]);

    expect(replies.map(({ status }) => status)).toEqual(replies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("is only for who is signed in", async () => {
    const { ask, asked } = hubOver({ says: TAKEN });

    const reply = await ask("POST", DATABASE, {
      body: JSON.stringify(MAIN),
      caller: SIGNED_OUT,
    });

    expect(reply.status).toBe(401);
    expect(asked).toEqual([]);
  });

  test.each([
    [400, DATABASE_REFUSED, 400, "That is not something to ask"],
    [400, DATABASE_BACKUP_REFUSED, 400, "That is not something to ask"],
    [409, NO_DATABASE_BACKUP, 409, "Root on edge-7 sets them up once."],
    [409, DATABASE_DUMPING, 409, "Try again once that ends."],
    [409, VOLUME_LEFT, 409, "Choose another name to restore into."],
    [400, DATABASE_NAME_REFUSED, 400, "A database's name is"],
    [404, NO_DATABASE, 404, "edge-7 has no database of that name."],
    [409, DATABASE_TAKEN, 409, "Choose another name."],
    [409, DATABASE_SETTLING, 409, "Try again once that ends."],
    [409, VOLUME_OF_ANOTHER, 409, "that version to get the data back."],
    [409, NO_DOCKER_FOR_DATABASES, 409, "so it runs no databases."],
    [409, DATABASE_DOWN, 409, "does not run on edge-7 now."],
    [409, ALREADY_CONNECTED, 409, "disconnect it and connect it again."],
    [409, ENV_TAKEN, 409, "Choose another name"],
    [409, ENV_CONNECTED, 409, "Disconnect that one first"],
    [404, NOT_CONNECTED, 404, "is not connected to that database."],
    [502, CONNECT_UNFINISHED, 502, "Try again to finish."],
    [409, DATABASE_CONNECTED, 409, "then remove the database."],
    [409, PROJECT_CONNECTED, 409, "then remove the project."],
    [502, DATABASE_REMOVE_UNFINISHED, 502, "Remove it again to finish."],
    [500, DATABASE_UNWRITTEN, 500, "Check that its disk is not full"],
  ])(
    "says what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });
      const reply = await ask("POST", DATABASE, { body: JSON.stringify(MAIN) });

      expect(reply.status).toBe(replied);
      expect(readJson(ErrorSaid, String(reply.body)).error).toContain(says);
    }
  );
});
