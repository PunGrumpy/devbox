import { beforeAll, describe, expect, test } from "bun:test";

import { WORKSPACE_ENTRY } from "@devbox/machine/signed.ts";
import type { Run } from "@devbox/machine/vitals.ts";
import { Down } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import { INVENTORY } from "./support/devboxd.ts";
import {
  durableObject,
  pageCookie,
  RUN,
  spokeAt,
} from "./support/durable-object.ts";
import type { MachineEnd } from "./support/durable-object.ts";
import { SIGNER, TAKES_ANY } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { STORE_KEY } from "./support/setup-hub.ts";
import { framesOf, skillHub } from "./support/skill-hub.ts";
import type { Kind } from "./support/skill-hub.ts";

const NAME = "edge-7";
const T0 = Date.parse("2026-11-30T12:00:30.000Z");
const GO = { kind: "tool", id: "go" } as const;
const JQ = { kind: "tool", id: "jq" } as const;

const Made = Schema.Struct({ id: Schema.String });

const Report = Schema.Record(Schema.String, Schema.Json);

const Copy = Schema.fromJsonString(
  Schema.Struct({
    do: Schema.Literal("copy"),
    restart: Schema.String,
    tools: Schema.String,
  })
);

const Waits = Schema.Struct({
  setups: Schema.Array(
    Schema.Struct({
      waits: Schema.Array(Schema.Struct({ state: Schema.String })),
    })
  ),
});

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const runIs = (status: string) =>
  ({
    status,
    id: RUN,
    what: "copy",
    startedAt: "2026-11-30T12:00:30.000Z",
    endedAt: status === "running" ? null : "2026-11-30T12:00:50.000Z",
    tail: [],
  }) satisfies Run;

const copiesIn = ({ heard }: MachineEnd) =>
  heard.flatMap((frame) => {
    const down = Option.getOrNull(Schema.decodeUnknownOption(Down)(frame));

    return down?.ask === "do"
      ? Option.toArray(Schema.decodeUnknownOption(Copy)(down.body))
      : [];
  });

const sharedBy = async (hub: ReturnType<typeof skillHub>) => {
  const made = await hub.page(
    "POST",
    "/api/setups",
    JSON.stringify({
      name: "Everyday",
      machines: [NAME],
      things: [GO, JQ],
      keeps: [],
    })
  );

  const { id } = readJson(Made, await made.text());

  return async () =>
    await hub.page(
      "POST",
      `/api/setups/${id}/give`,
      JSON.stringify({ machines: [NAME], things: [GO, JQ], restart: true })
    );
};

const saying = (
  kind: Kind,
  now: number,
  tools: readonly string[],
  runs: readonly Run[] = [],
  ops: readonly string[] = [WORKSPACE_ENTRY]
) => {
  const half = {
    runs,
    chosen: { ...TAKES_ANY, tools },
    installed: { tools, agents: [] },
    copying: { off: [], unlisted: 0, signsIn: true },
  };

  const [report = ""] = framesOf(NAME, now, undefined, kind);

  return kind === "devbox alone"
    ? [JSON.stringify({ ...readJson(Report, report), ...half })]
    : [
        report,
        JSON.stringify({ kind: "host", host: { ...INVENTORY, ops } }),
        JSON.stringify({ kind: "workspace", workspace: half }),
      ];
};

const shownBy = async (hub: ReturnType<typeof skillHub>) => {
  const answered = await hub.page("GET", "/api/setups");

  return readJson(Waits, await answered.text()).setups.flatMap(({ waits }) =>
    waits.map(({ state }) => state)
  );
};

const tells = (end: MachineEnd, frames: readonly string[]) => {
  for (const frame of frames) {
    end.say(frame);
  }
};

const pressedWhileOff = async (kind: Kind) => {
  const hub = skillHub(cookie, T0, { HUB_STORE_KEY: STORE_KEY });
  const token = await hub.join(NAME);
  const first = await hub.dial(token);
  tells(first, saying(kind, hub.now(), []));
  await hub.settledWith(spokeAt(first, () => [SIGNER.key], hub.now));
  await hub.ring();
  first.close();
  const press = await sharedBy(hub);
  const { status } = await press();
  const end = await hub.dial(token);

  return {
    end,
    hub,
    press,
    status,
    spoke: spokeAt(end, () => [SIGNER.key], hub.now),
  };
};

describe.each(["devbox alone", "devboxd"] as const)(
  "the hub on Cloudflare gives a machine with %s",
  (kind) => {
    test("what waited, once it reports, and nothing twice", async () => {
      const { end, hub, spoke, status } = await pressedWhileOff(kind);

      expect(status).toBe(202);
      expect(await shownBy(hub)).toEqual(["waits"]);

      tells(end, [
        ...saying(kind, hub.now(), []),
        ...saying(kind, hub.now(), []),
      ]);

      await hub.settledWith(spoke);

      expect(copiesIn(end)).toEqual([
        { do: "copy", restart: "no", tools: "go,jq" },
      ]);
      expect(await shownBy(hub)).toEqual(["going"]);

      hub.wake();

      tells(end, saying(kind, hub.now(), [], [runIs("running")]));

      await hub.settledWith(spoke);
      hub.at(1);

      tells(end, saying(kind, hub.now(), ["go", "jq"], [runIs("ok")]));

      await hub.settledWith(spoke);

      expect(copiesIn(end)).toHaveLength(1);
      expect(await shownBy(hub)).toEqual([]);
    });

    test("nothing of what the hub sent stays in its storage", async () => {
      const { end, hub, spoke } = await pressedWhileOff(kind);

      tells(end, saying(kind, hub.now(), []));

      await hub.settledWith(spoke);

      const signed = end.heard.flatMap((frame) => {
        const down = Option.getOrNull(Schema.decodeUnknownOption(Down)(frame));

        return down?.ask === "do" ? [down.signature ?? ""] : [];
      });

      const rows = JSON.stringify(hub.sql("SELECT * FROM setup_wait"));

      expect(signed).toHaveLength(1);
      expect(rows).toContain("go");

      for (const kept of [rows, hub.stored()]) {
        expect(kept).not.toContain(signed[0]);
        expect(kept).not.toContain("nonce");
      }
    });
  }
);

test("a machine whose devboxd says that no hub changes its workspace gets nothing", async () => {
  const { end, hub, press, spoke } = await pressedWhileOff("devboxd");
  tells(end, saying("devboxd", hub.now(), [], [], []));

  await hub.settledWith(spoke);

  expect(copiesIn(end)).toEqual([]);
  expect(await shownBy(hub)).toEqual(["waits"]);

  const again = await press();

  expect(again.status).toBe(409);
  expect(await again.text()).toContain("does not let this hub change");
});

test("a machine that is on gets it at once, with the restart a person agreed to", async () => {
  const hub = skillHub(cookie, T0, { HUB_STORE_KEY: STORE_KEY });
  const token = await hub.join(NAME);
  const end = await hub.dial(token);
  const spoke = spokeAt(end, () => [SIGNER.key], hub.now);

  tells(end, saying("devboxd", hub.now(), []));

  await hub.settledWith(spoke);
  const press = await sharedBy(hub);

  const answering = setInterval(() => {
    spoke.answer();
  }, 0);

  const answered = await press();
  clearInterval(answering);

  expect(answered.status).toBe(202);
  expect(await answered.json()).toEqual({
    refused: [],
    started: [{ machine: NAME, run: RUN }],
    waits: [],
  });
  expect(copiesIn(end)).toEqual([
    { do: "copy", restart: "yes", tools: "go,jq" },
  ]);
});
