import { describe, expect, test } from "bun:test";

import { snapshotSchema } from "@/lib/machines";

import {
  accountThingId,
  linkOf,
  standingsOf,
} from "../../../packages/machine/src/setup";
import type { Setup } from "../../../packages/machine/src/setup";
import { account, edge, setUp } from "./support/copying";

const AT = "2026-12-29T00:00:00Z";

const short = (id: string, name: string, over = {}) => ({
  driver: "claudeAgent",
  id,
  name,
  signedIn: true,
  ...over,
});

const read = (machines: readonly object[]) =>
  snapshotSchema.parse({
    generatedAt: AT,
    history: { sampleSeconds: 30, startedAt: AT, states: {} },
    tailscale: true,
    machines,
  }).machines;

const said = { at: AT, by: "Mara" };

const setup = {
  files: null,
  id: "1",
  keeps: [],
  machines: [
    { name: "edge-7", ...said },
    { name: "build-2", ...said },
  ],
  name: "main",
  things: [
    {
      about: null,
      id: accountThingId({ driver: "claudeAgent", id: "claudeAgent_2" }),
      kind: "account",
      name: "Personal",
      state: "in",
      ...said,
    },
  ],
  waits: [],
} satisfies Setup;

describe("the accounts of a machine, as the hub tells them", () => {
  test("are read with those that go in short, and which are the same", () => {
    const [first] = read([
      edge({
        accounts: [account("claudeAgent_2", "Personal", { sameAs: 1 })],
        copying: {
          off: [],
          rest: [short("claudeAgent_40", "Client", { sameAs: 2 })],
          unlisted: 1,
        },
      }),
    ]);

    expect(first?.accounts?.map(({ sameAs }) => sameAs)).toEqual([1]);

    expect(first?.copying?.rest).toEqual([
      short("claudeAgent_40", "Client", { sameAs: 2 }),
    ]);
  });

  test("are read without what the page cannot make out, and from a hub that says less", () => {
    const [first, older] = read([
      {
        ...edge(),
        accounts: [{ ...account("claudeAgent_2", "Personal"), sameAs: "x" }],
        copying: {
          off: [],
          rest: [{ id: 4 }, short("claudeAgent_40", "Client")],
          unlisted: 2,
        },
      },
      edge({ copying: { off: [], unlisted: 0 } }),
    ]);

    expect(first?.accounts?.map(({ sameAs }) => sameAs)).toEqual([undefined]);

    expect(first?.copying?.rest?.map(({ id }) => id)).toEqual([
      "claudeAgent_40",
    ]);

    expect(older?.copying).toEqual({ off: [], unlisted: 0 });
  });

  test("give the same account of two machines one row, though it goes in short and by another name", () => {
    const machines = read([
      edge({
        accounts: [account("claudeAgent_2", "Personal", { sameAs: 1 })],
      }),
      setUp(
        "build-2",
        { apps: ["t3"] },
        {
          copying: {
            off: [],
            rest: [short("claudeAgent_40", "Mine", { sameAs: 1 })],
            unlisted: 1,
          },
        }
      ),
    ]);

    expect(
      linkOf(machines).flatMap(({ on, thing }) =>
        thing.kind === "account" ? [on.map(({ machine }) => machine)] : []
      )
    ).toEqual([["edge-7", "build-2"]]);

    expect(
      standingsOf(setup, machines).map(({ standings }) =>
        standings.flatMap(({ stand, thing }) =>
          thing.kind === "account" ? [stand?.answer] : []
        )
      )
    ).toEqual([["has"], ["has"]]);
  });
});
