import { expect } from "bun:test";

import type { Machine } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

import { graphicsCard } from "./graphics-card";
import { settle, settledStep } from "./step";
import { atWork, other, READ_AT, thread } from "./work";

const { cards, leftBehind, state } = graphicsCard();

/** The graphics cards that the worlds of a test opened on, and what stays on one that is empty. */
export { cards, leftBehind };

/** Whether the browser of the test can draw a world. */
export const giveCard = (hasCard: boolean) => {
  state.hasCard = hasCard;
};

const { createRoot } = await import("react-dom/client");
const { HUB_PARTS } = await import("@/components/hub-parts");
const { factoryPage } = await import("@/components/factory-code");

const MOST_TURNS = 200;
const NOW = Date.parse(READ_AT);

const net = { isUp: true };

/** Whether the code of a world comes. */
export const letCome = (isUp: boolean) => {
  net.isUp = isUp;
};

const createPart: typeof HUB_PARTS.createPart = (load) =>
  HUB_PARTS.createPart(async () => {
    if (!net.isUp) {
      throw new Error("The file did not come");
    }

    return await load();
  });

const FactoryPage = factoryPage({ ...HUB_PARTS, createPart });

const TEAM = [
  atWork(
    "edge-1",
    [
      thread("1", { status: "waiting", title: "Pick a name" }),
      thread("2", { title: "Sort the logs" }),
      thread("3", {
        pullRequest: { number: 7, state: "open" },
        status: "idle",
        title: "Add a retry",
      }),
    ],
    [other("a", { status: "failed", title: "Move the queue" })]
  ),
  atWork("ห้องทดลอง", [], [], { state: "offline" }),
];

let root = createRoot(document.body);

const nothing = () => {
  throw new Error("nobody asked for this");
};

/** Shows the Factory page at the address the browser has. */
export const show = async (machines: readonly Machine[] = TEAM) => {
  const route = parseRoute(location.hash);

  if (route.kind !== "agents") {
    throw new Error("This is no address of the Factory");
  }

  await settledStep(() => {
    root.render(
      <FactoryPage
        at={route.at ?? null}
        isSignedIn={() => true}
        machine={route.machine}
        machines={machines}
        maySignIn={false}
        now={NOW}
        onSearch={nothing}
        query=""
        readAt={READ_AT}
        status={route.status ?? null}
      />
    );
  });
};

export const leave = async () => {
  await settledStep(() => {
    root.unmount();
  });
  root = createRoot(document.body);
};

/** Leaves the page as a new person finds it. */
export const startOver = async () => {
  await leave();
  giveCard(true);
  letCome(true);
  location.hash = "#/agents";
  localStorage.clear();
};

export const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector);

export const until = async (isThere: () => boolean) => {
  await Array.fromAsync({ length: MOST_TURNS }, async () => {
    if (!isThere()) {
      await settle(1);
    }
  });
  expect(isThere()).toBe(true);
};

export const isWorldOpen = () =>
  find(".factory-world[data-ready] canvas") !== null;

export const key = async (name: string, held: KeyboardEventInit = {}) => {
  await settledStep(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: name,
        ...held,
      })
    );
  });
};
