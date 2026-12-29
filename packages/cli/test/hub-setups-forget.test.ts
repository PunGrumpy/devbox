import { beforeAll, describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import { Schema } from "effect";

import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import { readJson } from "./support/json.ts";

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const Setups = Schema.Struct({
  setups: Schema.Array(
    Schema.Struct({
      machines: Schema.Array(Schema.Struct({ name: Schema.String })),
    })
  ),
});

const REPORT = {
  name: "edge-7",
  trusts: [],
  kind: "vm",
  vitals: {
    load: 0.12,
    memory: { used: 5_100_000_000, total: 16_000_000_000 },
    disk: { used: 61, total: 100 },
    cpu: null,
    network: null,
  },
  t3: null,
  platform: null,
  links: [],
  tailnet: null,
} satisfies Report;

const readRows = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String }))
);

const EVERY_WRITE = Array.from({ length: 12 }, (_, writes) => writes);

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const hubWithTwo = async () => {
  const hub = durableObject();

  const page = async (method: string, pathname: string, body = "") =>
    await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const codeFor = async (name: string) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));

    return readJson(Code, await made.text()).code;
  };

  const take = async (code: string, replaces?: string) =>
    await hub.send(
      "POST",
      "/api/enroll/take",
      {},
      JSON.stringify({ code, replaces })
    );

  const joinAs = async (name: string) => {
    const taken = await take(await codeFor(name));
    const { token } = readJson(Token, await taken.text());
    const { end } = await hub.dial(token);

    end?.say(JSON.stringify({ ...REPORT, name }));

    return token;
  };

  const token = await joinAs("edge-7");

  await joinAs("edge-8");
  await hub.ring();

  return {
    ...hub,
    codeFor,
    page,
    take,
    token,
    isKnown: async () => {
      const { end } = await hub.dial(token);

      return end !== null;
    },
    isDoneWith: async (writes: number, work: () => Promise<Response>) => {
      hub.breaking.puts(1, writes);

      const isDone = await work()
        .then(({ ok }) => ok)
        .catch(() => false);

      hub.breaking.puts(0);

      return isDone;
    },
    shared: async () => {
      const answered = await page("GET", "/api/setups");

      return answered.ok
        ? readJson(Setups, await answered.text()).setups.map(({ machines }) =>
            machines.map(({ name }) => name)
          )
        : answered.status;
    },
  };
};

const sharing = async () => {
  const hub = await hubWithTwo();

  const made = await hub.page(
    "POST",
    "/api/setups",
    JSON.stringify({
      name: "Everyday",
      machines: ["edge-7", "edge-8"],
      things: [],
      keeps: [],
    })
  );

  if (!made.ok) {
    throw new Error(`${made.status}: ${await made.text()}`);
  }

  return hub;
};

const fromBeforeSetups = async () => {
  const hub = await hubWithTwo();

  const tables = readRows(
    hub.sql(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'setup_%' OR name LIKE 'dotfiles_%')"
    )
  );

  for (const { name } of tables) {
    hub.sql(`DROP TABLE ${name}`);
  }

  hub.wake();

  return hub;
};

describe("a hub whose storage takes only some of the writes", () => {
  test.each(EVERY_WRITE)(
    "forgets a machine and takes it out of its setup, or does neither, after %d writes",
    async (writes) => {
      const hub = await sharing();

      const isGone = await hub.isDoneWith(
        writes,
        async () => await hub.page("DELETE", "/api/machines/edge-7")
      );

      expect(await hub.shared()).toEqual([
        isGone ? ["edge-8"] : ["edge-7", "edge-8"],
      ]);
      expect(await hub.isKnown()).toBe(!isGone);
    }
  );

  test.each(EVERY_WRITE)(
    "has a machine share its setup under its new name, or under the old one, after %d writes",
    async (writes) => {
      const hub = await sharing();
      const code = await hub.codeFor("edge-9");

      const isMoved = await hub.isDoneWith(
        writes,
        async () => await hub.take(code, hub.token)
      );

      expect(await hub.shared()).toEqual([
        [isMoved ? "edge-9" : "edge-7", "edge-8"],
      ]);
      expect(await hub.isKnown()).toBe(!isMoved);
    }
  );

  test.each(EVERY_WRITE)(
    "still reads its setups where it had none before, after %d writes",
    async (writes) => {
      const forgetting = await fromBeforeSetups();
      const moving = await fromBeforeSetups();
      const code = await moving.codeFor("edge-9");

      moving.wake();

      await forgetting.isDoneWith(
        writes,
        async () => await forgetting.page("DELETE", "/api/machines/edge-7")
      );
      await moving.isDoneWith(
        writes,
        async () => await moving.take(code, moving.token)
      );

      expect([await forgetting.shared(), await moving.shared()]).toEqual([
        [],
        [],
      ]);
    }
  );
});
