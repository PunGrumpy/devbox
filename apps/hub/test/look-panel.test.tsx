import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  spyOn,
  test,
} from "bun:test";

import type { Target } from "@/world/engine/sight";

import { seeded } from "../../../packages/cli/test/search/search";
import { button, press } from "./support/buttons";
import {
  cards,
  find,
  giveCard,
  isWorldOpen,
  key,
  leave,
  letCome,
  show,
  startOver,
  until,
} from "./support/factory-page";
import { lookOf } from "./support/looks";
import { machine } from "./support/machine";
import { settledStep } from "./support/step";
import { typeIn } from "./support/type-in";
import { atWork, other } from "./support/work";

const market = await import("@/world/market");
const { factoryLook } = await import("@/lib/factory-look");

const MARKET = lookOf("night-market");
const WORKS = lookOf("box-works");
const KEPT = "devbox.factory-look";
const A_WHILE_MS = 1000;
const LONGEST_MS = 5000;

const opening = spyOn(market, "open");

beforeEach(() => {
  localStorage.setItem(KEPT, JSON.stringify(MARKET));
});

afterEach(async () => {
  jest.useRealTimers();
  await startOver();
  opening.mockClear();
});

const openLook = async () => {
  await show();
  await until(isWorldOpen);
  await press("Look");
};

const openWorld = () => {
  const [last] = opening.mock.results.slice(-1);

  if (last?.type !== "return") {
    throw new Error("No market is open.");
  }

  return last.value;
};

const isLooking = () => find(".look") !== null;

const option = (group: string, id: string) =>
  find(`[role="radiogroup"][aria-label="${group}"] input[value="${id}"]`);

const pick = async (group: string, id: string) => {
  await settledStep(() => {
    option(group, id)?.focus();
    option(group, id)?.click();
  });
};

const passes = async (ms: number) => {
  await settledStep(() => {
    jest.advanceTimersByTime(ms);
  });
};

const points = async (
  type: "pointerout" | "pointerover",
  target: Element | null | undefined
) => {
  await settledStep(() => {
    target?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerType: "mouse" })
    );
  });
};

const paintOf = (look = factoryLook.get()) => look.of.market?.paint;
const castOf = (look = factoryLook.get()) => look.of.market?.cast;
const signOf = (look = factoryLook.get()) => look.of.market?.sign;

const APPS = ["claude", "codex", "opencode"];

const withAgents = (name: string, apps: readonly string[]) =>
  atWork(
    name,
    [],
    apps.map((agent) => other(`${name}-${agent}`, { agent }))
  );

const said = (selector: string) =>
  find(selector)?.textContent.replaceAll(/\s+/gu, " ").trim();

const subjectOf = (part: "cast" | "machines") =>
  find(
    `[data-of="${part}"] [role="radiogroup"][aria-label$=" is"]`
  )?.getAttribute("aria-label");

const subjects = () => [subjectOf("cast"), subjectOf("machines")];

const presetNames = () =>
  [
    ...document.querySelectorAll(
      '[role="radiogroup"][aria-label="Presets"] input'
    ),
  ].map((input) => input.getAttribute("aria-label"));

const field = () => find('.look input[type="text"]');

const types = async (text: string) => {
  await settledStep(() => {
    field()?.focus();
    typeIn(field(), text);
  });
};

