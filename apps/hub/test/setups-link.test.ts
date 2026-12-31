import { describe, expect, test } from "bun:test";

import { answered, linkingOf } from "@/lib/setups-link";
import type { Linking } from "@/lib/setups-link";

import { seeded } from "../../../packages/cli/test/search/search";
import { folderOf } from "../../../packages/cli/test/support/setups";
import { account, setUp } from "./support/copying";
import { fleetFor } from "./support/setups-fleet";

const SEEDS = Array.from({ length: 300 }, (_, seed) => seed);

const placesOf = ({ on, thing: { kind } }: Linking) =>
  on.map(({ id, machine }) => `${machine} ${kind} ${id}`);

const on = (name: string, id: string) =>
  setUp(name, {}, { accounts: [account(id, "Work", { sameAs: 1 })] });

describe("the rows of the page that links machines", () => {
  test.each(SEEDS)(
    "keep what a person said of them whichever machines are there, with seed %d",
    (seed) => {
      const random = seeded(seed);
      const machines = fleetFor(random);

      const rows = linkingOf(machines, [], null).filter(
        ({ isFixed }) => !isFixed
      );

      const isThere = new Set(rows.filter(() => random.int(2) === 0));

      const answers = answered(
        answered([], [...isThere], "there"),
        rows.filter((row) => !isThere.has(row)),
        "all"
      );

      const said = new Map(
        rows.flatMap((row) =>
          placesOf(row).map(
            (place) => [place, isThere.has(row) ? "there" : "all"] as const
          )
        )
      );

      const left = machines.filter(() => random.int(3) > 0);
      const after = linkingOf(left, answers, null);

      const lost = after.filter((row) => {
        const own = placesOf(row).flatMap((place) => said.get(place) ?? []);

        return !row.isFixed && own.length > 0 && !own.includes(row.to);
      });

      expect(lost).toEqual([]);
      expect(new Set(after.map(({ key }) => key)).size).toBe(after.length);
    }
  );

  test("keep it for an account that has another id on each machine, when the first one goes", () => {
    const desk = on("desk-1", "claude_work");
    const laptop = on("laptop", "claude_job");
    const answers = answered([], linkingOf([desk, laptop], [], null), "there");

    expect(linkingOf([laptop], answers, null)).toMatchObject([{ to: "there" }]);
    expect(linkingOf([laptop, desk], answers, null)).toMatchObject([
      { to: "there" },
    ]);
  });

  test("leave two skills of one name where each is, whatever a person says", () => {
    const machines = [
      setUp("desk-1", { skills: ["acme-tools/agent-skills@review"] }),
      setUp("laptop", { skills: ["another-kit/skills@review"] }),
    ];

    const rows = linkingOf(machines, [], null);

    expect(linkingOf(machines, answered([], rows, "all"), null)).toMatchObject([
      { isFixed: true, to: "there", why: "another-skill" },
      { isFixed: true, to: "there", why: "another-skill" },
    ]);
  });

  test("offer the skills of the folder, and none that has no source", () => {
    const folder = folderOf(["acme-tools/agent-skills@review"]);

    const desk = setUp(
      "desk-1",
      { skills: ["acme-tools/agent-skills@plan"] },
      {
        folder: {
          ...folder,
          skills: [
            { broken: null, name: "garden", source: null },
            ...folder.skills,
          ],
        },
      }
    );

    expect(linkingOf([desk], [], null).map(({ thing: { id } }) => id)).toEqual([
      "acme-tools/agent-skills@review",
    ]);
  });

  test("go by the last word", () => {
    const has = [setUp("desk-1", { tools: ["go"] })];
    const rows = linkingOf(has, [], null);
    const first = answered([], rows, "there");

    expect(
      linkingOf(has, answered(first, rows, "all"), null).map(({ to }) => to)
    ).toEqual(rows.map(() => "all"));
  });
});
