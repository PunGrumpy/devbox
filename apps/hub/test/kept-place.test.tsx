import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";

import { useKeptPlace } from "@/components/use-kept-place";

import { step } from "./support/step";

const ROW = 48;
const VIEW = 200;

GlobalRegistrator.register();

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

let root: Root | null = null;

const panel = () => {
  const found = document.querySelector<HTMLElement>("#panel");

  if (found === null) {
    throw new Error("there is no list");
  }

  return found;
};

const rows = () => [...panel().querySelectorAll<HTMLElement>("[data-row]")];

const topOf = (name: string) =>
  rows().findIndex(({ dataset }) => dataset.row === name) * ROW -
  panel().scrollTop;

const layOut = (element: HTMLElement | null) => {
  if (element === null) {
    return;
  }

  const { row } = element.dataset;

  element.getBoundingClientRect = () =>
    row === undefined
      ? new DOMRect(0, 0, VIEW, VIEW)
      : new DOMRect(0, topOf(row), VIEW, ROW);

  if (row === undefined) {
    Object.defineProperty(element, "scrollHeight", {
      configurable: true,
      get: () => rows().length * ROW,
    });
  }
};

interface ListProps {
  names: string;
  query?: string;
}

const List = ({ names, query = "" }: ListProps) => {
  const { box: boxRef, ...kept } = useKeptPlace(query);

  return (
    <div
      {...kept}
      id="panel"
      ref={(element) => {
        layOut(element);
        boxRef.current = element;
      }}
    >
      {names.split(" ").map((name) => (
        <button data-row={name} key={name} ref={layOut} type="button">
          {name}
        </button>
      ))}
    </div>
  );
};

const show = async (props: ListProps) => {
  await step(() => {
    if (root === null) {
      const host = document.createElement("div");

      document.body.append(host);
      root = createRoot(host);
    }

    root.render(<List {...props} />);
  });
};

afterEach(async () => {
  await step(() => {
    root?.unmount();
    root = null;
  });
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("the place in the list", () => {
  test("stays where the keyboard scrolled to, though the browser has not said so yet", async () => {
    await show({ names: "a b c d e f g h" });
    panel().scrollTop = 96;
    await show({ names: "a b c d e f g h" });

    expect(panel().scrollTop).toBe(96);
  });

  test("is kept when rows come above it, also right after the keyboard scrolled", async () => {
    await show({ names: "c d e f g h" });
    panel().scrollTop = ROW;
    await show({ names: "c d e f g h" });
    await show({ names: "a b c d e f g h" });

    expect(topOf("d")).toBe(0);
  });

  test("starts at the top for other words", async () => {
    await show({ names: "a b c d e f g h" });
    panel().scrollTop = 96;
    await show({ names: "a b c d e f g h", query: "a" });

    expect(panel().scrollTop).toBe(0);
  });
});
