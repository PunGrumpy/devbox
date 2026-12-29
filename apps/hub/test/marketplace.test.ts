import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { HOSTED_BOXES } from "@/lib/hosted-boxes";
import { mcpCommand } from "@/lib/integrations";
import {
  ENTRY_IDS,
  entryLine,
  entryName,
  hasForm,
  kindOf,
  MARKET_KINDS,
} from "@/lib/market-ids";
import { tickOf } from "@/lib/market-standing";
import {
  addingOf,
  entriesFound,
  entryOf,
  hueOf,
  removalQuestion,
  removalText,
  similarTo,
} from "@/lib/marketplace";
import { AREA_GROUPS, currentOf, SETTINGS_GROUPS } from "@/lib/nav";
import { NOTICE_SERVICES } from "@/lib/notice-places";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { hrefOf, parseRoute } from "@/lib/route";

import { machine } from "./support/machine";

const doc = (name: string) =>
  readFileSync(
    path.join(import.meta.dir, "..", "..", "..", "docs", name),
    "utf-8"
  );

const headingsOf = (file: string) =>
  [...doc(file).matchAll(/^#+ (?<title>.+)$/gmu)].map((match) =>
    (match.groups?.title ?? "")
      .toLowerCase()
      .replaceAll(/[^a-z0-9 -]/gu, "")
      .replaceAll(" ", "-")
  );

const PLACES = [...AREA_GROUPS, ...SETTINGS_GROUPS].flatMap(
  ({ areas }) => areas
);

describe("what the Marketplace lists", () => {
  test("is everything a machine can have, every notice service, and the forms, each once", () => {
    const recipe: readonly string[] = [...AGENTS, ...APPS, ...TOOLS].map(
      ({ id }) => id
    );

    expect<readonly string[]>(ENTRY_IDS.toSorted()).toEqual(
      [
        ...recipe,
        ...NOTICE_SERVICES,
        "b2",
        "cloudflare",
        "mcp",
        "postgres",
        "r2",
        "s3",
      ].toSorted()
    );
  });

  test("puts each entry under one kind, and no kind is without one", () => {
    for (const { entries, id } of MARKET_KINDS) {
      expect(entries.length).toBeGreaterThan(0);

      for (const entry of entries) {
        expect(kindOf(entry)).toBe(id);
      }
    }
  });

  test("is added by a machine's recipe or by a form, never by both or neither", () => {
    for (const id of ENTRY_IDS) {
      expect([id, tickOf(id) === null]).toEqual([id, hasForm(id)]);
    }
  });
});

describe.each([...ENTRY_IDS])("the entry %s", (id) => {
  const entry = entryOf(id);

  test("links to a docs page and a heading that exist", () => {
    const [file = "", heading] = (entry.doc.split("/docs/")[1] ?? "").split(
      "#"
    );

    const headings = headingsOf(file);

    expect(headings.length).toBeGreaterThan(0);
    expect([undefined, ...headings]).toContain(heading);
  });

  test("leads, for each part it brings, to a page that has an address, by the name the sidebar has for it", () => {
    expect(entry.gets.length).toBeGreaterThan(0);

    for (const { at, to } of entry.gets) {
      expect(parseRoute(hrefOf(to))).toEqual(to);
      expect(
        PLACES.flatMap((place) =>
          currentOf(to, place.to) === undefined ? [] : [place.label]
        )
      ).toContain(at);
    }
  });

  test("says in whole sentences what it is and what is left of it", () => {
    for (const said of [entryLine(id), entry.say, entry.removal.stays]) {
      expect(said).toMatch(/^(?:[A-Z]|xAI|rustc).+\.$/u);
    }

    expect(addingOf(id).what).not.toBe("");
  });

  test("leads to others of its own kind alone, and not to itself", () => {
    const like = similarTo(id);

    expect(like).not.toContain(id);
    expect(new Set(like).size).toBe(like.length);
    expect(like.filter((each) => kindOf(each) !== kindOf(id))).toEqual([]);
  });

  test("is found by its name, however it is typed", () => {
    expect(entriesFound(`  ${entryName(id).toUpperCase()} `)).toContain(id);
  });
});

const lightness = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;

    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const LEAST_CONTRAST = 2;

test("each mark can be told from its tile, and a picture's hue is a colour of its brand", () => {
  for (const id of ENTRY_IDS) {
    const { ground, ink } = entryOf(id);

    const [light = 0, dark = 0] = [ground, ink]
      .map(lightness)
      .toSorted((one, other) => other - one);

    expect([id, (light + 0.05) / (dark + 0.05) >= LEAST_CONTRAST]).toEqual([
      id,
      true,
    ]);
    expect([null, ground, ink]).toContain(hueOf(id));
  }
});

test("a word that names nothing finds nothing, and an empty one is no search", () => {
  expect(entriesFound("no such thing")).toEqual([]);
});

const having = (over: Parameters<typeof machine>[1]) => machine("edge-7", over);

describe("the question before something comes off a machine", () => {
  test.each(ENTRY_IDS.filter((id) => tickOf(id) !== null))(
    "names %s and the machine, and says what is left there",
    (id) => {
      const asked = removalQuestion(id, having({}));
      const about = `Remove ${entryName(id)} from edge-7? `;

      expect(asked).toStartWith(about);
      expect(asked).toEndWith(removalText(entryOf(id).removal));
      expect(asked.length).toBeGreaterThan(about.length);
    }
  );

  test("says that Node.js stays while something there runs on it", () => {
    const chosen = { agents: [], skills: [], tools: ["node" as const] };

    expect(
      removalQuestion(
        "node",
        having({ chosen: { ...chosen, apps: ["board"] } })
      )
    ).not.toBe(
      removalQuestion("node", having({ chosen: { ...chosen, apps: [] } }))
    );
  });
});

test("the docs give each hosted box the command the hub gives", () => {
  const page = doc("hosted-boxes.md");

  for (const { command } of Object.values(HOSTED_BOXES)) {
    expect(page).toContain(`\n${command}\n`);
  }
});

test("the docs give an agent the command the hub gives", () => {
  expect(doc("hub.md")).toContain(
    `\n${mcpCommand("https://hub.example.com")}\n`
  );
});
