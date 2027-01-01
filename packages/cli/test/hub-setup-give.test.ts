import { describe, expect, test } from "bun:test";

import { MAX_SETUP_WAITS, SETUP_WAIT_MS } from "@devbox/machine/setup.ts";
import type { GiveAsked } from "@devbox/machine/setup.ts";
import { Schema } from "effect";

import { SIGNED_OUT } from "./support/callers.ts";
import { TAKES_ANY } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import {
  as,
  asked,
  inTurn,
  MACHINES,
  SETUP_HUBS,
  setupHub,
  SETUPS,
} from "./support/setup-hub.ts";

const [ON, DESK, LAPTOP] = MACHINES;
const GONE = "0123456789ab";
const GO = { kind: "tool", id: "go" } as const;
const JQ = { kind: "tool", id: "jq" } as const;

const Given = Schema.Struct({
  started: Schema.Array(Schema.Struct({ machine: Schema.String })),
  waits: Schema.Array(
    Schema.Struct({ machine: Schema.String, wait: Schema.String })
  ),
  refused: Schema.Array(
    Schema.Struct({ machine: Schema.String, why: Schema.String })
  ),
});

const pressing = (press: Partial<GiveAsked> = {}) =>
  JSON.stringify({ machines: [DESK], things: [GO], restart: false, ...press });

const sharing = async (
  hub: ReturnType<typeof setupHub>,
  machines: readonly string[] = MACHINES
) =>
  await hub.make({
    machines,
    things: [asked("tool", "go"), asked("tool", "jq")],
  });

describe.each(SETUP_HUBS)("a press on %s", (_hub, over, sealer) => {
  test("keeps a row for each machine that is off, which every role sees", async () => {
    const hub = setupHub(over, sealer);
    const id = await sharing(hub);

    const { body, status } = await hub.send("POST", `${SETUPS}/${id}/give`, {
      body: pressing({ machines: [DESK, "LAPTOP", "desk-1"] }),
    });

    const { refused, started, waits } = readJson(Given, body);

    expect(status).toBe(202);
    expect({ refused, started }).toEqual({ refused: [], started: [] });
    expect(waits.map(({ machine }) => machine)).toEqual([DESK, LAPTOP]);

    const setup = await hub.one(id);

    expect(setup.waits).toMatchObject(
      [DESK, LAPTOP].map((machine) => ({
        machine,
        by: "user-4242",
        state: "waits",
        things: [GO],
        tries: 0,
        trouble: null,
      }))
    );
    expect(
      setup.waits.map(({ at, until }) => Date.parse(until) - Date.parse(at))
    ).toEqual([SETUP_WAIT_MS, SETUP_WAIT_MS]);
  });

  test("and taking one back are an owner's alone", async () => {
    const hub = setupHub(over, sealer);
    const id = await sharing(hub);

    const { body } = await hub.send("POST", `${SETUPS}/${id}/give`, {
      body: pressing(),
    });

    const wait = readJson(Given, body).waits[0]?.wait ?? "";

    const requests = [
      ["POST", `${SETUPS}/${id}/give`, pressing()],
      ["DELETE", `${SETUPS}/${id}/waits/${wait}`, ""],
    ] as const;

    const codes = await inTurn(requests, async ([method, url, sent]) => [
      await hub.status(method, url, { body: sent, caller: as("viewer") }),
      await hub.status(method, url, { body: sent, caller: as("member") }),
      await hub.status(method, url, { body: sent, caller: SIGNED_OUT }),
    ]);

    const setup = await hub.one(id);

    expect(codes).toEqual([
      [403, 403, 401],
      [403, 403, 401],
    ]);
    expect(setup.waits).toHaveLength(1);
    expect(await hub.status("DELETE", `${SETUPS}/${id}/waits/${wait}`)).toBe(
      200
    );
    expect(await hub.status("DELETE", `${SETUPS}/${id}/waits/${wait}`)).toBe(
      404
    );

    const after = await hub.one(id);

    expect(after.waits).toEqual([]);
  });

  test("names what the setup has, and gives a reason for each machine left out", async () => {
    const hub = setupHub(over, sealer);
    const id = await sharing(hub, [DESK]);
    const url = `${SETUPS}/${id}/give`;

    const some = await hub.send("POST", url, {
      body: pressing({
        machines: [LAPTOP, DESK],
        things: [GO, asked("tool", "rust")],
      }),
    });

    const setup = await hub.one(id);

    expect(readJson(Given, some.body).refused).toEqual([
      { machine: LAPTOP, why: "laptop does not share this setup." },
    ]);
    expect(setup.waits.map(({ things }) => things)).toEqual([[GO]]);

    const refused = await inTurn(
      [
        pressing({ machines: [LAPTOP] }),
        pressing({ things: [asked("tool", "rust")] }),
        pressing({ machines: [] }),
        pressing({ things: [] }),
        JSON.stringify({ machines: [DESK], things: [GO] }),
        "nothing",
      ],
      async (body) => await hub.status("POST", url, { body })
    );

    expect(refused).toEqual([409, 409, 400, 400, 400, 400]);
    expect([
      await hub.status("POST", `${SETUPS}/${GONE}/give`, { body: pressing() }),
      await hub.status("GET", url),
      await hub.status("DELETE", `${SETUPS}/${id}/waits/${GONE}`),
      await hub.status("GET", `${SETUPS}/${id}/waits/${GONE}`),
    ]).toEqual([404, 405, 404, 405]);
  });

  test("tells of a devbox that is too old, and keeps nothing for it", async () => {
    const hub = setupHub(over, sealer, { chosen: TAKES_ANY });
    const id = await sharing(hub);

    const { body, status } = await hub.send("POST", `${SETUPS}/${id}/give`, {
      body: pressing({ machines: [ON] }),
    });

    const setup = await hub.one(id);

    expect(status).toBe(409);
    expect(body).toContain(`The devbox on ${ON} is too old for this.`);
    expect(setup.waits).toEqual([]);
  });

  test("stands for the same things in an older one", async () => {
    const hub = setupHub(over, sealer);
    const id = await sharing(hub);
    const url = `${SETUPS}/${id}/give`;

    await hub.send("POST", url, { body: pressing({ things: [GO, JQ] }) });
    await hub.send("POST", url, { body: pressing() });

    const setup = await hub.one(id);

    expect(setup.waits.map(({ things }) => things)).toEqual([[JQ], [GO]]);
  });

  test("goes with the setup, and with a machine that leaves it", async () => {
    const hub = setupHub(over, sealer);
    const id = await sharing(hub);

    await hub.send("POST", `${SETUPS}/${id}/give`, {
      body: pressing({ machines: [DESK, LAPTOP] }),
    });
    await hub.change(id, { leave: [DESK] });

    const setup = await hub.one(id);

    expect(setup.waits.map(({ machine }) => machine)).toEqual([LAPTOP]);

    await hub.send("DELETE", `${SETUPS}/${id}`);

    expect(hub.sql("SELECT * FROM setup_wait")).toEqual([]);
  });

  test("is one of a few that wait for a machine", async () => {
    const hub = setupHub(over, sealer);

    const tools = Array.from({ length: MAX_SETUP_WAITS + 1 }, (_, i) =>
      asked("tool", `made-up-${i}`)
    );

    const id = await hub.make({ machines: [DESK], things: tools });

    const codes = await inTurn(
      tools,
      async (each) =>
        await hub.status("POST", `${SETUPS}/${id}/give`, {
          body: pressing({ things: [each] }),
        })
    );

    expect(codes).toEqual([...tools.slice(1).map(() => 202), 409]);
  });
});
