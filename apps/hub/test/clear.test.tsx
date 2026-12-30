import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { shiftInto } from "@/lib/clear";

import { settledStep } from "./support/step";

const showNothing = () => {
  throw new Error("every row of this table is drawn");
};

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { FlushTable, MenuCell } = await import("@/components/list");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const CLEAR = { left: 40, right: 300 };

describe("how far a table scrolls to what the keyboard is on", () => {
  test("not at all where it is clear already", () => {
    expect(shiftInto({ left: 40, right: 300 }, CLEAR)).toBe(0);
  });

  test("on to what is past the end, and back to what is before the start", () => {
    expect(shiftInto({ left: 280, right: 353 }, CLEAR)).toBe(53);
    expect(shiftInto({ left: -20, right: 25 }, CLEAR)).toBe(-60);
  });

  test("only to the start of what is wider than there is room", () => {
    expect(shiftInto({ left: 100, right: 900 }, CLEAR)).toBe(60);
  });
});

const WIDE = 390;
const MENU = 56;
const NAME = 120;

const across = (left: number, right: number) =>
  new DOMRect(left, 0, right - left, 40);

const place = (selector: string, rect: () => DOMRect) => {
  const element = document.querySelector<HTMLElement>(selector);

  if (element === null) {
    throw new Error(`The table has no ${selector}.`);
  }

  element.getBoundingClientRect = rect;

  return element;
};

const scroller = () => place(".overflow-x-auto", () => across(0, WIDE));

const press = async (selector: string) => {
  await settledStep(() => {
    document.querySelector<HTMLElement>(selector)?.focus();
  });
};

describe("a table on a phone, with its menus pinned at the edge", () => {
  let root: ReturnType<typeof createRoot> | null = null;

  beforeEach(async () => {
    const host = document.createElement("div");
    const style = document.createElement("style");

    document.body.append(host);
    style.textContent = "html { font-size: 16px } .sticky { position: sticky }";
    document.head.append(style);
    root = createRoot(host);
    await settledStep(() => {
      root?.render(
        <FlushTable label="Backups" show={showNothing}>
          <tbody>
            <tr>
              <td className="sticky" id="name">
                build-2
              </td>
              <td>
                <button id="act" type="button">
                  Back up now
                </button>
              </td>
              <MenuCell>
                <button id="menu" type="button">
                  More
                </button>
              </MenuCell>
            </tr>
          </tbody>
        </FlushTable>
      );
    });

    const table = scroller();

    place("#name", () => across(0, NAME));
    place("#act", () => across(320 - table.scrollLeft, 393 - table.scrollLeft));
    place(".row-menu", () => across(WIDE - MENU, WIDE));
    place("#menu", () => across(WIDE - 45, WIDE - 16));
  });

  afterEach(async () => {
    await settledStep(() => {
      root?.unmount();
    });
    document.body.replaceChildren();
    document.head.replaceChildren();
  });

  test("brings a button out from under them", async () => {
    await press("#act");

    expect(
      document.querySelector("#act")?.getBoundingClientRect().right
    ).toBeLessThanOrEqual(WIDE - MENU);
  });

  test("brings back one that went under a name pinned at the start", async () => {
    scroller().scrollLeft = 260;
    await press("#act");

    expect(
      document.querySelector("#act")?.getBoundingClientRect().left
    ).toBeGreaterThan(NAME);
  });

  test("stays where it is for a menu, which is always in sight", async () => {
    await press("#act");

    const { scrollLeft } = scroller();

    await press("#menu");

    expect(scroller().scrollLeft).toBe(scrollLeft);
  });
});
