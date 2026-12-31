import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Stop } from "@/lib/one-stop";

import {
  item,
  setupOf,
  thing,
} from "../../../packages/cli/test/support/setups";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { NewMenu } = await import("@/components/new-menu");
const { MoreMenu } = await import("@/components/more-menu");
const { SortMenu } = await import("@/components/list");
const { useSearchKey } = await import("@/components/search");
const { Select } = await import("@/components/select");
const { FirstMenu } = await import("@/components/setup-add");
const { RowMenu } = await import("@/components/setup-rows");
const { HubFoot, Sidebar } = await import("@/components/sidebar");

const idle = mock<() => void>();
let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Bun.sleep(20);
  });
};

const Search = () => {
  useSearchKey(() => {
    document.querySelector<HTMLInputElement>("#search")?.focus();
  });

  return <input id="search" />;
};

const SORT = (
  <SortMenu
    direction="ascending"
    label="Sort machines by"
    onSort={idle}
    sorts={[{ first: "ascending", key: "name", label: "Name" }]}
    value="name"
  />
);

const FIRST = (
  <FirstMenu first={null} names={["laptop", "desk-1"]} onChoose={idle} />
);

const CODEX = thing("agent", "codex");

const STOP = {
  "data-stop": "codex",
  onFocus: idle,
  tabIndex: 0,
} as const satisfies Stop;

const FOOT = {
  checkedAt: "2026-12-02T10:00:00Z",
  failing: false,
  onRefresh: idle,
  onSignOut: idle,
  signedInAs: null,
};

const MENUS = [
  [
    "New",
    <NewMenu key="new" offers={new Set(["new-machine"])} onJump={idle} />,
  ],
  [
    "More actions",
    <MoreMenu
      asking={false}
      busy={false}
      choices={[{ key: "reboot", label: "Reboot", onSelect: idle }]}
      key="more"
      name="edge-7"
      onTakeBack={idle}
      ref={null}
    />,
  ],
  ["Sort", SORT],
  ["Which machine is first", FIRST],
  [
    "Where a thing is",
    <RowMenu
      key="row"
      machines={[]}
      row={{ key: "codex", places: [], thing: CODEX }}
      setup={setupOf(["laptop", "desk-1"], [item("agent", "codex")])}
      stop={STOP}
    />,
  ],
  ["The foot of the phone's menu", <HubFoot key="foot" {...FOOT} />],
  [
    "The sidebar's account",
    <Sidebar
      key="account"
      {...FOOT}
      machines={[]}
      now={0}
      offers={new Set()}
      onJump={idle}
      route={{ kind: "overview" }}
      shortcut="Ctrl K"
    />,
  ],
] as const satisfies readonly (readonly [string, ReactNode])[];

const trigger = () => {
  const button = document.querySelector<HTMLButtonElement>("button");

  if (button === null) {
    throw new Error("no menu on the page");
  }

  return button;
};

const isOpen = () => trigger().getAttribute("aria-expanded") === "true";

const press = (target: Element, type: string) => {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
      isPrimary: true,
      pointerType: "mouse",
    })
  );
};

const showOpen = async (menu: ReactNode) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(
      <>
        {menu}
        <Search />
        <p>Beside it</p>
      </>
    );
  });
  await step(() => {
    trigger().focus();
    trigger().click();
  });

  expect(isOpen()).toBe(true);
};

const dropFocus = () => {
  const gone = document.createElement("button");

  document.body.append(gone);
  gone.focus();
  gone.remove();
};

const beside = () => document.querySelector("p") ?? document.body;

const pressBeside = async (then: () => void) => {
  await step(() => {
    press(beside(), "pointerdown");
    dropFocus();
    then();
  });
  await step(() => {
    press(beside(), "pointerup");
  });
};

beforeEach(() => {
  document.body.replaceChildren();
});

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test.each(MENUS)(
  "%s gives focus back to its button after a press beside it",
  async (_, menu) => {
    await showOpen(menu);
    await pressBeside(idle);

    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger());
  }
);

test.each(MENUS)(
  "%s leaves focus where the press beside it put it",
  async (_, menu) => {
    await showOpen(menu);
    await pressBeside(() => {
      document.querySelector<HTMLInputElement>("#search")?.focus();
    });

    expect(document.activeElement?.id).toBe("search");
  }
);

test.each(MENUS)(
  "%s gives focus to the page when its button goes while the press beside it is held",
  async (_, menu) => {
    const page = document.createElement("main");

    page.id = "content";
    page.tabIndex = -1;
    document.body.append(page);

    await showOpen(menu);
    await pressBeside(() => {
      root?.render(<p>Nothing to press</p>);
    });

    expect(document.activeElement).toBe(page);
  }
);

const LISTS = [
  ...MENUS,
  [
    "A select",
    <Select
      className=""
      key="select"
      label="Role"
      labelShown={false}
      onChoose={idle}
      options={[{ label: "Viewer", value: "viewer" }]}
      value="viewer"
    />,
  ],
] as const satisfies readonly (readonly [string, ReactNode])[];

test.each(LISTS)("%s closes for the key that opens search", async (_, menu) => {
  await showOpen(menu);
  await step(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        code: "KeyK",
        ctrlKey: true,
        key: "k",
      })
    );
  });

  expect(isOpen()).toBe(false);
  expect(document.activeElement?.id).toBe("search");
});

test("Sort closes once a way to sort is chosen, so the next press lands", async () => {
  await showOpen(SORT);
  await step(() => {
    document
      .querySelectorAll<HTMLElement>("[role=menuitemradio]")
      .item(2)
      .click();
  });

  expect(isOpen()).toBe(false);
  expect(document.activeElement).toBe(trigger());
});