describe("the Look of the Factory", () => {
  test("opens in the place of the card and the list, at the preset that is on", async () => {
    await openLook();

    const opener = find("[data-look]");

    expect(opener?.getAttribute("aria-expanded")).toBe("true");
    expect(find(".look")?.id).toBe(opener?.getAttribute("aria-controls") ?? "");
    expect(document.querySelectorAll("[data-row], article")).toHaveLength(0);
    expect(document.activeElement?.getAttribute("value")).toBe("night-market");
    expect(isWorldOpen()).toBe(true);
  });

  test("closes with Escape, with Done and with its own button, and the keyboard is back at that", async () => {
    const closes = [
      async () => {
        await key("Escape");
      },
      async () => {
        await press("Done");
      },
      async () => {
        await press("Look");
      },
    ];

    await show();
    await until(isWorldOpen);

    const [first, second, third] = await Array.fromAsync(
      closes,
      async (close) => {
        await press("Look");
        expect(isLooking()).toBe(true);
        await close();

        return [
          isLooking(),
          document.activeElement?.textContent,
          document.querySelectorAll("[data-row]").length,
        ];
      }
    );

    expect([first, second, third]).toEqual([
      [false, "Look", 4],
      [false, "Look", 4],
      [false, "Look", 4],
    ]);
  });

  test.each([
    ["the search", "<dialog open></dialog>"],
    ["a menu", '<div role="menu"></div>'],
    ["a list of options", '<div role="listbox"></div>'],
  ])(
    "leaves Escape and Undo to %s that is open over it, and closes with the next Escape",
    async (_, html) => {
      await openLook();
      await pick("Claude Code is", "mango");
      document.body.insertAdjacentHTML("beforeend", html);

      const own = factoryLook.kept();
      const over = document.body.lastElementChild;
      const taken: boolean[] = [];

      const see = (event: Event) => {
        taken.push(event.defaultPrevented);
      };

      window.addEventListener("keydown", see);
      await key("Escape");
      await key("z", { ctrlKey: true });
      window.removeEventListener("keydown", see);
      over?.remove();
      expect(taken).toEqual([false, false]);
      expect(isLooking()).toBe(true);
      expect(factoryLook.kept()).toEqual(own);
      await key("Escape");
      expect(isLooking()).toBe(false);
    }
  );

  test("closes at the place the page was at when it opened, however far a person went in it", async () => {
    await show();
    await until(isWorldOpen);

    window.scrollTo(0, 240);
    await press("Look");
    window.scrollTo(0, 900);
    await press("Done");

    expect(window.scrollY).toBe(240);

    window.scrollTo(0, 0);
    await press("Look");
    window.scrollTo(0, 900);
    await press("Look");

    expect(window.scrollY).toBe(0);
  });

  test("stays open where the world of a preset does not load, for a person to ask again or pick another", async () => {
    await openLook();
    letCome(false);
    await pick("Presets", "blueprint");
    await until(() => button("Try again") !== undefined);
    expect(isLooking()).toBe(true);
    await pick("Presets", "night-market");
    await until(isWorldOpen);
    expect(button("Try again")).toBeUndefined();
    letCome(true);
    await pick("Presets", "blueprint");
    await press("Try again");
    await until(isWorldOpen);
    expect(isLooking()).toBe(true);
  });

  test("puts a preset on as soon as it is picked, and the browser remembers it", async () => {
    await openLook();

    const before = cards.length;

    await pick("Presets", "box-works");
    await until(() => cards.length > before && isWorldOpen());
    expect(isLooking()).toBe(true);
    expect(factoryLook.get()).toEqual(WORKS);
    await leave();
    await show();
    await until(isWorldOpen);
    await press("Look");
    expect(document.activeElement?.getAttribute("value")).toBe("box-works");
    await pick("Presets", "night-market");
    expect(factoryLook.get()).toEqual(MARKET);
  });

  test("is no longer there once the floor is hidden", async () => {
    await openLook();
    await press("Hide floor");
    expect(isLooking()).toBe(false);
    expect(find("[data-look]")).toBeNull();
    await press("Show floor");
    expect(isLooking()).toBe(false);
  });

  test("has the world as an option while a mouse is on that, and keeps it only once it is picked", async () => {
    await openLook();
    jest.useFakeTimers();
    await points("pointerover", option("Claude Code is", "durian"));
    expect(castOf()).toBeUndefined();
    await passes(A_WHILE_MS);
    expect(castOf()).toEqual({ claude: "durian" });
    expect(factoryLook.kept()).toEqual(MARKET);
    expect(localStorage.getItem(KEPT)).toBe(JSON.stringify(MARKET));
    await points("pointerout", option("Claude Code is", "durian"));
    expect(factoryLook.get()).toEqual(MARKET);
    await pick("Claude Code is", "mango");
    expect(castOf(factoryLook.kept())).toEqual({ claude: "mango" });
    expect(localStorage.getItem(KEPT)).toContain("mango");
  });

  test("does not go to another world because a mouse is on it", async () => {
    await openLook();
    jest.useFakeTimers();
    await points("pointerover", option("Presets", "box-works"));
    await passes(A_WHILE_MS);
    expect(factoryLook.get()).toEqual(MARKET);
    await points("pointerover", option("Presets", "neon-market"));
    await passes(A_WHILE_MS);
    expect(factoryLook.get()).toEqual(lookOf("neon-market"));
  });

  test.each([
    ["Claude Code is", "mango", { key: "edge-1\nother\na", kind: "folk" }],
    ["edge-1 is", "sky", { id: "machine:edge-1", kind: "place" }],
    ["Pet", "hen", { id: "pet", kind: "place" }],
  ] satisfies readonly [string, string, Target][])(
    "sends the camera to what a person changes under %j, and back once they are done",
    async (group, id, target) => {
      await openLook();
      jest.useFakeTimers();

      const look = spyOn(openWorld(), "look");

      await pick(group, id);
      expect(look).toHaveBeenLastCalledWith(target);
      await passes(LONGEST_MS);
      expect(look).toHaveBeenLastCalledWith(target);
      await settledStep(() => {
        button("Done")?.focus();
      });
      await passes(LONGEST_MS);
      expect(look).toHaveBeenLastCalledWith(null);
    }
  );

  test("has the camera at the sign for as long as a person writes on it", async () => {
    await openLook();
    jest.useFakeTimers();

    const look = spyOn(openWorld(), "look");

    await types("ร้านดี");
    await points("pointerover", option("Pet", "hen"));
    await passes(A_WHILE_MS);
    expect(look).toHaveBeenLastCalledWith({ id: "pet", kind: "place" });
    await points("pointerout", option("Pet", "hen"));
    await passes(LONGEST_MS);
    expect(look).toHaveBeenLastCalledWith({ id: "sign", kind: "place" });
    await key("Enter");
    await passes(LONGEST_MS);
    expect(look).toHaveBeenLastCalledWith(null);
  });

  test("changes the world that is open, and opens no other for it", async () => {
    await openLook();

    const before = cards.length;
    const canvas = find("canvas");

    await pick("Presets", "neon-market");
    await pick("Codex is", "coconut");
    await pick("Claude Code is", "coconut");
    await pick("edge-1 is", "violet");
    await pick("Pet", "none");
    await pick("Light", "day");
    await pick("Pace", "calm");
    await types("เปิดแล้ว");
    expect(factoryLook.kept()).toEqual({
      light: "day",
      of: {
        market: {
          cast: { claude: "coconut" },
          paint: { "edge-1": "violet" },
          pet: "none",
          sign: "เปิดแล้ว",
          tone: "neon",
        },
      },
      pace: "calm",
      v: 1,
      world: "market",
    });
    expect(cards).toHaveLength(before);
    expect(find("canvas")).toBe(canvas);
  });

  test("goes back to the preset with one press of Reset, which Undo takes back", async () => {
    await openLook();
    expect(button("Reset")?.getAttribute("aria-disabled")).toBe("true");
    await pick("Claude Code is", "mango");
    await pick("edge-1 is", "sky");
    await types("My stall");

    const own = factoryLook.kept();

    await press("Reset");
    expect(factoryLook.kept()).toEqual(MARKET);
    expect(field()?.getAttribute("value")).toBe("");
    await press("Undo");
    expect(factoryLook.kept()).toEqual(own);
    await press("Undo");
    expect(signOf()).toBeNull();
    expect(paintOf()).toEqual({ "edge-1": "sky" });
    await key("z", { ctrlKey: true });
    await key("z", { ctrlKey: true });
    expect(factoryLook.kept()).toEqual(MARKET);
  });

  test("says with each Undo what is back, also when that is the same as the last time", async () => {
    await openLook();
    await pick("Presets", "box-works");
    await pick("Light", "night");
    await pick("Presets", "night-market");
    await pick("Claude Code is", "coconut");
    await pick("Pet", "hen");
    await pick("Claude Code is", "durian");
    await pick("edge-1 is", "sky");
    await pick("Light", "day");
    await pick("Pace", "calm");
    await types("My stall");
    await press("Reset");

    const says = await Array.fromAsync({ length: 11 }, async () => {
      await press("Undo");

      return said(".look output");
    });

    expect(says).toEqual([
      "Night market is back as you had it.",
      "The sign is back to ตลาดนัดเดฟบ็อกซ์.",
      "Pace is back to Lively.",
      "Light is back to As the page.",
      "edge-1 is back to its own colour.",
      "Claude Code is back to Young coconut.",
      "Pet is back to Dog in a shirt.",
      "Claude Code is back to Orange.",
      "Box works is back as you had it.",
      "Light is back to As the page.",
      "Night market is back.",
    ]);
    await pick("Pet", "hen");
    await press("Undo");

    const first = find(".look output")?.firstElementChild;

    await pick("Pet", "cat");
    await press("Undo");
    expect(said(".look output")).toBe("Pet is back to Dog in a shirt.");
    expect(find(".look output")?.firstElementChild).not.toBe(first ?? null);
  });

  test("names the preset that a person changed as it says there: Yours", async () => {
    await openLook();

    expect(presetNames()).toEqual([
      "Headquarters",
      "Night market",
      "Neon market",
      "Box works",
      "Blueprint",
    ]);
    await pick("Pet", "hen");
    expect(presetNames()).toEqual([
      "Headquarters",
      "Night market, yours",
      "Neon market",
      "Box works",
      "Blueprint",
    ]);
    expect(said(".look-presets")).toBe(
      "HeadquartersNight marketYoursNeon marketBox worksBlueprint"
    );
  });

  test("takes what is pressed in the world for what to change, and stays at its address", async () => {
    await openLook();

    const look = spyOn(openWorld(), "look");

    await settledStep(() => {
      find('[data-place="machine:ห้องทดลอง"]')?.click();
    });
    expect(location.hash).toBe("#/agents");
    expect(document.activeElement).toBe(option("Machine", "ห้องทดลอง"));
    expect(look).toHaveBeenLastCalledWith({
      id: "machine:ห้องทดลอง",
      kind: "place",
    });
    await pick("ห้องทดลอง is", "lime");
    expect(paintOf()).toEqual({ ห้องทดลอง: "lime" });
  });

  test("is about who it was about, though others come before them", async () => {
    await show([withAgents("edge-2", ["codex"])]);
    await until(isWorldOpen);
    await press("Look");
    await pick("Codex is", "mango");
    await show([
      withAgents("edge-1", ["claude"]),
      withAgents("edge-2", ["codex"]),
    ]);
    expect(document.activeElement).toBe(option("Codex is", "mango"));
    expect(subjects()).toEqual(["Codex is", "edge-2 is"]);
  });

  test("changes nothing once who it is about is gone, keeps the keyboard, and is about them again when they are back", async () => {
    const both = [
      withAgents("edge-1", ["claude"]),
      withAgents("edge-2", ["codex"]),
    ];

    await show(both);
    await until(isWorldOpen);
    await press("Look");
    await pick("Machine", "edge-2");
    await pick("edge-2 is", "violet");

    const own = factoryLook.kept();

    await show(both.slice(0, 1));
    expect(subjects()).toEqual(["Claude Code is", undefined]);
    expect(document.activeElement).toBe(find('[data-of="machines"]'));
    expect(said('[data-of="machines"]')).toBe(
      "Machinesedge-1edge-2 is not here now. Pick another."
    );
    await show(both);
    expect(subjects()).toEqual(["Claude Code is", "edge-2 is"]);
    expect(factoryLook.kept()).toEqual(own);
  });

  test("keeps its subject and the keyboard whatever machines and agents come and go", async () => {
    const { chance, int } = seeded(7);

    const some = () =>
      ["edge-1", "edge-2", "edge-3"].flatMap((name) =>
        chance(0.6)
          ? [
              withAgents(
                name,
                APPS.filter(() => chance(0.4))
              ),
            ]
          : []
      );

    await show([withAgents("edge-2", ["codex"])]);
    await until(isWorldOpen);
    await press("Look");
    giveCard(false);
    await pick("Presets", "box-works");
    await until(() => button("Try again") !== undefined);

    let about = subjects();

    const wrong = await Array.fromAsync({ length: 50 }, async () => {
      const inputs = [
        ...document.querySelectorAll<HTMLElement>(".look [data-of] input"),
      ];

      await settledStep(() => {
        const input = inputs[int(inputs.length)];

        input?.focus();
        input?.click();
      });

      about = subjects().map((each, at) => each ?? about[at]);

      const own = factoryLook.kept();

      await show([...some(), machine("edge-4")]);

      const isHeld = find(".look")?.contains(document.activeElement) === true;

      const isSame = subjects().every(
        (each, at) => each === undefined || each === about[at]
      );

      return isSame && isHeld && factoryLook.kept() === own
        ? []
        : [{ about, isHeld, now: subjects() }];
    });

    expect(wrong.flat()).toEqual([]);
  });

  test("writes at most 24 letters on the sign, and shows them as text", async () => {
    await openLook();
    await types("<b>น้ำแข็งใส</b> and more than fits");
    expect(signOf()).toBe("<b>น้ำแข็งใส</b> and more t");
    expect(document.querySelector("b")).toBeNull();
    await types("   ");
    expect(signOf()).toBeNull();
  });
});
